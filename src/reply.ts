// 小型の会話モデル向けの前処理と後処理。認識文を学習時の文体に寄せ、生成文を整え、複数候補から返答を選ぶ。
const SENTENCE_END = /[。！？!?]$/u;
const EVASIVE = /わから|分から|見てな|見ていな|知らな|確かめられ|確認してな|確認できな/u;
const ASKS_NAME = /お名前|(あなた|きみ|君)の名前|名前を教えて|名前は(何|なに|なん|[？?])|(何|なん)て名前|(何|なん)て呼(べ|ん)/u;
const INTRODUCES = /名前|誰|だれ|自己紹介|はじめまして|初めまして|こんにち|こんばん|おはよ|よろしく/u;

/** 認識文の文末に句点を補う。学習時の発話は句読点で終わるため、欠けていると返答が乱れやすい。 */
export function utterance(heard: string) {
  const text = heard.trim();
  return !text || /[。！？!?…]$/u.test(text) ? text : text + '。';
}

/** 生成文から区切り記号以降、上限で途切れた文、連続する同じ文を除く。 */
export function tidy(raw: string) {
  const text = raw.split(/\n|###|<\/s>/)[0].trim();
  if (!text) return '';
  const complete = SENTENCE_END.test(text) ? text : text.match(/^.*[。！？!?]/u)?.[0] ?? text + '。';
  const sentences = complete.split(/(?<=[。！？!?])/u).map(s => s.trim()).filter(Boolean);
  return sentences.filter((s, i) => s !== sentences[i - 1]).join('');
}

const plain = (text: string) => text.replace(/[\s、。！？!?「」…・ー〜]/gu, '');
// 漢字1文字とカタカナ語は話題を表すことが多い。形態素解析なしで話題の重なりを測る。
const topics = (text: string) => new Set(text.match(/\p{Script=Han}|[\p{Script=Katakana}ー]{2,}/gu) ?? []);

function bigrams(text: string) {
  const chars = Array.from(plain(text));
  return chars.slice(1).map((c, i) => chars[i] + c);
}

function similarity(a: string, b: string) {
  const x = new Set(bigrams(a));
  const y = new Set(bigrams(b));
  if (!x.size || !y.size) return 0;
  let shared = 0;
  for (const gram of x) if (y.has(gram)) shared++;
  return shared / (x.size + y.size - shared);
}

interface Context {
  /** 直前の相手の発話。 */
  user: string;
  /** これまでの自分の返答。 */
  previous?: string[];
  /** キャラクターの名前。聞かれていない自己紹介を避け、名前を聞かれたら名乗る返答を選ぶ。 */
  name?: string;
}

/** この評価値以上の候補が出たら、追加の候補を生成しない。 */
export const GOOD = 0.5;

/** 返答候補の評価。高いほど会話として自然。話題がつながり、減点のない返答は GOOD 以上になる。 */
export function score(reply: string, { user, previous = [], name }: Context) {
  const length = Array.from(reply).length;
  if (!length) return -10;
  let total = GOOD;
  const asked = topics(user);
  if (asked.size) {
    let shared = 0;
    for (const topic of asked) if (reply.includes(topic)) shared++;
    total = shared ? GOOD + shared / asked.size / 2 : 0;
  }
  if (EVASIVE.test(reply)) total -= 1.5;
  const grams = bigrams(reply);
  // 「猫は猫で、猫は猫で」のような堂々巡り。自然な文でも少しは重なるため、一割までは許容する。
  if (grams.length) total -= 6 * Math.max(0, 1 - new Set(grams).size / grams.length - 0.1);
  // 前の返答の焼き直し。相づちや語尾の重なりは二割まで許容する。
  total -= 3 * Math.max(0, ...previous.map(old => similarity(reply, old) - 0.2));
  if (similarity(reply, user) > 0.6) total -= 1;
  if (name && reply.includes(name) && !user.includes(name) && !INTRODUCES.test(user)) total -= 1.5;
  if (name && ASKS_NAME.test(user) && !reply.includes(name)) total -= 1;
  if (length < 5 || length > 60) total -= 0.5;
  return total;
}

/** 最も評価の高い候補。同点なら先に生成した候補。 */
export function best(candidates: string[], context: Context) {
  let top = '';
  let high = -Infinity;
  for (const candidate of candidates) {
    const value = score(candidate, context);
    if (value > high) [top, high] = [candidate, value];
  }
  return top;
}
