import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyEndings, LOCAL_NAME, naming, persona } from '../src/persona.ts';
import { presets, validatePresets } from '../src/presets.ts';

test('既存の VOICE と TONE の設定を維持し、指定項目だけを上書きできる', () => {
  assert.equal(persona().summary, 'yobine・口調 フランク（casual）・声 mio');
  const env = { VOICE: 'yamato', TONE: 'calm' };
  assert.equal(persona({}, env).summary, 'yobine・口調 穏やか（calm）・声 yamato');
  const profile = persona({ voice: 'mio', tone: 'polite' }, env);
  assert.equal(profile.voice, 'mio');
  assert.equal(profile.localCard, '名前は' + LOCAL_NAME + '、年齢は二十歳、一人称はわたし、口調は落ち着いた丁寧語（〜です、〜ですね、〜でしょうか）、' +
    '性格は明るく落ち着いていて、やさしい、好きなものは猫、音楽、苦手なものは朝早く起きること。');
  assert.ok(!('character' in profile));
});

test('characters.json のプロフィールと既定口調を反映し、未登録の口調や声は拒否', () => {
  const custom = validatePresets({ ...structuredClone(presets), firstPerson: '私', likes: '貝殻', defaultTone: 'calm' });
  const profile = persona({}, {}, custom);
  assert.equal(profile.tone, 'calm');
  assert.match(profile.localCard, /一人称は私、.*好きなものは貝殻、苦手なものは朝早く起きること。$/);
  // プロトタイプのキーを登録済みの ID として扱わない。
  assert.throws(() => persona({ tone: 'toString' }), /未登録の TONE/);
  assert.throws(() => persona({ voice: 'constructor' }), /VOICE は mio または yamato/);
});

test('名前の表記を認識文、会話モデル、読み上げの間で変換', () => {
  const names = naming();
  assert.equal(names.heard('予備ねおはよう。'), 'yobineおはよう。');
  assert.equal(names.heard('ねえよびね、ヨビネって呼んでいい？'), 'ねえyobine、yobineって呼んでいい？');
  assert.equal(names.spoken('わたしはYobineだよ。'), 'わたしはヨビネだよ。');
  assert.equal(names.toLocal('yobineは何が好き？'), 'ハルは何が好き？');
  assert.equal(names.fromLocal('わたしはハルだよ。ハルシネーションに気をつけてね。'), 'わたしはyobineだよ。ハルシネーションに気をつけてね。');
  const symbols = naming({ name: 'a.b', reading: 'エービー' });
  assert.equal(symbols.spoken('axbとa.b'), 'axbとエービー');
});

test('語尾の規則は文ごとに最長一致で一度だけ適用し、規則がなければ変更しない', () => {
  const endings = { 'だよ。': 'です。', 'んだよ。': 'んです。', 'だね。': 'ですね。' };
  assert.equal(applyEndings('好きなんだよ。いい天気だね。行こう。', endings), '好きなんです。いい天気ですね。行こう。');
  assert.equal(applyEndings('だよ。だよ。', endings), 'です。です。');
  assert.equal(applyEndings('好きだよ。'), '好きだよ。');
  assert.equal(applyEndings('好きだよ', endings), '好きだよ');
});
