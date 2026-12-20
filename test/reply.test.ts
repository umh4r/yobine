import { test } from 'node:test';
import assert from 'node:assert/strict';
import { best, GOOD, score, tidy, utterance } from '../src/reply.ts';

test('認識文の文末に句点を補い、既にある記号は維持', () => {
  assert.equal(utterance(' 今日はめっちゃ疲れたよ '), '今日はめっちゃ疲れたよ。');
  assert.equal(utterance('好きな食べ物は何？'), '好きな食べ物は何？');
  assert.equal(utterance('そうだね。'), 'そうだね。');
  assert.equal(utterance(''), '');
});

test('生成文から区切り以降、途切れた文、連続する同じ文を除去', () => {
  assert.equal(tidy('おはよう。朝から元気だね。\n\n### 指示:\n次'), 'おはよう。朝から元気だね。');
  assert.equal(tidy('一日おつかれさま。座って休んでから温かいお'), '一日おつかれさま。');
  assert.equal(tidy('うん、またね'), 'うん、またね。');
  assert.equal(tidy('お疲れさま。お疲れさま。座ろうか。'), 'お疲れさま。座ろうか。');
  assert.equal(tidy(' </s>'), '');
});

test('話題がつながり減点のない返答は作り直さない', () => {
  assert.ok(score('明日が雨なら、傘を持つか迷うね。', { user: 'えっと明日雨らしいよ。' }) >= GOOD);
  assert.ok(score('おはよう。朝から元気だね。', { user: 'おはよう。' }) >= GOOD);
  assert.ok(score('こんにちは。わたしはミオだよ。', { user: 'こんにちは。', name: 'ミオ' }) >= GOOD);
});

test('はぐらかし、堂々巡り、焼き直し、聞かれていない自己紹介は選ばない', () => {
  const rain = { user: 'えっと明日雨らしいよ。' };
  assert.ok(score('明日の予報は見てないからわからないよ。', rain) < GOOD);
  assert.equal(best(['明日の予報は見てないからわからないよ。', '急に降るとびっくりするね。傘だけ持って出ようか。'], rain),
    '急に降るとびっくりするね。傘だけ持って出ようか。');
  assert.ok(score('猫は飼ってないよ。猫は猫で、猫は猫で飼ってるんだ。', { user: '猫飼ってるの？' }) < GOOD);
  const fish = { user: 'タマは魚が大好きなんだよ。', previous: ['タマって呼んでくれたらうれしいな。'], name: 'ミオ' };
  assert.equal(best(['タマって呼んでくれたらうれしいな。', 'わたしはミオだよ。', '魚が好きなんだね。魚のにおいもするの？'], fish),
    '魚が好きなんだね。魚のにおいもするの？');
  assert.ok(score('わたしはミオだよ。', { user: 'あなたの名前を教えて。', name: 'ミオ' }) > score('わたしはミオだよ。', fish));
  assert.equal(best(['うん、よろしくね。', 'わたしはミオだよ。'], { user: 'あなたの名前を教えて。', name: 'ミオ' }), 'わたしはミオだよ。');
  assert.ok(score('うん、よろしくね。', { user: 'お名前は？', name: 'ミオ' }) < GOOD);
});

test('候補が同点なら先の候補、空の候補しかなければ空文字', () => {
  assert.equal(best(['うん、そうだね。', 'うん、そうだよ。'], { user: 'そうなんだ。' }), 'うん、そうだね。');
  assert.equal(best(['', ''], { user: 'おはよう。' }), '');
  assert.equal(best([], { user: 'おはよう。' }), '');
});
