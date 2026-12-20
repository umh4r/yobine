import type { Presets, Tone } from './presets.ts';
import type { Env, Voice } from './types.ts';
import { presets } from './presets.ts';

type Selection = Partial<Record<'voice' | 'tone', string>>;
export type Profile = ReturnType<typeof persona>;

export const voices: readonly Voice[] = ['mio', 'yamato'];
export const isVoice = (value: string): value is Voice => voices.some(voice => voice === value);

// chibi-llm は見慣れない名前を正しく名乗れない（ヨビネの正答は36回中9回）。モデルには正確に復唱できる名前を渡し、
// 入出力で置き換える。学習データの人物名（ミオなど）は年齢まで引きずるため、未学習で全問正答した名前を使う。
export const LOCAL_NAME = 'ハル';

// chibi-llm が学習したキャラクターカードと同じ項目、順序、区切りで書く。書式が違うと口調の指定が効かない。
function writeCard(name: string, profile: Presets, style: string) {
  return '名前は' + name + '、年齢は' + profile.age + '、一人称は' + profile.firstPerson + '、口調は' + style +
    '、性格は' + profile.personality + '、好きなものは' + profile.likes + '、苦手なものは' + profile.dislikes + '。';
}

/** 口調と声の選択を確定する。省略した項目は env、characters.json の既定口調の順に補う。 */
export function persona(options: Selection = {}, env: Env = {}, data = presets) {
  const voice = options.voice || env.VOICE || 'mio';
  if (!isVoice(voice)) throw new Error('VOICE は mio または yamato です。');
  const tone = options.tone || env.TONE || data.defaultTone;
  if (!Object.hasOwn(data.tones, tone)) throw new Error('未登録の TONE です。');
  const { label, style, speed, greeting, endings } = data.tones[tone];
  const summary = data.name + '・口調 ' + label + '（' + tone + '）・声 ' + voice;
  // localCard は chibi-llm 用。Ollama と API のモデルには .env の CHAT_SYSTEM_PROMPT を送る。
  return {
    tone, voice, speed, greeting, endings,
    localCard: writeCard(LOCAL_NAME, data, style),
    summary
  };
}

// ユーザー設定は正規表現として実行せず、文字列として照合する。長い語から先に照合する。
function anyOf(words: string[]) {
  const escaped = [...new Set(words)].toSorted((a, b) => b.length - a.length)
    .map(word => word.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return new RegExp(escaped.join('|'), 'giu');
}

/** 名前の表記を、認識文・会話モデル・読み上げの間で変換する。 */
export function naming(data: Pick<Presets, 'name' | 'reading' | 'heard'> = presets) {
  const { name, reading } = data;
  const hiragana = reading.replace(/[ァ-ヶ]/gu, c => String.fromCharCode(c.charCodeAt(0) - 0x60));
  const written = anyOf([name]);
  const variants = anyOf([name, reading, hiragana, ...(data.heard ?? [])]);
  const local = new RegExp('(?<![ァ-ヶー])' + LOCAL_NAME + '(?![ァ-ヶー])', 'gu');
  return {
    /** 音声認識が書き分けた呼び名を名前の表記に統一する。 */
    heard: (text: string) => text.replace(variants, name),
    /** 音声合成が読めるように名前を読みに置き換える。 */
    spoken: (text: string) => text.replace(written, reading),
    toLocal: (text: string) => text.replace(written, LOCAL_NAME),
    fromLocal: (text: string) => text.replace(local, name)
  };
}

// 文末で最長一致した規則を一度だけ適用する。ユーザー設定を正規表現として実行しない。
export function applyEndings(text: string, endings?: Tone['endings']) {
  if (!endings) return text;
  const keys = Object.keys(endings).toSorted((a, b) => b.length - a.length);
  return text.split(/(?<=[。！？!?])/u).map(sentence => {
    const key = keys.find(k => sentence.endsWith(k));
    return key ? sentence.slice(0, -key.length) + endings[key] : sentence;
  }).join('');
}
