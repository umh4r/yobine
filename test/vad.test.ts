import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Utterance } from '../src/vad.ts';

const loud = new Int16Array(320).fill(900);
const quiet = new Int16Array(320);

test('短い雑音と無音を除外し、無音タイマーで一度だけ確定する', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const clips: Int16Array[] = [];
  const segment = new Utterance(700, samples => clips.push(samples));
  for (let i = 0; i < 500; i++) segment.push(quiet);
  assert.ok(segment.length <= 1600);
  segment.push(loud);
  t.mock.timers.tick(701);
  assert.equal(clips.length, 0);
  for (let i = 0; i < 10; i++) segment.push(loud);
  t.mock.timers.tick(699);
  assert.equal(clips.length, 0);
  segment.push(loud);
  t.mock.timers.tick(600);
  segment.push(quiet);
  t.mock.timers.tick(100);
  assert.equal(clips[0].length, 320 * 12);
  t.mock.timers.tick(1000);
  assert.equal(clips.length, 1);
});

test('連続発話は12秒で確定し、reset は保留中の発話を破棄する', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const clips: Int16Array[] = [];
  const segment = new Utterance(700, samples => clips.push(samples));
  for (let n = 0; n < 610; n++) segment.push(loud);
  segment.reset();
  t.mock.timers.tick(800);
  assert.deepEqual(clips.map(c => c.length), [192000]);
});
