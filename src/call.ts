import type { AudioPlayer, AudioReceiveStream, VoiceConnection } from '@discordjs/voice';
import type { Decoder } from './audio.ts';
import type { Profile } from './persona.ts';
import type { Input, Message, Reply, Run } from './types.ts';
import { AudioPlayerStatus, VoiceConnectionStatus } from '@discordjs/voice';
import { decoder, resource } from './audio.ts';
import { ChatError } from './chat.ts';
import { Utterance } from './vad.ts';

interface CallOptions {
  owner: string;
  channel: string;
  profile: Profile;
  connection: VoiceConnection;
  player: AudioPlayer;
  run: Run;
  silenceMs: number;
  onClose: (reason?: string) => void;
}

interface Speaker {
  stream: AudioReceiveStream;
  codec: Decoder;
  segment: Utterance;
  history: Message[];
}

/** 再生の直後に、Bot 自身の声の残りを拾わないよう受信を止める時間。 */
const ECHO_GUARD_MS = 180;
const CHAT_ERROR_NOTICE = '会話モデルの設定を確認してください。';

/** 1つのボイスチャンネルでの通話。話者ごとの受信と履歴、応答する発話、再生を管理する。 */
export class Call {
  /** 通話管理者。退出すると残っている参加者に引き継ぐ。 */
  owner: string;
  readonly channel: string;
  profile: Profile;
  readonly connection: VoiceConnection;
  readonly player: AudioPlayer;
  readonly speakers = new Map<string, Speaker>();
  closed = false;
  private readonly run: Run;
  private readonly silenceMs: number;
  private readonly onClose: CallOptions['onClose'];
  /** 応答を待つ発話。新しい発話が確定すると差し替えるので、最後に話した人の1件だけが残る。 */
  private waiting: { id: string; samples: Int16Array } | null = null;
  /** 生成中の応答。 */
  private request: AbortController | null = null;
  /** request が発話への応答か。読み上げなら false。 */
  private answering = false;
  /** 応答の生成中または再生中の相手。 */
  private active?: string;
  private listenAfter = 0;
  private ready = false;

  constructor({ owner, channel, profile, connection, player, run, silenceMs, onClose }: CallOptions) {
    this.owner = owner;
    this.channel = channel;
    this.profile = profile;
    this.connection = connection;
    this.player = player;
    this.run = run;
    this.silenceMs = silenceMs;
    this.onClose = onClose;
    player.on('error', () => this.close('再生エラー'));
    connection.on('error', () => this.close('音声接続エラー'));
    connection.on(VoiceConnectionStatus.Disconnected, () => this.close('音声接続が切断されました'));
    connection.on(VoiceConnectionStatus.Destroyed, () => this.close());
    player.on(AudioPlayerStatus.Idle, () => {
      this.active = undefined;
      this.listenAfter = Date.now() + ECHO_GUARD_MS;
      this.drain();
    });
  }

  /** 接続の完了後に呼ぶ。再生を接続に流し、開始者の受信を始める。 */
  listen() {
    if (this.closed || this.ready) return;
    this.connection.subscribe(this.player);
    this.ready = true;
    this.add(this.owner);
  }

  /** 話者の受信を始める。 */
  add(id: string) {
    if (!this.ready || this.closed || this.speakers.has(id)) return;
    const stream = this.connection.receiver.subscribe(id);
    const codec = decoder();
    // 退出後や通話の終了後に届いた音声は扱わない。
    const current = () => !this.closed && this.speakers.get(id)?.stream === stream;
    const segment = new Utterance(this.silenceMs, samples => {
      if (current()) this.enqueue(id, samples);
    });
    this.speakers.set(id, { stream, codec, segment, history: [] });
    stream.on('error', () => console.warn('音声受信エラー'));
    stream.on('close', () => {
      if (this.speakers.get(id)?.stream === stream) this.remove(id);
    });
    stream.on('data', (packet: Buffer) => {
      if (!current() || !this.idle || Date.now() < this.listenAfter) return;
      try {
        segment.push(codec.decode(packet));
      } catch {
        segment.reset();
      }
    });
  }

