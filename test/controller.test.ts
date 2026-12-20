import type { Options } from './helpers.ts';
import type { Reply, Turn } from '../src/types.ts';
import type { Controller } from '../src/controller.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { retiredCommands } from '../src/commands.ts';
import { interaction, messages, setup, talk, tick } from './helpers.ts';

const OWNER_ONLY = /通話管理者専用/;

function edit(ctl: Controller, values: Options = {}, id = 'caller') {
  return ctl.handle(interaction('style', values, id));
}

test('他ユーザーは操作不可。開始者の移動で自動終了する', async t => {
  const { ctl, call, stream } = setup(t);
  assert.match(await ctl.handle(interaction('leave', {}, 'other')), OWNER_ONLY);
  ctl.moved('other', null, 'bot');
  assert.equal(call.closed, false);
  ctl.moved('caller', 'another', 'bot');
  assert.equal(ctl.call, undefined);
  assert.ok(stream.destroyed);
});

test('通話中の設定確認と声だけの変更は履歴を維持。口調の変更は履歴を消去', async t => {
  const { call, ctl } = setup(t);
  call.speakers.get('caller')!.history = messages('previous');
  assert.equal(await edit(ctl), 'yobine・口調 フランク（casual）・声 mio');
  assert.match(await edit(ctl, { tone: 'polite' }, 'other'), OWNER_ONLY);
  assert.equal(await edit(ctl, { tone: '__proto__' }), '口調と声の候補を確認してください。');
  assert.equal(await edit(ctl, { voice: 'yamato' }), 'yobine・口調 フランク（casual）・声 yamato');
  assert.equal(call.profile.tone, 'casual');
  assert.equal(call.profile.voice, 'yamato');
  assert.deepEqual(call.speakers.get('caller')!.history, messages('previous'));
  assert.match(await edit(ctl, { tone: 'polite' }), /^yobine・口調 丁寧（polite）・声 yamato。会話履歴をリセット/);
  assert.equal(call.profile.tone, 'polite');
  assert.equal(call.profile.voice, 'yamato');
  assert.deepEqual(call.speakers.get('caller')!.history, []);
});

test('廃止した model と character のコマンドは受け付けない', async t => {
  const { call, ctl } = setup(t);
  call.speakers.get('caller')!.history = messages('previous');
  for (const name of retiredCommands) {
    assert.equal(await ctl.handle(interaction(name, { name: 'ollama:test', tone: 'polite' }, 'caller')), '未対応のコマンドです。');
  }
  assert.equal(call.profile.tone, 'casual');
  assert.deepEqual(call.speakers.get('caller')!.history, messages('previous'));
});

test('口調を変更すると生成中の応答を破棄し、選択した挨拶を再生する', async t => {
  const pending = Promise.withResolvers<Reply>();
  const jobs: { job: Turn; signal: AbortSignal }[] = [];
  const { call, ctl } = setup(t, async (job, signal) => {
    assert.ok(signal);
    jobs.push({ job, signal });
    return jobs.length === 1 ? pending.promise : { audio: new Float32Array(480) };
  });
  const prior = call.respond({ samples: new Int16Array(16000) });
  await edit(ctl, { tone: 'downer', preview: true });
  assert.equal(jobs[0].signal.aborted, true);
  assert.equal(jobs[1].job.tone, 'downer');
  assert.equal(jobs[1].job.text, call.profile.greeting);
  pending.resolve({ audio: new Float32Array(480), history: messages('prior') });
  assert.equal(await prior, false);
  assert.deepEqual(call.speakers.get('caller')!.history, []);
});

test('同じVCの途中参加者だけを自動登録し、別VCやBotを除外する', t => {
  const { ctl, call, streams } = setup(t);
  ctl.moved('guest', 'vc', 'bot', false);
  const first = streams.get('guest');
  assert.ok(first);
  ctl.moved('guest', 'vc', 'bot', false);
  assert.equal(first, streams.get('guest'));
  ctl.moved('music', 'vc', 'bot', true);
  ctl.moved('bot', 'vc', 'bot', true);
  ctl.moved('visitor', 'other', 'bot', false);
  assert.deepEqual([...call.speakers.keys()], ['caller', 'guest']);
  ctl.moved('guest', 'other', 'bot', false);
  assert.ok(first.destroyed);
  assert.equal(call.speakers.size, 1);
});

test('個人専用モードでは他のメンバーを購読しない', async t => {
  const { ctl, call } = setup(t);
  ctl.config.allowed = 'caller';
  ctl.moved('guest', 'vc', 'bot', false);
  assert.match(await ctl.handle(interaction('join', {}, 'guest')), /利用権限/);
  assert.deepEqual([...call.speakers.keys()], ['caller']);
});

test('退出時に応答と待機中の発話を破棄。管理権を引き継ぎ最後の参加者が退出したら終了', async t => {
  const pending = Promise.withResolvers<Reply>();
  const jobs: Turn[] = [];
  const { ctl, call, streams, player } = setup(t, async job => {
    jobs.push(job);
    return pending.promise;
  });
  ctl.moved('guest', 'vc', 'bot', false);
  ctl.moved('other', 'vc', 'bot', false);
  const said = call.respond({ text: 'テスト' });
  talk(call, streams, 'guest');
  ctl.moved('guest', null, 'bot');
  ctl.moved('caller', null, 'bot');
  pending.resolve({ audio: new Float32Array(480) });
  assert.equal(await said, false);
  await tick();
  assert.equal(jobs.length, 1);
  assert.equal(player.audio, undefined);
  assert.equal(call.closed, false);
  assert.equal(call.owner, 'other');
  assert.match(await ctl.handle(interaction('stop', {}, 'other')), /停止/);
  ctl.moved('other', null, 'bot');
  assert.ok(call.closed);
  assert.equal(ctl.call, undefined);
  assert.equal(call.speakers.size, 0);
});

test('ユーザーID未設定時は別のメンバーも開始でき、通話中は再度の参加操作が不要', async t => {
  const { ctl, call } = setup(t);
  ctl.moved('guest', 'vc', 'bot', false);
  assert.equal(await ctl.handle(interaction('join', {}, 'guest')), '通話中です。参加操作は不要です。chibi-llm（端末内）。');
  call.close();
  const { ChannelType } = await import('discord.js');
  const command = interaction('join', {}, 'guest');
  const channel = command.guild.voiceStates.cache.get('guest')!.channel!;
  Object.assign(channel, { type: ChannelType.GuildVoice, permissionsFor: () => ({ has: () => true }) });
  Object.assign(command.guild, { members: { me: {} } });
  const join = t.mock.method(ctl, 'join', async () => 'started');
  assert.equal(await ctl.handle(command), 'started');
  assert.equal(join.mock.calls[0].arguments[1], 'guest');
});
