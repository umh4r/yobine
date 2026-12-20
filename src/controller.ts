import type { ChatInputCommandInteraction, VoiceBasedChannel, VoiceChannel, VoiceState } from 'discord.js';
import type { Profile } from './persona.ts';
import type { Env, Run } from './types.ts';
import { ChannelType, PermissionFlagsBits } from 'discord.js';
import { createAudioPlayer, entersState, joinVoiceChannel, VoiceConnectionStatus } from '@discordjs/voice';
import { Call } from './call.ts';
import { SAY_MAX_LENGTH } from './commands.ts';
import { isLocalModel, modelInfo } from './config.ts';
import { persona } from './persona.ts';

type Interaction = ChatInputCommandInteraction<'cached'>;

interface ControllerConfig {
  /** /join で省略した項目の既定値。 */
  defaults: Env;
  /** 個人専用モードで応答する相手。未設定なら同じ VC の全員に応答する。 */
  allowed?: string;
  /** CHAT_DEFAULT で選択した会話モデルの ID。 */
  model: string;
  silenceMs: number;
}

const CONNECT_TIMEOUT_MS = 20_000;
const INVALID_STYLE = '口調と声の候補を確認してください。';

// 省略した項目は現在の設定、通話の開始時は .env の既定値で補う。候補にない値なら null。
function selectProfile(interaction: Interaction, current?: Profile, defaults?: Env) {
  try {
    return persona({
      tone: interaction.options.getString('tone') || current?.tone,
      voice: interaction.options.getString('voice') || current?.voice
    }, defaults);
  } catch {
    return null;
  }
}

async function changeStyle(call: Call, interaction: Interaction) {
  const next = selectProfile(interaction, call.profile);
  if (!next) return INVALID_STYLE;
  const reset = call.changeProfile(next);
  let info = next.summary + (reset ? '。会話履歴をリセットしました。' : '');
  if (interaction.options.getBoolean('preview')) {
    const played = await call.respond({ text: next.greeting });
    if (!played) info += ' 応答完了後に再度試聴してください。';
  }
  return info;
}

async function say(call: Call, interaction: Interaction) {
  const text = interaction.options.getString('text', true).trim();
  if (!text || text.length > SAY_MAX_LENGTH) return '日本語で1〜' + SAY_MAX_LENGTH + '文字を指定してください。';
  const played = await call.respond({ text });
  return played ? '再生を開始しました。' : '接続や応答が完了してから再度実行してください。';
}

/** スラッシュコマンドとボイスチャンネルの入退室を、1件の通話に反映する。 */
export class Controller {
  readonly config: ControllerConfig;
  call?: Call;
  private readonly run: Run;

  constructor(config: ControllerConfig, run: Run) {
    this.config = config;
    this.run = run;
  }

  /** コマンドを実行し、実行者に表示する結果を返す。 */
  async handle(interaction: Interaction) {
    const user = interaction.user.id;
    const { allowed } = this.config;
    if (allowed && allowed !== user) return '利用権限がありません。';
    const channel = interaction.guild.voiceStates.cache.get(user)?.channel;
    if (interaction.commandName === 'join') return this.start(interaction, channel);

    const call = this.call;
    if (!call) return '通話を開始するには /join を実行してください。';
    if (call.owner !== user || call.channel !== channel?.id) {
      return '設定変更と操作は現在の通話管理者専用です。同じVCでは話しかけるだけで参加できます。';
    }
    switch (interaction.commandName) {
      case 'style':
        return changeStyle(call, interaction);
      case 'say':
        return say(call, interaction);
      case 'stop':
        call.stop();
        return '応答を停止し、会話履歴をリセットしました。';
      case 'leave':
        call.close();
        return '通話を終了しました。';
      default:
        return '未対応のコマンドです。';
    }
  }

