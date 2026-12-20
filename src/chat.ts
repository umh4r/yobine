import type { ApiModel, Message } from './types.ts';

/** 会話 API の呼び出しに失敗した。通話では音声で設定の確認を案内する。 */
export class ChatError extends Error {}

interface ChatRequest {
  /** システムプロンプト。 */
  system: string;
  messages: Message[];
  /** 応答を待つ時間 (ms)。 */
  timeout: number;
  signal?: AbortSignal;
}

/** 読み上げる回答の上限（文字数）。 */
const MAX_SPOKEN = 120;

/** 会話 API の回答から、読み上げない部分（推論、コード、URL、Markdown の記号）を除く。 */
export function spokenText(raw: unknown) {
  if (typeof raw !== 'string') throw new ChatError('会話 API の回答形式が不正です。');
  const clean = raw
    .replace(/<think\b[^>]*>[\s\S]*?(?:<\/think>|$)/gi, '')
    .replace(/```[\s\S]*?(?:```|$)/g, '')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/[*#`_]/g, '')
    .replace(/\s+/g, ' ').trim();
  if (!/[\p{L}\p{N}]/u.test(clean)) throw new ChatError('会話 API から読み上げ可能な回答がありません。');
  const chars = Array.from(clean);
  if (chars.length <= MAX_SPOKEN) return clean;
  // 長い回答は上限内の最後の文末で切る。文末がなければ句点で終える。
  const short = chars.slice(0, MAX_SPOKEN - 1).join('');
  return short.match(/^.*[。！？!?]/u)?.[0] || short + '。';
}

/** OpenAI 互換の Chat Completions API に問い合わせ、読み上げる文を返す。 */
export async function apiReply(model: ApiModel, { system, messages, timeout, signal }: ChatRequest) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (model.key) headers.Authorization = 'Bearer ' + model.key;
  const deadline = AbortSignal.timeout(timeout);
  try {
    const response = await fetch(model.url, {
      method: 'POST', headers, redirect: 'error',
      signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
      body: JSON.stringify({
        model: model.name, stream: false,
        messages: [{ role: 'system', content: system }, ...messages]
      })
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new ChatError('会話 API エラー HTTP ' + response.status);
    }
    const data = await response.json() as { choices?: { message?: { content?: unknown } }[] } | null;
    return spokenText(data?.choices?.[0]?.message?.content);
  } catch (error) {
    // 呼び出し元の中止はそのまま伝える。それ以外は本文を含めずに失敗を知らせる。
    signal?.throwIfAborted();
    if (error instanceof ChatError) throw error;
    throw new ChatError(deadline.aborted ? '会話 API がタイムアウトしました。' : '会話 API の接続または応答形式を確認してください。');
  }
}
