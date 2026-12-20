import { ASR_RATE, samplesIn } from './pcm.ts';

/** 16 bit PCM の実効値がこれを超えるフレームを声として扱う。 */
const VOICE_LEVEL = 120;
/** 発話の直前に保持しておく弱い音の上限。 */
const PRE_ROLL = samplesIn(100, ASR_RATE);
const PRE_ROLL_FRAMES = 10;
/** 声の合計がこれより短い区間は雑音として捨てる。 */
const MIN_VOICED = samplesIn(120, ASR_RATE);
/** 話し続けていても、この長さで発話を区切る。 */
const MAX_LENGTH = samplesIn(12_000, ASR_RATE);

function isAudible(frame: Int16Array) {
  let energy = 0;
  for (const sample of frame) energy += sample * sample;
  return energy > frame.length * VOICE_LEVEL ** 2;
}

/** 受信した音声から発話の区間を切り出す。声が途切れて silenceMs 経過すると onSpeech に渡す。 */
export class Utterance {
  private readonly silenceMs: number;
  private readonly onSpeech: (samples: Int16Array) => void;
  private frames: Int16Array[] = [];
  private timer?: NodeJS.Timeout;
  private voiced = 0;
  length = 0;

  constructor(silenceMs: number, onSpeech: (samples: Int16Array) => void) {
    this.silenceMs = silenceMs;
    this.onSpeech = onSpeech;
  }

  /** 収集中の音声を破棄する。 */
  reset() {
    clearTimeout(this.timer);
    this.frames = [];
    this.length = 0;
    this.voiced = 0;
  }

  push(frame: Int16Array) {
    const audible = isAudible(frame);
    this.frames.push(frame);
    this.length += frame.length;
    if (!audible && !this.voiced) {
      this.trimPreRoll();
      return;
    }
    if (audible) {
      this.voiced += frame.length;
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.flush(), this.silenceMs);
    }
    if (this.length >= MAX_LENGTH) this.flush();
  }

  /** 収集中の音声を発話として確定する。 */
  flush() {
    const { frames, length, voiced } = this;
    this.reset();
    if (voiced < MIN_VOICED) return;
    const samples = new Int16Array(length);
    let offset = 0;
    for (const frame of frames) {
      samples.set(frame, offset);
      offset += frame.length;
    }
    this.onSpeech(samples);
  }

  private trimPreRoll() {
    while (this.length > PRE_ROLL || this.frames.length > PRE_ROLL_FRAMES) {
      const dropped = this.frames.shift();
      if (!dropped) return;
      this.length -= dropped.length;
    }
  }
}
