import type { Infer, InferenceJob, Message, Turn } from '../src/types.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chatConfig } from '../src/config.ts';
import { conversation } from '../src/conversation.ts';
import { LOCAL_NAME } from '../src/persona.ts';
import { mockApi } from './helpers.ts';

// 推論の模擬。認識結果と会話モデルの返答を固定し、合成は無音を返す。依頼されたジョブを jobs に記録する。
function fakeInfer(heard: string, answer: string, jobs: InferenceJob[] = []): Infer {
  return async job => {
    jobs.push(job);
    if ('samples' in job) return heard;
    if ('card' in job) return answer;
    return new Float32Array(480);
  };
}

const spokenTexts = (jobs: InferenceJob[]) => jobs.flatMap(job => 'text' in job ? [job.text] : []);

test('Ollama と互換 API に .env のシステムプロンプト、認識文、直近の履歴を送信。API キーは送信先を分離', async t => {
  const requests: {
    auth?: string;
    url?: string;
    body: { model: string; messages: { role: string; content: string }[] };
  }[] = [];
  const url = await mockApi(t, async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    requests.push({ auth: req.headers.authorization, url: req.url, body: JSON.parse(raw) });
    res.end(JSON.stringify({ choices: [{ message: { content: '<think>推論</think>**こんにちは**。' } }] }));
  });
  const env = {
    OLLAMA_BASE_URL: url, OLLAMA_MODELS: 'test:3b', CHAT_API_MODELS: 'other',
    CHAT_API_BASE_URL: url + '/', CHAT_API_KEY: 'only-api', CHAT_SYSTEM_PROMPT: '一行目\\n二行目'
  };
  const jobs: InferenceJob[] = [];
  const history: Message[] = Array.from({ length: 8 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: String(i) }));
  const job: Turn = { history, voice: 'mio', tone: 'polite', samples: new Int16Array(123) };
  for (const model of ['ollama:test:3b', 'api:other']) {
    const run = conversation(chatConfig({ ...env, CHAT_DEFAULT: model }), fakeInfer('こんにちは', '会話 API の使用時は依頼しない', jobs));
    const result = await run(job);
    assert.ok(result?.history);
    assert.equal(spokenTexts(jobs).at(-1), 'こんにちは。');
    assert.equal(result.history.length, 6);
    const request = requests.at(-1);
    assert.ok(request);
    assert.equal(request.url, '/v1/chat/completions');
    const body = request.body;
    assert.deepEqual(Object.keys(body).toSorted(), ['messages', 'model', 'stream']);
    // 口調を選んでも、システムプロンプトは .env の全文のまま。
    assert.deepEqual(body.messages[0], { role: 'system', content: '一行目\n二行目' });
    assert.deepEqual(body.messages.slice(1), [...history.slice(-6), { role: 'user', content: 'こんにちは。' }]);
    // 指定文の読み上げは会話 API に送信しない。
    await run({ voice: 'mio', text: '読み上げ' });
    assert.equal(spokenTexts(jobs).at(-1), '読み上げ');
  }
  assert.deepEqual(requests.map(r => r.auth), [undefined, 'Bearer only-api']);
  assert.deepEqual(requests.map(r => r.body.model), ['test:3b', 'other']);
  assert.ok(jobs.every(sent => !('card' in sent)));
});

test('認識中の中止は会話 API に送信しない', async t => {
  let requests = 0;
  const url = await mockApi(t, (_, res) => {
    requests++;
    res.end('{}');
  });
  const abort = new AbortController();
  const config = chatConfig({ OLLAMA_MODELS: 'test', OLLAMA_BASE_URL: url, CHAT_DEFAULT: 'ollama:test', CHAT_SYSTEM_PROMPT: '短く答える。' });
  const run = conversation(config, async () => {
    abort.abort();
    return '未送信';
  });
  await assert.rejects(run({ voice: 'mio', samples: new Int16Array(1) }, abort.signal), { name: 'AbortError' });
  assert.equal(requests, 0);
});

test('ローカル会話モデルに選択した設定、TTS に声と速度を適用', async () => {
  const jobs: InferenceJob[] = [];
  const run = conversation(chatConfig({}), fakeInfer('こんにちは', 'やっほー。', jobs));
  await run({ samples: new Int16Array(1), voice: 'yamato', tone: 'bright' });
  assert.ok('card' in jobs[1]);
  assert.match(jobs[1].card, /^名前はハル、年齢は二十歳、.*口調は元気なくだけた口調.*好きなものは猫、音楽/);
  assert.deepEqual(jobs[1].messages, [{ role: 'user', content: 'こんにちは。' }]);
  assert.deepEqual(jobs[2], { text: 'やっほー。', voice: 'yamato', speed: 1.08 });
});

test('語尾の補正は生成結果と履歴に反映し、読み上げ指定文は変更しない', async () => {
  const jobs: InferenceJob[] = [];
  const run = conversation(chatConfig({}), fakeInfer('こんにちは', '好きだよ。いい天気だね。', jobs));
  const input = { voice: 'mio', tone: 'polite' } as const;
  const reply = await run({ ...input, samples: new Int16Array(1) });
  assert.deepEqual(spokenTexts(jobs), ['好きです。いい天気ですね。']);
  assert.equal(reply?.history?.at(-1)?.content, '好きです。いい天気ですね。');
  await run({ ...input, text: '好きだよ。' });
  assert.deepEqual(spokenTexts(jobs), ['好きです。いい天気ですね。', '好きだよ。']);
});

test('chibi-llm には復唱できる名前で渡し、返答・履歴・読み上げは characters.json の名前にする', async () => {
  const jobs: InferenceJob[] = [];
  const run = conversation(chatConfig({}), fakeInfer('ねえよびね今日は何してたの', 'わたしはハルだよ。', jobs));
  const history = [{ role: 'user', content: '名前は？' }, { role: 'assistant', content: 'yobineだよ。' }] as const;
  const reply = await run({ samples: new Int16Array(1), voice: 'mio', history: [...history] });
  assert.ok('card' in jobs[1] && 'text' in jobs[2]);
  assert.equal(jobs[1].name, LOCAL_NAME);
  assert.deepEqual(jobs[1].messages.map(m => m.content), ['名前は？', 'ハルだよ。', 'ねえハル今日は何してたの。']);
  assert.equal(jobs[2].text, 'わたしはヨビネだよ。');
  assert.deepEqual(reply?.history?.slice(-2).map(m => m.content), ['ねえyobine今日は何してたの。', 'わたしはyobineだよ。']);
});
