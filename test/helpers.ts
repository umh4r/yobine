import type { TestContext } from 'node:test';
import type { RequestListener } from 'node:http';
import type { ChatInputCommandInteraction } from 'discord.js';
import type { AudioPlayer, AudioResource, VoiceConnection } from '@discordjs/voice';
import type { Message, Run } from '../src/types.ts';
import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import { createServer } from 'node:http';
import { PassThrough } from 'node:stream';
import { AudioPlayerStatus, VoiceConnectionStatus } from '@discordjs/voice';
import { packets } from '../src/audio.ts';
import { Call } from '../src/call.ts';
import { Controller } from '../src/controller.ts';
import { persona } from '../src/persona.ts';

export type Options = Record<string, string | boolean | null>;

export const messages = (content: string): Message[] => [{ role: 'assistant', content }];
export const tick = () => new Promise<void>(resolve => { setImmediate(resolve); });

/** 通話中の状態を用意する。Discord の接続と再生は模擬で、開始者は caller、チャンネルは vc。 */
export function setup(t: TestContext, run: Run = async () => null) {
  const streams = new Map<string, PassThrough>();
  const player = Object.assign(new EventEmitter(), {
    audio: undefined as AudioResource | undefined,
    state: { status: AudioPlayerStatus.Idle },
    play(audio: AudioResource) { this.audio = audio; this.state.status = AudioPlayerStatus.Playing; },
    stop() { this.audio?.playStream.destroy(); this.state.status = AudioPlayerStatus.Idle; }
  });
  const connection = Object.assign(new EventEmitter(), {
    state: { status: VoiceConnectionStatus.Ready },
    subscribe() {},
    receiver: { subscribe(id: string) {
      const stream = new PassThrough({ objectMode: true });
      streams.set(id, stream);
      return stream;
    } },
    destroy() { this.state.status = VoiceConnectionStatus.Destroyed; }
  });
  const ctl = new Controller({ model: 'chibi-llm', silenceMs: 700, defaults: {} }, run);
  const call = new Call({
    owner: 'caller', channel: 'vc', profile: persona(), silenceMs: 700,
    player: player as unknown as AudioPlayer,
    connection: connection as unknown as VoiceConnection,
    run, onClose: () => { ctl.call = undefined; }
  });
  ctl.call = call;
  call.listen();
  t.after(() => call.close());
  return { call, ctl, player, stream: streams.get('caller')!, streams };
}

/** id のユーザーが vc にいる状態で実行したコマンド。 */
export function interaction(commandName: string, values: Options, id: string) {
  return {
    commandName, user: { id },
    guild: { voiceStates: { cache: new Map([[id, { channel: { id: 'vc' } }]]) } },
    options: {
      getString: (key: string) => typeof values[key] === 'string' ? values[key] : null,
      getBoolean: (key: string) => typeof values[key] === 'boolean' ? values[key] : null
    }
  } as unknown as ChatInputCommandInteraction<'cached'>;
}

/** id の話者が 0.4 秒（length 指定時はその長さ）話し、発話が確定した状態にする。 */
export function talk(call: Call, streams: Map<string, PassThrough>, id: string, length = 9600) {
  const audio = Float32Array.from({ length }, (_, i) => Math.sin(i / 13) * 0.5);
  for (const packet of packets(audio)) streams.get(id)!.write(packet);
  call.speakers.get(id)!.segment.flush();
}

/** 模擬の会話 API を起動し、ベース URL を返す。 */
export async function mockApi(t: TestContext, handler: RequestListener) {
  const server = createServer(handler).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.close(); server.closeAllConnections(); });
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  return 'http://127.0.0.1:' + address.port + '/v1';
}