  /** ボイスチャンネルに接続して通話を開始する。 */
  async join(channel: VoiceChannel, owner: string, profile: Profile) {
    const connection = joinVoiceChannel({
      guildId: channel.guild.id, channelId: channel.id,
      adapterCreator: channel.guild.voiceAdapterCreator, selfDeaf: false, selfMute: false
    });
    const call: Call = new Call({
      owner, channel: channel.id, profile, connection, player: createAudioPlayer(),
      run: this.run, silenceMs: this.config.silenceMs,
      onClose: reason => {
        if (this.call === call) this.call = undefined;
        if (reason) console.warn(reason);
      }
    });
    this.call = call;
    try {
      await entersState(connection, VoiceConnectionStatus.Ready, CONNECT_TIMEOUT_MS);
      if (call.closed) return '接続を中止しました。';
      call.listen();
      // 接続待機中に参加したメンバーも対象にする。
      for (const state of channel.guild.voiceStates.cache.values()) {
        if (state.channelId === channel.id) this.voiceChanged(state);
      }
      const group = !this.config.allowed;
      const audience = group ? '同じ部屋のみんなの声に返事するよ。' : '';
      const external = isLocalModel(this.config.model) ? '' : '会話のテキストを設定先に送信します。';
      await call.respond({ text: call.profile.greeting + audience + external });
      if (call.closed) return '通話が終了しました。';
      return '通話を開始しました。' + call.profile.summary + '。会話モデルは ' + modelInfo(this.config.model) + ' です。' +
        (group ? '同じVCの全員に自動応答します。' : '開始者だけに応答します。') +
        '返答は同室の全員に聞こえます。終了は /leave です。';
    } catch {
      call.close();
      return '通話を開始できません。権限、音声接続、モデルの設定を確認してください。';
    }
  }

  /** メンバーの入退室と移動を通話に反映する。 */
  voiceChanged(state: VoiceState) {
    const call = this.call;
    if (!call) return;
    const { id, channelId, guild } = state;
    const bot = guild.client.user.id;
    this.moved(id, channelId, bot, state.member?.user.bot);
    if (state.member || channelId !== call.channel || id === bot || this.config.allowed) return;
    // ボイスステートだけがキャッシュされている場合は、人間かどうかを個別に確認する。
    void guild.members.fetch(id).then(member => {
      if (this.call === call && guild.voiceStates.cache.get(id)?.channelId === call.channel) {
        this.moved(id, call.channel, bot, member.user.bot);
      }
    }).catch(() => console.warn('参加者の情報を取得できませんでした。'));
  }

  /** user が channel に移動した。isBot が未確認 (undefined) のメンバーは、人間と分かるまで追加しない。 */
  moved(user: string, channel: string | null, bot: string, isBot?: boolean) {
    const call = this.call;
    if (!call) return;
    if (user === bot) {
      if (channel !== call.channel) call.close();
      return;
    }
    if (channel !== call.channel || isBot || (this.config.allowed && this.config.allowed !== user)) {
      call.remove(user);
    } else if (isBot === false) {
      call.add(user);
    }
  }

  // /join。通話中なら状況を案内し、通話がなければ実行者のボイスチャンネルで開始する。
  private async start(interaction: Interaction, channel: VoiceBasedChannel | null | undefined) {
    const user = interaction.user.id;
    const call = this.call;
    if (call) {
      if (channel?.id !== call.channel) return '別のボイスチャンネルで通話中です。';
      call.add(user);
      return '通話中です。参加操作は不要です。' + modelInfo(this.config.model) + (call.owner === user ? '。あなたが通話管理者です。' : '。');
    }
    if (channel?.type !== ChannelType.GuildVoice) return '通常のボイスチャンネルに入ってから /join を実行してください。';
    const me = interaction.guild.members.me;
    const permissions = me && channel.permissionsFor(me);
    if (!permissions?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect, PermissionFlagsBits.Speak])) {
      return 'Bot にチャンネルの閲覧・接続・発言の権限が必要です。';
    }
    const profile = selectProfile(interaction, undefined, this.config.defaults);
    if (!profile) return INVALID_STYLE;
    return this.join(channel, user, profile);
  }
}
