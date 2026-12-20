import { test } from 'node:test';
import assert from 'node:assert/strict';
import { presets, validatePresets } from '../src/presets.ts';

// casual の口調の一部だけを書き換えた設定。
function withCasual(tone: object) {
  return { ...presets, tones: { ...presets.tones, casual: { ...presets.tones.casual, ...tone } } };
}

test('同梱の characters.json は検証を通り、内容を変えずに返す', () => {
  assert.deepEqual(validatePresets(structuredClone(presets)), presets);
});

test('プロフィールの不備を、項目名を示して拒否', () => {
  assert.throws(() => validatePresets({ ...presets, name: '' }), /characters\.json の name は1〜32文字/);
  assert.throws(() => validatePresets({ ...presets, age: '' }), /characters\.json の age は1〜16文字/);
  assert.throws(() => validatePresets({ ...presets, personality: undefined }), /characters\.json の personality は1〜60文字/);
  assert.throws(() => validatePresets({ ...presets, reading: 'yobine' }), /reading は名前の読みをカタカナ/);
  assert.throws(() => validatePresets({ ...presets, heard: ['ね'] }), /heard は2〜16文字の語/);
  assert.throws(() => validatePresets(null), /characters\.json の name/);
});

test('口調の不備を、口調の ID と項目名を示して拒否', () => {
  assert.throws(() => validatePresets({ ...presets, defaultTone: 'missing' }), /defaultTone が tones に未登録/);
  assert.throws(() => validatePresets({ ...presets, tones: {} }), /tones は1〜25件/);
  assert.throws(() => validatePresets({ ...presets, tones: { 'Bad ID': presets.tones.casual } }), /口調の ID が不正/);
  assert.throws(() => validatePresets(withCasual({ speed: 5 })), /casual\.speed は0\.8〜1\.2/);
  assert.throws(() => validatePresets(withCasual({ greeting: '' })), /casual\.greeting は1〜100文字/);
  assert.throws(() => validatePresets(withCasual({ endings: { '句点なし': 'です。' } })), /casual\.endings の形式が不正/);
});
