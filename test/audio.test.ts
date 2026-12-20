import { test } from 'node:test';
import assert from 'node:assert/strict';
import Opus from 'opusscript';
import { decoder, packets } from '../src/audio.ts';

test('24 kHz TTS → 20 ms Opus → 48 kHz stereo', () => {
  const dec = new Opus(48000, 2, Opus.Application.VOIP);
  try {
    const audio = Float32Array.from({ length: 2401 }, (_, i) => 0.45 * Math.sin(i * Math.PI / 24));
    const frames = [...packets(audio)].map(p => dec.decode(p));
    assert.equal(frames.length, 7);
    for (const f of frames) assert.equal(f.length, 3840);
    assert.ok(frames[1].some(x => x !== 0));
  } finally { dec.delete(); }
});

test('48 kHz Discord stereo → 16 kHz mono ASR', () => {
  const enc = new Opus(48000, 2, Opus.Application.VOIP);
  const dec = decoder();
  try {
    const frame = Buffer.alloc(3840);
    for (let i = 0; i < 960; i++) frame.writeInt16LE(Math.sin(i / 12) * 10000, 4 * i);
    const result = dec.decode(enc.encode(frame, 960));
    assert.equal(result.length, 320);
    assert.ok(result.some(x => x > 1000));
    assert.throws(() => dec.decode(Buffer.alloc(4000)), RangeError);
  } finally { dec.close(); enc.delete(); }
});
