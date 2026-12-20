import type { InferenceJob, WorkerOptions, WorkerReply } from './types.ts';
import { parentPort, workerData } from 'node:worker_threads';
import { loadInference } from './inference.ts';

if (!parentPort) throw new Error('Worker requires a parent port');
const port = parentPort;
const options: WorkerOptions = workerData;
const infer = await loadInference(options);

async function handle(job: InferenceJob) {
  try {
    const result = await infer(job);
    // 合成音声は複製せず呼び出し元に移譲する。
    const transfer = result instanceof Float32Array && result.buffer instanceof ArrayBuffer ? [result.buffer] : [];
    port.postMessage({ result } satisfies WorkerReply, transfer);
  } catch {
    // エラーに発話内容が含まれる可能性があるため、詳細を転送しない。
    port.postMessage({ failed: true } satisfies WorkerReply);
  }
}

port.on('message', (job: InferenceJob) => void handle(job));
port.postMessage({ ready: true });
