import type { Profile } from './persona.ts';
import type { ChatConfig, Infer, Message, Run, Voice } from './types.ts';
import { apiReply } from './chat.ts';
import { applyEndings, LOCAL_NAME, naming, persona } from './persona.ts';
import { utterance } from './reply.ts';

/** 会話モデルに渡す履歴の上限。 */
const HISTORY_LIMIT = 6;

/** 1回の応答を生成する関数を作る。発話は認識、会話生成、音声合成の順に処理し、指定文は合成だけを行う。 */
export function conversation({ model, timeout, system }: ChatConfig, infer: Infer): Run {
  const names = naming();

  async function speak(text: string, voice: Voice, speed: number) {
    const audio = await infer({ text: names.spoken(text), voice, speed });
    if (!(audio instanceof Float32Array)) throw new Error('音声合成結果の形式が不正です。');
    return audio;
  }

  // 履歴は characters.json の名前で保持する。chibi-llm には復唱できる名前に置き換えて渡し、返答で元に戻す。
  async function localReply(profile: Profile, messages: Message[], signal?: AbortSignal) {
    const raw = await infer({
      card: profile.localCard, name: LOCAL_NAME,
      messages: messages.map(message => ({ ...message, content: names.toLocal(message.content) }))
    });
    signal?.throwIfAborted();
    if (typeof raw !== 'string') throw new Error('会話生成結果の形式が不正です。');
    return names.fromLocal(raw);
  }

  return async (turn, signal) => {
    const { voice, tone, history = [] } = turn;
    signal?.throwIfAborted();
    if (turn.text !== undefined) {
      // 口調を指定しない読み上げは標準の速度で合成する。
      const speed = tone ? persona({ voice, tone }).speed : 1;
      return { audio: await speak(turn.text, voice, speed) };
    }
    const profile = persona({ voice, tone });

    const heard = await infer({ samples: turn.samples });
    signal?.throwIfAborted();
    if (!heard) return null;
    if (typeof heard !== 'string') throw new Error('音声認識結果の形式が不正です。');
    const messages: Message[] = [...history.slice(-HISTORY_LIMIT), { role: 'user', content: names.heard(utterance(heard)) }];

    const raw = model.url
      ? await apiReply(model, { system, messages, timeout, signal })
      : await localReply(profile, messages, signal);
    signal?.throwIfAborted();
    const answer = applyEndings(raw, profile.endings);
    const audio = await speak(answer, voice, profile.speed);
    messages.push({ role: 'assistant', content: answer });
    return { audio, history: messages.slice(-HISTORY_LIMIT) };
  };
}