  /** 話者の受信を止め、履歴と待機中の発話を破棄する。最後の1人が抜けたら通話を終了する。 */
  remove(id: string) {
    const speaker = this.speakers.get(id);
    if (!speaker) {
      // 接続の完了前に開始者が退出した。
      if (!this.ready && id === this.owner) this.close();
      return;
    }
    this.speakers.delete(id);
    if (this.waiting?.id === id) this.waiting = null;
    speaker.segment.reset();
    speaker.stream.destroy();
    speaker.codec.close();
    if (this.closed) return;
    const remaining = this.speakers.keys().next();
    if (remaining.done) {
      this.close();
      return;
    }
    if (id === this.owner) this.owner = remaining.value;
    if (this.active === id) {
      this.cancel();
      this.drain();
    }
  }

  /** 入力に応答して再生を始める。応答中・再生中、または途中で停止や退出があった場合は false。 */
  async respond(input: Input, id = this.owner) {
    const speaker = this.speakers.get(id);
    if (this.closed || !speaker || this.busy) return false;
    const request = new AbortController();
    this.request = request;
    this.answering = input.samples !== undefined;
    this.active = id;
    try {
      const reply = await this.generate(input, speaker.history, request.signal);
      if (!reply || request.signal.aborted || this.speakers.get(id) !== speaker) return false;
      this.player.play(resource(reply.audio));
      if (reply.history) speaker.history = reply.history;
      return true;
    } finally {
      // 途中で stop() されていなければ、この応答の後始末をして次の発話に進む。
      if (this.request === request) {
        this.request = null;
        if (this.idle) {
          this.active = undefined;
          this.drain();
        }
      }
    }
  }

  /** 口調と声を切り替える。口調が変わって履歴を消去した場合は true。 */
  changeProfile(next: Profile) {
    const { tone, voice } = this.profile;
    if (next.tone === tone && next.voice === voice) return false;
    const clearHistory = next.tone !== tone;
    this.stop(clearHistory);
    this.profile = next;
    return clearHistory;
  }

  /** 生成中の応答、再生、待機中の発話を破棄する。 */
  stop(clearHistory = true) {
    this.waiting = null;
    for (const speaker of this.speakers.values()) {
      speaker.segment.reset();
      if (clearHistory) speaker.history = [];
    }
    this.cancel();
  }

  close(reason?: string) {
    if (this.closed) return;
    this.closed = true;
    this.stop();
    for (const id of this.speakers.keys()) this.remove(id);
    if (this.connection.state.status !== VoiceConnectionStatus.Destroyed) this.connection.destroy();
    this.onClose(reason);
  }

  private get idle() {
    return this.player.state.status === AudioPlayerStatus.Idle;
  }

  private get busy() {
    return this.request !== null || !this.idle;
  }

  // 最後に話した人の発話だけに応答する。再生前の発話への応答は破棄し、待機中の発話は差し替える。
  private enqueue(id: string, samples: Int16Array) {
    if (this.request && this.answering) this.cancel();
    this.waiting = { id, samples };
    this.drain();
  }

  // 応答も再生もしていなければ、待機中の発話に応答する。
  private drain() {
    if (this.closed || this.busy || !this.waiting) return;
    const { id, samples } = this.waiting;
    this.waiting = null;
    void this.respond({ samples }, id).catch(() => console.warn('発話処理に失敗しました。'));
  }

  // 会話 API の失敗は音声で案内する。それ以外のエラーは呼び出し元に伝える。
  private async generate(input: Input, history: Message[], signal: AbortSignal): Promise<Reply | null> {
    const { tone, voice } = this.profile;
    try {
      return await this.run({ ...input, history, voice, tone }, signal);
    } catch (error) {
      if (signal.aborted) return null;
      if (!(error instanceof ChatError)) throw error;
      console.warn(error.message);
      return this.run({ voice, tone, text: CHAT_ERROR_NOTICE }, signal);
    }
  }

  private cancel() {
    this.request?.abort();
    this.request = null;
    this.active = undefined;
    this.player.stop(true);
  }
}
