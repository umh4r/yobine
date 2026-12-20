import { fetchModel, urlOf } from 'chibi-runtime';
import { mkdir, writeFile, rename } from 'node:fs/promises';

export const base = new URL('../models/', import.meta.url);
/** 音声合成に必要な辞書とモデル。 */
export const TTS_MODELS = ['chibi-yomi:words', 'chibi-yomi', 'chibi-tts'];
/** 音声認識と音声合成に必要なモデル。会話モデルは Worker が読み込む直前に用意する。 */
export const SPEECH_MODELS = [...TTS_MODELS, 'chibi-asr'];

async function download(name: string) {
  console.log('モデルを取得中', name);
  const path = urlOf(name, { base });
  if (!path) throw new Error('モデルの保存先が未定義です。');
  const dest = new URL(path);
  await mkdir(new URL('.', dest), { recursive: true });
  // 取得が途中で止まっても壊れたファイルを残さないよう、別名で保存してから置き換える。
  const tmp = new URL(dest.href + '.' + crypto.randomUUID() + '.part');
  await writeFile(tmp, await fetchModel(name));
  await rename(tmp, dest);
}

/** モデルを models/ に用意する。サイズとハッシュが一致するファイルがあれば再利用し、なければ取得する。 */
export async function prepare(names: string[]) {
  for (const name of names) {
    try {
      await fetchModel(name, { base });
    } catch {
      await download(name);
    }
  }
}
