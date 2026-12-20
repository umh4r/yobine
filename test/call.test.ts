import type { TestContext } from 'node:test';
import type { Reply, Turn } from '../src/types.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AudioPlayerStatus, VoiceConnectionStatus } from '@discordjs/voice';
import { packets } from '../src/audio.ts';
import { messages, setup, talk, tick } from './helpers.ts';

test('開始者の音声から一度だけ応答し、再生中は音声を無視する', async t => {
  const jobs: Turn[] = [];
  const { call, stream, player } = setup(t, async job => {
    jobs.push(job);
    return { audio: new Float32Array(480), history: messages('entry') };
  });
  const audio = Float32Array.from({ length: 12000 }, (_, i) => Math.sin(i / 13) * 0.5);
  for (const p of packets(audio)) stream.write(p);
  call.speakers.get('caller')!.segment.flush();
  await tick();
  assert.ok(player.audio);
  assert.equal(jobs[0].voice, 'mio');
  assert.ok(jobs[0].samples && jobs[0].samples.length >= 8000);
  for (const p of packets(audio)) stream.write(p);
  call.speakers.get('caller')!.segment.flush();
  assert.equal(jobs.length, 1);
  assert.deepEqual(call.speakers.get('caller')!.history, messages('entry'));
  call.stop();
  assert.deepEqual(call.speakers.get('caller')!.history, []);
});

// 応答の生成中に stop または close を実行し、その後で生成が完了した状態にする。
async function finishAfter(t: TestContext, action: 'stop' | 'close') {
  const pending = Promise.withResolvers<Reply>();
  const { call, player } = setup(t, () => pending.promise);
  const result = call.respond({ text: 'テスト' });
  assert.equal(await call.respond({ text: '重複' }), false);
  call[action]();
  pending.resolve({ audio: new Float32Array(480), history: messages('entry') });
  assert.equal(await result, false);
  return { call, player };
}

test('stop 後に生成が完了しても再生しない', async t => {
  const { call, player } = await finishAfter(t, 'stop');
  assert.equal(player.audio, undefined);
  assert.deepEqual(call.speakers.get('caller')?.history, []);
});

test('close 後に生成が完了しても再生しない', async t => {
  const { call, player } = await finishAfter(t, 'close');
  assert.equal(player.audio, undefined);
  assert.equal(call.speakers.size, 0);
});

test('切断時は受信を停止し、次の通話を許可する', t => {
  const { ctl, call, stream } = setup(t);
  call.connection.emit(VoiceConnectionStatus.Disconnected);
  assert.equal(ctl.call, undefined);
  assert.ok(stream.destroyed);
  assert.equal(call.connection.state.status, VoiceConnectionStatus.Destroyed);
});

test('2人が続けて話すと最後に話した人だけに応答し、履歴を分離する', async t => {
  const jobs: { job: Turn; signal?: AbortSignal }[] = [];
  const { ctl, call, streams, player } = setup(t, async (job, signal) => {
    jobs.push({ job, signal });
    return { audio: new Float32Array(480), history: messages('answer' + jobs.length) };
  });
  ctl.moved('guest', 'vc', 'bot', false);
  call.speakers.get('caller')!.history = messages('caller-only');
  talk(call, streams, 'caller');
  talk(call, streams, 'guest');
  await tick();
  assert.equal(jobs.length, 2);
  assert.deepEqual(jobs.map(({ signal }) => signal?.aborted), [true, false]);
  assert.deepEqual(jobs[0].job.history, messages('caller-only'));
  assert.deepEqual(jobs[1].job.history, []);
  assert.ok(player.audio);
  assert.deepEqual(call.speakers.get('caller')!.history, messages('caller-only'));
  assert.deepEqual(call.speakers.get('guest')!.history, messages('answer2'));
  player.stop();
  player.emit(AudioPlayerStatus.Idle);
  await tick();
  assert.equal(jobs.length, 2);
  call.stop();
  for (const speaker of call.speakers.values()) assert.deepEqual(speaker.history, []);
});

test('立て続けに話すと、生成中の応答を破棄して最後の発話だけに応答する', async t => {
  const first = Promise.withResolvers<Reply>();
  const jobs: { job: Turn; signal?: AbortSignal }[] = [];
  const { call, streams, player } = setup(t, async (job, signal) => {
    jobs.push({ job, signal });
    return jobs.length === 1 ? first.promise : { audio: new Float32Array(480), history: messages('answer' + jobs.length) };
  });
  talk(call, streams, 'caller');
  talk(call, streams, 'caller');
  talk(call, streams, 'caller', 19200);
  await tick();
  assert.equal(jobs.length, 3);
  assert.deepEqual(jobs.map(({ signal }) => signal?.aborted), [true, true, false]);
  assert.ok(jobs[2].job.samples!.length > jobs[0].job.samples!.length);
  assert.ok(player.audio);
  assert.deepEqual(call.speakers.get('caller')!.history, messages('answer3'));
  first.resolve({ audio: new Float32Array(480), history: messages('stale') });
  await tick();
  assert.deepEqual(call.speakers.get('caller')!.history, messages('answer3'));
});

test('読み上げの生成中に話しても読み上げを破棄せず、再生後に最後に話した人だけに応答する', async t => {
  const first = Promise.withResolvers<Reply>();
  const jobs: { job: Turn; signal?: AbortSignal }[] = [];
  const { ctl, call, streams, player } = setup(t, async (job, signal) => {
    jobs.push({ job, signal });
    return jobs.length === 1 ? first.promise : { audio: new Float32Array(480) };
  });
  ctl.moved('guest', 'vc', 'bot', false);
  call.speakers.get('guest')!.history = messages('guest-only');
  const said = call.respond({ text: 'テスト' });
  talk(call, streams, 'caller');
  talk(call, streams, 'guest');
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].signal?.aborted, false);
  first.resolve({ audio: new Float32Array(480) });
  assert.equal(await said, true);
  player.stop();
  player.emit(AudioPlayerStatus.Idle);
  await tick();
  assert.equal(jobs.length, 2);
  assert.deepEqual(jobs[1].job.history, messages('guest-only'));
});
