import type { ChatConfig, InferenceJob, WorkerOptions, WorkerReply } from './types.ts';
import { Worker } from 'node:worker_threads';
import { once } from 'node:events';
import { conversation } from './conversation.ts';
import { prepare, SPEECH_MODELS } from './models.ts';

export type Engine = Awaited<ReturnType<typeof startEngine>>;

async function request(worker: Worker, job: InferenceJob) {
  const reply = once(worker, 'message');
  // 録音は複製せず Worker に移譲する。
  const buffer = 'samples' in job ? job.samples.buffer : undefined;
  worker.postMessage(job, buffer instanceof ArrayBuffer ? [buffer] : []);
  const [message] = await reply as [WorkerReply];
  if ('failed' in message) throw new Error('音声処理に失敗');
  return message.result;
}

/** モデルを用意して推論用の Worker を起動する。run は1回の応答を生成する。 */
export async function startEngine(config: ChatConfig, seed?: number) {
  await prepare(SPEECH_MODELS);
  const chatModel = config.model.url ? null : config.model.name;
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { workerData: { seed, chatModel } satisfies WorkerOptions });
  await once(worker, 'message');
  // 単一サーバー用。前のジョブが終了してから次のジョブを実行する。
  let tail: Promise<unknown> = Promise.resolve();
  function infer(job: InferenceJob) {
    const next = tail.then(() => request(worker, job));
    tail = next.catch(() => {});
    return next;
  }
  return { worker, run: conversation(config, infer) };
}
