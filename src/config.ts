import type { ChatConfig, Env, Model } from './types.ts';
import { isVoice } from './persona.ts';

interface BotConfig {
  token: string;
  guildId: string;
  /** 個人専用モードで応答する相手。未設定なら同じ VC の全員に応答する。 */
  allowed?: string;
  /** 発話終了とみなす無音の長さ (ms)。 */
  silenceMs: number;
  /** /join で省略した項目の既定値。 */
  defaults: Env;
}

const DISCORD_ID = /^\d{17,20}$/;
const MODEL_NAME = /^[a-zA-Z0-9_.:/@+-]+$/;
const LOCAL_MODELS = ['chibi-llm', 'chibi-llm:int4'];
const MAX_MODEL_ID_LENGTH = 100;
/** Bot と同じ端末を指すホスト名。host.docker.internal は、コンテナから見た Docker の実行端末。 */
const SAME_DEVICE_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', 'host.docker.internal']);

function inRange(value: number, min: number, max: number) {
  return Number.isInteger(value) && value >= min && value <= max;
}

/** Bot の起動に必要な .env の項目を検証する。 */
export function botConfig(env: Env = process.env): BotConfig {
  const { DISCORD_TOKEN: token, GUILD_ID: guildId, ALLOWED_USER_ID: allowed, VOICE: voice = 'mio' } = env;
  const silenceMs = Number(env.SILENCE_MS ?? 700);
  if (allowed && !DISCORD_ID.test(allowed)) {
    throw new Error('個人専用の ALLOWED_USER_ID が不正です。全員で使う場合は項目を削除してください。');
  }
  if (!token || !guildId || !DISCORD_ID.test(guildId) || !isVoice(voice) || !inRange(silenceMs, 350, 2000)) {
    throw new Error('.env の DISCORD_TOKEN、GUILD_ID、VOICE、SILENCE_MS を確認してください。');
  }
  return { token, guildId, allowed, silenceMs, defaults: { VOICE: voice, TONE: env.TONE } };
}

// ベース URL から Chat Completions のエンドポイントを作る。平文の HTTP は同じ端末の接続先だけに許可する。
function endpoint(raw?: string) {
  let url;
  try { url = new URL(raw ?? ''); } catch { throw new Error('会話 API の URL が不正です。'); }
  const sameDevice = SAME_DEVICE_HOSTS.has(url.hostname);
  const secure = url.protocol === 'https:' || (sameDevice && url.protocol === 'http:');
  if (!secure || url.username || url.password || url.search || url.hash) {
    throw new Error('会話 API には HTTPS、または localhost か host.docker.internal の HTTP を指定してください。認証情報やクエリは指定できません。');
  }
  url.pathname = url.pathname.replace(/\/+$/, '') + '/chat/completions';
  return url.href;
}

/** 会話モデルを .env から決める。ローカルの chibi-llm と、登録した Ollama・API のモデルから CHAT_DEFAULT で選ぶ。 */
export function chatConfig(env: Env = process.env): ChatConfig {
  const models = new Map<string, Model>(LOCAL_MODELS.map((name): [string, Model] => [name, { name }]));
  function register(prefix: string, names?: string, baseUrl?: string, key?: string) {
    for (const name of (names ?? '').split(',').map(item => item.trim()).filter(Boolean)) {
      const id = prefix + ':' + name;
      if (id.length > MAX_MODEL_ID_LENGTH || !MODEL_NAME.test(name)) {
        throw new Error('会話モデル名の文字種または長さが不正です。');
      }
      models.set(id, { name, url: endpoint(baseUrl), key });
    }
  }
  register('ollama', env.OLLAMA_MODELS, env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434/v1');
  register('api', env.CHAT_API_MODELS, env.CHAT_API_BASE_URL, env.CHAT_API_KEY?.trim());
  const modelId = env.CHAT_DEFAULT?.trim() || LOCAL_MODELS[0];
  const model = models.get(modelId);
  if (!model) throw new Error('CHAT_DEFAULT が候補にありません。ollama: または api: の接頭辞も確認してください。');
  const timeout = Number(env.CHAT_TIMEOUT_MS || 30000);
  if (!inRange(timeout, 1000, 120000)) {
    throw new Error('CHAT_TIMEOUT_MS は1000〜120000の整数で指定してください。');
  }
  // 引用符なしや一重引用符で書いた \n も改行として扱う。
  const system = (env.CHAT_SYSTEM_PROMPT ?? '').replaceAll('\\n', '\n').trim();
  if (model.url && !system) {
    throw new Error('ollama: または api: のモデルを使うには、.env の CHAT_SYSTEM_PROMPT にシステムプロンプトの全文を記載してください。');
  }
  return { modelId, model, timeout, system };
}

/** 端末内で動かす会話モデルかどうか。それ以外は認識文と履歴を設定先に送信する。 */
export function isLocalModel(id: string) {
  return id.startsWith('chibi-llm');
}

export function modelInfo(id: string) {
  return isLocalModel(id) ? id + '（端末内）' : id + '（認識文と会話履歴を設定先に送信）';
}
