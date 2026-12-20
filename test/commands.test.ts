import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildCommands, retiredCommands } from '../src/commands.ts';
import { presets } from '../src/presets.ts';

const commands = buildCommands().map(command => command.toJSON());

test('Discord のコマンド定義をシリアライズできる', () => {
  const names = commands.map(command => command.name);
  assert.deepEqual(names, ['join', 'style', 'say', 'stop', 'leave']);
  assert.deepEqual(retiredCommands, ['model', 'character']);
  for (const retired of retiredCommands) assert.ok(!names.includes(retired));
});

test('Discord の選択肢は口調と声だけ。プロフィール本文を含めない', () => {
  const [join, style] = commands;
  assert.ok(join.options && style.options);
  assert.ok('choices' in join.options[0] && 'choices' in style.options[0]);
  assert.deepEqual(join.options.map(o => o.name), ['tone', 'voice']);
  assert.deepEqual(style.options.map(o => o.name), ['tone', 'voice', 'preview']);
  assert.deepEqual(join.options[0].choices, style.options[0].choices);
  assert.deepEqual(join.options[0].choices?.map(c => c.value), Object.keys(presets.tones));
  assert.doesNotMatch(JSON.stringify([join, style]), /二十歳|猫、音楽|character|キャラクター/);
});

test('会話モデルは Discord のコマンドに出さない', () => {
  assert.doesNotMatch(JSON.stringify(commands), /model|モデル/);
});
