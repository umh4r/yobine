import { test } from 'node:test';
import assert from 'node:assert/strict';
import { botConfig, chatConfig } from '../src/config.ts';

const required = { DISCORD_TOKEN: 'token', GUILD_ID: '123456789012345678' };

test('必須の2項目だけで起動でき、省略した項目は既定値になる', () => {
  assert.deepEqual(botConfig(required), {
    token: 'token', guildId: '123456789012345678', allowed: undefined, silenceMs: 700,
    defaults: { VOICE: 'mio', TONE: undefined }
  });
  const custom = botConfig({
    ...required, ALLOWED_USER_ID: '876543210987654321', SILENCE_MS: '2000', VOICE: 'yamato', TONE: 'downer'
  });
  assert.equal(custom.allowed, '876543210987654321');
  assert.equal(custom.silenceMs, 2000);
  assert.deepEqual(custom.defaults, { VOICE: 'yamato', TONE: 'downer' });
  assert.equal(botConfig({ ...required, SILENCE_MS: '350' }).silenceMs, 350);
});

test('トークン、サーバー ID、声、無音時間の不備を拒否', () => {
  const invalid = [
    { DISCORD_TOKEN: '' }, { GUILD_ID: undefined }, { GUILD_ID: '1234' }, { GUILD_ID: 'x'.repeat(18) },
    { VOICE: 'sora' },
    { SILENCE_MS: '349' }, { SILENCE_MS: '2001' }, { SILENCE_MS: '700.5' }, { SILENCE_MS: 'fast' }
  ];
  for (const env of invalid) {
    assert.throws(() => botConfig({ ...required, ...env }), /DISCORD_TOKEN、GUILD_ID、VOICE、SILENCE_MS/, JSON.stringify(env));
  }
});

test('個人専用の ALLOWED_USER_ID は形式を確認し、空欄は全員向けとして扱う', () => {
  assert.throws(() => botConfig({ ...required, ALLOWED_USER_ID: 'me' }), /ALLOWED_USER_ID/);
  assert.ok(!botConfig({ ...required, ALLOWED_USER_ID: '' }).allowed);
});

test('追加設定なしでは端末内の chibi-llm を使い、通信先を持たない', () => {
  assert.deepEqual(chatConfig({}), { modelId: 'chibi-llm', model: { name: 'chibi-llm' }, timeout: 30000, system: '' });
  assert.deepEqual(chatConfig({ CHAT_DEFAULT: 'chibi-llm:int4' }).model, { name: 'chibi-llm:int4' });
});

test('会話モデルは CHAT_DEFAULT で決まり、API キーは CHAT_API_MODELS のモデルだけに付ける', () => {
  const env = {
    OLLAMA_MODELS: 'qwen2.5:3b', CHAT_API_MODELS: 'org/model,test',
    CHAT_API_KEY: ' secret ', CHAT_API_BASE_URL: 'https://example.org/v1/', CHAT_TIMEOUT_MS: '60000',
    CHAT_SYSTEM_PROMPT: '短く答える。'
  };
  assert.equal(chatConfig(env).modelId, 'chibi-llm');
  assert.deepEqual(chatConfig({ ...env, CHAT_DEFAULT: 'api:org/model' }), {
    modelId: 'api:org/model',
    model: { name: 'org/model', url: 'https://example.org/v1/chat/completions', key: 'secret' },
    timeout: 60000, system: '短く答える。'
  });
  assert.equal(chatConfig({ ...env, CHAT_DEFAULT: 'api:test' }).model.name, 'test');
  assert.deepEqual(chatConfig({ ...env, CHAT_DEFAULT: 'ollama:qwen2.5:3b' }).model, {
    name: 'qwen2.5:3b', url: 'http://127.0.0.1:11434/v1/chat/completions', key: undefined
  });
});

test('Ollama と API のモデルは CHAT_SYSTEM_PROMPT が必須。全文をそのまま使い、\\n は改行にする', () => {
  const env = { OLLAMA_MODELS: 'm', CHAT_API_MODELS: 'm', CHAT_API_BASE_URL: 'https://example.org/v1' };
  for (const CHAT_DEFAULT of ['ollama:m', 'api:m']) {
    assert.throws(() => chatConfig({ ...env, CHAT_DEFAULT }), /CHAT_SYSTEM_PROMPT にシステムプロンプトの全文/);
    assert.throws(() => chatConfig({ ...env, CHAT_DEFAULT, CHAT_SYSTEM_PROMPT: ' \\n ' }), /CHAT_SYSTEM_PROMPT/);
    assert.equal(chatConfig({ ...env, CHAT_DEFAULT, CHAT_SYSTEM_PROMPT: ' 一行目\\n二行目\n三行目 ' }).system, '一行目\n二行目\n三行目');
  }
  // chibi-llm は学習したカードで動くので、未設定でも起動できる。
  assert.equal(chatConfig(env).system, '');
});

test('Docker 内からは host.docker.internal の HTTP で PC 上のサーバーに接続できる', () => {
  const env = { CHAT_API_MODELS: 'local', CHAT_DEFAULT: 'api:local', CHAT_SYSTEM_PROMPT: '短く答える。' };
  const config = chatConfig({ ...env, CHAT_API_BASE_URL: 'http://host.docker.internal:7412/v1' });
  assert.equal(config.model.url, 'http://host.docker.internal:7412/v1/chat/completions');
  assert.equal(chatConfig({ OLLAMA_MODELS: 'm', OLLAMA_BASE_URL: 'http://host.docker.internal:11434/v1', CHAT_DEFAULT: 'ollama:m', CHAT_SYSTEM_PROMPT: '短く答える。' }).model.url,
    'http://host.docker.internal:11434/v1/chat/completions');
  // 名前が似ているだけのホストや LAN 内の別の端末には、平文の HTTP で送信しない。
  for (const host of ['host.docker.internal.example.org', 'docker.internal', '192.168.1.10']) {
    assert.throws(() => chatConfig({ ...env, CHAT_API_BASE_URL: 'http://' + host + ':7412/v1' }), /HTTPS、または localhost/, host);
  }
});

test('未登録モデル、外部 HTTP、認証情報付き URL、不正なモデル名と待機時間を拒否', () => {
  assert.throws(() => chatConfig({ CHAT_DEFAULT: 'unknown' }), /CHAT_DEFAULT が候補にありません/);
  // 接頭辞のない ID は登録したモデルに一致しない。
  assert.throws(() => chatConfig({ OLLAMA_MODELS: 'test', CHAT_DEFAULT: 'test' }), /CHAT_DEFAULT が候補にありません/);
  const rejected = {
    'http://example.org': /HTTPS、または localhost か host\.docker\.internal の HTTP/,
    'https://user:pass@example.org': /認証情報やクエリは指定できません/,
    'https://host/v1?key=123': /認証情報やクエリは指定できません/,
    '': /URL が不正/
  };
  // 使用しないモデルでも、登録した時点で送信先を検証する。
  for (const [url, reason] of Object.entries(rejected)) {
    assert.throws(() => chatConfig({ CHAT_API_MODELS: 'sample', CHAT_API_BASE_URL: url }), reason);
  }
  assert.throws(() => chatConfig({ OLLAMA_MODELS: 'bad name' }), /文字種または長さが不正/);
  assert.throws(() => chatConfig({ CHAT_TIMEOUT_MS: '999' }), /CHAT_TIMEOUT_MS は1000〜120000/);
});
