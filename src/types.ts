import type { Message } from 'chibi-runtime/llm';

export type { Message };
export type Voice = 'mio' | 'yamato';
export type Env = Record<string, string | undefined>;

/** Worker 内で動かす chibi-llm。 */
interface LocalModel {
  name: string;
  url?: undefined;
  key?: undefined;
}
/** Ollama または OpenAI 互換 API のモデル。 */
export interface ApiModel {
  name: string;
  /** Chat Completions のエンドポイント。 */
  url: string;
  key?: string;
}
export type Model = LocalModel | ApiModel;

/** CHAT_DEFAULT で選択した会話モデル。Bot の起動中は変わらない。 */
export interface ChatConfig {
  /** 会話モデルの ID（chibi-llm、ollama:モデル名、api:モデル名）。 */
  modelId: string;
  model: Model;
  /** 会話 API の待機時間 (ms)。 */
  timeout: number;
  /** Ollama と API のモデルに送るシステムプロンプトの全文（CHAT_SYSTEM_PROMPT）。chibi-llm では使わない。 */
  system: string;
}

/** 応答のきっかけ。text は指定文の読み上げ、samples は 16 kHz で録音した発話。 */
export type Input = { text: string; samples?: never } | { samples: Int16Array; text?: never };
/** 1回の応答に必要な入力と設定。 */
export type Turn = Input & {
  voice: Voice;
  tone?: string;
  history?: Message[];
};
export interface Reply {
  /** 24 kHz の合成音声。 */
  audio: Float32Array;
  /** 発話に応答した場合の、更新後の会話履歴。 */
  history?: Message[];
}
/** 1回の応答を生成する。発話を認識できなかった場合は null。 */
export type Run = (turn: Turn, signal?: AbortSignal) => Promise<Reply | null>;

interface RecognizeJob {
  samples: Int16Array;
}
export interface ChatJob {
  card: string;
  messages: Message[];
  name?: string;
}
interface SpeakJob {
  text: string;
  voice: Voice;
  speed: number;
}
/** Worker に依頼する推論。認識は文字列か null、会話は文字列、合成は音声を返す。 */
export type InferenceJob = RecognizeJob | ChatJob | SpeakJob;
type InferenceResult = string | Float32Array | null;
export type Infer = (job: InferenceJob) => Promise<InferenceResult>;

export type WorkerReply = { failed: true } | { result: InferenceResult };
export interface WorkerOptions {
  /** Worker 内で動かす会話モデル。会話 API を使う場合は null。 */
  chatModel: string | null;
  seed?: number;
}
