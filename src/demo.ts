import type { Profile } from './persona.ts';
import type { Voice } from './types.ts';
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { decoder, resource } from './audio.ts';
import { chatConfig, modelInfo } from './config.ts';
import { startEngine } from './engine.ts';
import { ASR_RATE, BYTES_PER_SAMPLE, FRAME_MS, samplesIn } from './pcm.ts';
import { persona } from './persona.ts';
import { presets } from './presets.ts';
import { Utterance } from './vad.ts';

const QUESTION = '好きな食べ物は何？';
const SILENCE_MS = 700;
/** WAV に収録する質問と返答の間隔 (ms)。 */
const GAP_MS = 700;
/** この振幅を超えるサンプルがあれば、音声が出力されたとみなす。 */
const AUDIBLE = 500;

const option = (name: string) => process.argv.find(arg => arg.startsWith('--' + name + '='))?.slice(name.length + 3);
const silence = (ms: number) => new Int16Array(samplesIn(ms, ASR_RATE));
const audible = (frames: Int16Array[]) => frames.some(frame => frame.some(sample => Math.abs(sample) > AUDIBLE));

// Discord のネットワーク部分を除き、送信用 Opus を受信処理に渡す。
async function loopback(audio: Float32Array) {
  const codec = decoder();
  const frames = [];
  try {
    for await (const packet of resource(audio).playStream) {
      const frame = codec.decode(packet);
      assert.equal(frame.length, samplesIn(FRAME_MS, ASR_RATE));
      frames.push(frame);
    }
  } finally {
    codec.close();
  }
  assert.ok(frames.length > 5);
  return frames;
}

// 16 kHz・16 bit・モノラルの WAV ファイル。
function wav(frames: Int16Array[]) {
  const pcm = Buffer.concat(frames.map(frame => Buffer.from(frame.buffer, frame.byteOffset, frame.byteLength)));
  const header = Buffer.alloc(44);
  header.write('RIFF');
  header.writeUInt32LE(pcm.length + 36, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(ASR_RATE, 24);
  header.writeUInt32LE(ASR_RATE * BYTES_PER_SAMPLE, 28);
  header.writeUInt16LE(BYTES_PER_SAMPLE, 32);
  header.writeUInt16LE(8 * BYTES_PER_SAMPLE, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

// 送信した音声を、通話と同じ手順で1つの発話として切り出す。
function capture(frames: Int16Array[]) {
  let samples: Int16Array | undefined;
  const segment = new Utterance(SILENCE_MS, clip => { samples = clip; });
  for (const frame of frames) segment.push(frame);
  segment.flush();
  assert.ok(samples?.length);
  return samples;
}

// 全口調の挨拶を合成して chibi-tones.wav に保存する。
async function tonesDemo(voice: Voice) {
  const { prepare, base, TTS_MODELS } = await import('./models.ts');
  const { load } = await import('chibi-runtime/tts');
  await prepare(TTS_MODELS);
  const tts = await load('chibi-tts', { base });
  const clips = [];
  for (const { label, greeting, speed } of Object.values(presets.tones)) {
    console.log(label, speed, greeting);
    if (clips.length) clips.push(silence(600));
    const frames = await loopback(tts.speak(greeting, { voice, speed }).audio);
    assert.ok(audible(frames));
    clips.push(...frames);
  }
  await writeFile('chibi-tones.wav', wav(clips));
  console.log('chibi-tones.wav を出力しました。');
}

// 質問を合成し、通話と同じ経路で認識・会話生成・合成を行う。--check では WAV を保存しない。
async function conversationDemo({ voice, tone }: Profile) {
  // --model は .env の CHAT_DEFAULT より優先する。
  const config = chatConfig({ ...process.env, CHAT_DEFAULT: option('model') || process.env.CHAT_DEFAULT });
  console.log('会話モデル  ' + modelInfo(config.modelId));
  const engine = await startEngine(config, 1);
  try {
    const inputVoice = voice === 'mio' ? 'yamato' : 'mio';
    const input = await engine.run({ voice: inputVoice, text: QUESTION });
    assert.ok(input);
    const frames = await loopback(input.audio);
    const reply = await engine.run({ samples: capture(frames), voice, tone });
    assert.ok(reply?.audio.length && reply.history);
    console.log('合成した質問 (%s)  %s', inputVoice, QUESTION);
    console.log('認識結果  %s', reply.history[0].content);
    console.log('音声応答 (%s)  %s', voice, reply.history[1].content);
    const output = await loopback(reply.audio);
    assert.ok(audible(output));
    if (!process.argv.includes('--check')) {
      await writeFile('chibi-demo.wav', wav([...frames, silence(GAP_MS), ...output]));
      console.log('chibi-demo.wav を出力しました。');
    }
  } finally {
    await engine.worker.terminate();
  }
}

const profile = persona({ voice: option('voice'), tone: option('tone') }, process.env);
console.log(profile.summary);
if (process.argv.includes('--tones')) await tonesDemo(profile.voice);
else await conversationDemo(profile);
