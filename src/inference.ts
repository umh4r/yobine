import type { ChatJob, Infer, WorkerOptions } from './types.ts';
import { load as loadAsr } from 'chibi-runtime/asr';
import { load as loadTts } from 'chibi-runtime/tts';
import { load as loadChat } from 'chibi-runtime/llm';
import { base, prepare } from './models.ts';
import { TTS_RATE } from './pcm.ts';
import { best, GOOD, score, tidy } from './reply.ts';

// 生成は1候補あたり約0.3秒。評価の低い返答だけ作り直し、待ち時間を抑える。
const CANDIDATES = 3;
// モデルの既定値 0.7 より少し下げると、複数ターンでの脱線が減る。
const TEMPERATURE = 0.6;
const FALLBACK_REPLY = 'もう一度言ってくれる？';

async function loadChatModel(model: string, seed?: number) {
  await prepare([model]);
  return loadChat(model, { base, seed });
}

/** モデルを読み込み、音声認識・会話生成・音声合成を実行する関数を返す。Worker 内で呼ぶ。 */
export async function loadInference({ chatModel, seed }: WorkerOptions): Promise<Infer> {
  const asr = await loadAsr('chibi-asr', { base });
  const tts = await loadTts('chibi-tts', { base });
  if (tts.sampleRate !== TTS_RATE) throw new Error('Expected 24 kHz TTS');
  const chat = chatModel ? await loadChatModel(chatModel, seed) : null;

  function recognize(samples: Int16Array) {
    const { sel, kana }: { sel?: string; kana?: string } = JSON.parse(asr.recognize(samples));
    const heard = (sel || kana || '').trim();
    return /[\p{L}\p{N}]/u.test(heard) ? heard : null;
  }

  function reply({ card, messages, name }: ChatJob) {
    // 会話 API を使う設定では、会話生成を Worker に依頼しない。
    if (!chat) throw new Error('会話モデルを読み込んでいません。');
    const context = {
      user: messages.at(-1)?.content ?? '', name,
      previous: messages.filter(m => m.role === 'assistant').map(m => m.content)
    };
    const candidates: string[] = [];
    // プロンプトの計算結果はモデル内に保持されるため、2候補目以降は生成分の時間だけで済む。
    while (candidates.length < CANDIDATES) {
      const candidate = tidy(chat.reply(card, messages, { temperature: TEMPERATURE }));
      candidates.push(candidate);
      if (score(candidate, context) >= GOOD) break;
    }
    return best(candidates, context) || FALLBACK_REPLY;
  }

  return async job => {
    if ('text' in job) return tts.speak(job.text, { voice: job.voice, speed: job.speed }).audio;
    if ('samples' in job) return recognize(job.samples);
    return reply(job);
  };
}
