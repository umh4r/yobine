import { readFileSync } from 'node:fs';

export interface Tone {
  label: string;
  /** キャラクターカードに書く口調の説明。 */
  style: string;
  greeting: string;
  speed: number;
  /** 文末の置き換え規則（例：「だよ！」→「だよ。」）。 */
  endings?: Record<string, string>;
}
/** characters.json の内容。プロフィールは1人分で、選択できるのは口調だけ。 */
export interface Presets {
  name: string;
  /** 名前の読み（カタカナ）。音声合成に渡す。 */
  reading: string;
  /** 音声認識が名前を書き分けた表記。 */
  heard?: string[];
  age: string;
  firstPerson: string;
  personality: string;
  likes: string;
  dislikes: string;
  defaultTone: string;
  tones: Record<string, Tone>;
}

/** Discord の選択肢の上限。口調は選択肢として表示する。 */
const MAX_TONES = 25;
const TONE_ID = /^[a-z0-9_-]{1,32}$/;
const KATAKANA = /^[ァ-ヶー]{1,32}$/u;
const SENTENCE_END = /^.+[。！？!?]$/u;
const MAX_ENDINGS = 32;
const MAX_ENDING_LENGTH = 24;
const MIN_SPEED = 0.8;
const MAX_SPEED = 1.2;
/** 文字列の項目と、文字数の上限。 */
const PROFILE_LIMITS = { name: 32, age: 16, firstPerson: 16, personality: 60, likes: 60, dislikes: 60, defaultTone: 32 };
const TONE_LIMITS = { label: 32, style: 100, greeting: 100 };

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function checkText(item: unknown, prefix: string, limits: Record<string, number>) {
  const fields = (item ?? {}) as Record<string, unknown>;
  for (const [key, max] of Object.entries(limits)) {
    const value = fields[key];
    if (typeof value !== 'string' || !value.trim() || value.length > max) {
      throw new Error('characters.json の ' + prefix + key + ' は1〜' + max + '文字で指定してください。');
    }
  }
}

function isHeardWord(word: unknown) {
  return typeof word === 'string' && word.trim().length >= 2 && word.length <= 16;
}

function checkProfile(presets: Presets) {
  checkText(presets, '', PROFILE_LIMITS);
  const { reading, heard } = presets;
  if (typeof reading !== 'string' || !KATAKANA.test(reading)) {
    throw new Error('characters.json の reading は名前の読みをカタカナ1〜32文字で指定してください。');
  }
  if (heard !== undefined && !(Array.isArray(heard) && heard.length <= 16 && heard.every(isHeardWord))) {
    throw new Error('characters.json の heard は2〜16文字の語を16件まで指定してください。');
  }
}

function validEndings(rules: unknown) {
  if (!isRecord(rules) || Object.keys(rules).length > MAX_ENDINGS) return false;
  return Object.entries(rules).every(([from, to]) =>
    from.length <= MAX_ENDING_LENGTH && SENTENCE_END.test(from) &&
    typeof to === 'string' && !!to.trim() && to.length <= MAX_ENDING_LENGTH);
}

function checkTone(id: string, tone: Tone) {
  if (!TONE_ID.test(id)) throw new Error('characters.json の口調の ID が不正です。');
  checkText(tone, id + '.', TONE_LIMITS);
  if (tone.endings !== undefined && !validEndings(tone.endings)) {
    throw new Error('characters.json の ' + id + '.endings の形式が不正です。');
  }
  if (!Number.isFinite(tone.speed) || tone.speed < MIN_SPEED || tone.speed > MAX_SPEED) {
    throw new Error('characters.json の ' + id + '.speed は' + MIN_SPEED + '〜' + MAX_SPEED + 'で指定してください。');
  }
}

function checkTones({ tones, defaultTone }: Presets) {
  const count = isRecord(tones) ? Object.keys(tones).length : 0;
  if (count < 1 || count > MAX_TONES) {
    throw new Error('characters.json の tones は1〜' + MAX_TONES + '件のオブジェクトで指定してください。');
  }
  for (const [id, tone] of Object.entries(tones)) checkTone(id, tone);
  if (!Object.hasOwn(tones, defaultTone)) throw new Error('characters.json の defaultTone が tones に未登録です。');
}

/** characters.json の内容を検証する。各項目は検証を通るまで、型どおりとは限らない。 */
export function validatePresets(data: unknown): Presets {
  const presets = (data ?? {}) as Presets;
  checkProfile(presets);
  checkTones(presets);
  const { name, reading, heard, age, firstPerson, personality, likes, dislikes, defaultTone, tones } = presets;
  return { name, reading, heard, age, firstPerson, personality, likes, dislikes, defaultTone, tones };
}

function readPresets(): unknown {
  try {
    return JSON.parse(readFileSync(new URL('../characters.json', import.meta.url), 'utf8'));
  } catch {
    throw new Error('characters.json の配置と JSON の構文を確認してください。');
  }
}

export const presets = validatePresets(readPresets());
