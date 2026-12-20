import { test } from 'node:test';
import assert from 'node:assert/strict';
import { apiReply, ChatError, spokenText } from '../src/chat.ts';
import { mockApi } from './helpers.ts';

// ChatError であることと文言の両方を確認する。
const chatError = (message: string) => (error: unknown) => error instanceof ChatError && error.message === message;

test('API タイムアウトと HTTP エラーで本文を出力しない', async t => {
  const base = await mockApi(t, (req, res) => {
    if (req.url === '/error') { res.writeHead(401); res.end('private'); }
  });
  const url = new URL('/error', base).href;
  const request = { system: '', messages: [] };
  await assert.rejects(apiReply({ url, name: 'm' }, { ...request, timeout: 5000 }), chatError('会話 API エラー HTTP 401'));
  await assert.rejects(apiReply({ url: base, name: 'm' }, { ...request, timeout: 80 }), chatError('会話 API がタイムアウトしました。'));
});

test('長文や推論タグを読み上げず、空の応答を拒否', () => {
  assert.equal(spokenText('一文目。' + 'あ'.repeat(130)), '一文目。');
  assert.equal(spokenText('い'.repeat(150)).length, 120);
  assert.throws(() => spokenText(null), chatError('会話 API の回答形式が不正です。'));
  assert.throws(() => spokenText('<think>非公開'), chatError('会話 API から読み上げ可能な回答がありません。'));
});
