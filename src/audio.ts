import Opus from 'opusscript';
import { Readable } from 'node:stream';
import { createAudioResource, StreamType } from '@discordjs/voice';
import { ASR_RATE, BYTES_PER_SAMPLE, FRAME_MS, samplesIn, TTS_RATE } from './pcm.ts';

const TTS_FRAME = samplesIn(FRAME_MS, TTS_RATE);
const INT16_MAX = 32767;

// Opus は 24 kHz の入力を直接受け付ける。Discord に渡す単位は 20 ms。
export function* packets(audio: Float32Array) {
  const encoder = new Opus(TTS_RATE, 1, Opus.Application.VOIP);
  try {
    const frame = Buffer.alloc(TTS_FRAME * BYTES_PER_SAMPLE);
    // 末尾にエンコーダーの遅延分を含む無音を追加する。
    for (let start = 0; start < audio.length + TTS_FRAME; start += TTS_FRAME) {
      frame.fill(0);
      for (let i = 0; i < TTS_FRAME && start + i < audio.length; i++) {
        const sample = Math.max(-1, Math.min(1, audio[start + i]));
        frame.writeInt16LE(Math.round(sample * INT16_MAX), BYTES_PER_SAMPLE * i);
      }
      yield encoder.encode(frame, TTS_FRAME);
    }
  } finally {
    encoder.delete();
  }
}

export function resource(audio: Float32Array) {
  return createAudioResource(Readable.from(packets(audio)), { inputType: StreamType.Opus });
}

export type Decoder = ReturnType<typeof decoder>;

// Discord のステレオ Opus も ASR 用の 16 kHz モノラルに直接復号する。
export function decoder() {
  const opus = new Opus(ASR_RATE, 1, Opus.Application.VOIP);
  return {
    decode(packet: Buffer) {
      if (!packet.length || packet.length > Opus.MAX_PACKET_SIZE) throw new RangeError('Invalid Opus packet');
      const pcm = opus.decode(packet);
      return new Int16Array(pcm.buffer, pcm.byteOffset, pcm.length / BYTES_PER_SAMPLE);
    },
    close() { opus.delete(); }
  };
}
