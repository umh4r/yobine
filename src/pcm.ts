// PCM 音声の形式。Worker も読み込むので、ここでは他のモジュールを読み込まない。

/** 音声認識に渡す PCM のサンプリング周波数 (Hz)。 */
export const ASR_RATE = 16_000;
/** 音声合成が出力する PCM のサンプリング周波数 (Hz)。 */
export const TTS_RATE = 24_000;
/** Discord が送受信する Opus の1フレームの長さ (ms)。 */
export const FRAME_MS = 20;
/** 16 bit PCM の1サンプルのバイト数。 */
export const BYTES_PER_SAMPLE = 2;

/** 指定した長さ (ms) に含まれるサンプル数。 */
export function samplesIn(ms: number, rate: number) {
  return rate * ms / 1000;
}
