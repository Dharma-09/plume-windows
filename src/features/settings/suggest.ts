// "Suggest words as you type" (Settings › Notes & pages, Prefs.suggestKey): the rest of a word shown in grey, Tab takes it.
// The Mac gets this from macOS inline predictions; Windows has none for a web page, so Plume completes from the words in
// the person's own workspace plus a short list of common ones. Pure logic here; the grey text and the Tab key are in suggest.tsx.

/** Fewest letters typed before a suggestion shows. */
export const MIN_PREFIX = 3;

const COMMON = (
  "about above across after again against already always another around because before behind between both bring build business " +
  "calendar call careful change check choose clear client close colour common company complete confirm contact content continue " +
  "create current customer deadline decide decision default deliver design details develop different document during email enough " +
  "everyone everything example excellent expect feedback finish follow following forward friday general getting going great group " +
  "happen health hello helpful holiday however important include information inside instead interest invite issue knowledge later " +
  "learn letter little looking maintain manager market meeting member message minute monday month morning move necessary needs " +
  "network never nothing notes number office online option order other outside page paper particular people perhaps person phone " +
  "place planning please point possible prepare present priority problem process product project provide question quick quite ready " +
  "reason receive recent remember reminder report request required research response result review right saturday schedule second " +
  "section send service should simple since something sometimes start status still student summary sunday support system tasks " +
  "thanks their there these thing think this thursday today together tomorrow tuesday under understand update upcoming using usually " +
  "various wednesday weekend where whether which while within without working would write yesterday"
).split(" ");

/** Letters and digits, and an apostrophe or hyphen inside a word. */
const WORD = /[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu;

/** The words of a text, lowercase, of three letters or more. */
export function wordsOf(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(WORD)) if (m[0].length >= MIN_PREFIX) out.push(m[0].toLowerCase());
  return out;
}

/** word -> how often it was used. */
export type Vocabulary = Map<string, number>;

/** A vocabulary from the person's own text, on top of the common words (which count once). */
export function buildVocabulary(texts: Iterable<string>, maxChars = 400_000): Vocabulary {
  const vocab: Vocabulary = new Map();
  for (const w of COMMON) vocab.set(w, 1);
  let seen = 0;
  for (const t of texts) {
    if (!t) continue;
    seen += t.length;
    if (seen > maxChars) break;
    for (const w of wordsOf(t)) vocab.set(w, (vocab.get(w) ?? 0) + 2);
  }
  return vocab;
}

/** The word being typed when the caret is at the end of `before` (the text up to the caret), or null. */
export function typedWord(before: string): { word: string; start: number } | null {
  const m = /[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*['’-]?$/u.exec(before);
  if (!m || /['’-]$/.test(m[0])) return null;
  // "@name", "/command", "#tag" and "[[page" are other things being typed, not words to finish.
  const lead = before.slice(Math.max(0, m.index - 2), m.index);
  if (/[@/#\\]$/.test(lead) || lead === "[[") return null;
  return { word: m[0], start: m.index };
}

/**
 * What to add after `prefix` to finish the likeliest word, or null: the word used most (then the shortest) that starts with
 * what was typed and is at least two letters longer. A word typed in capitals is left alone, and the typed case is kept.
 */
export function suggest(prefix: string, vocab: Vocabulary): string | null {
  if (prefix.length < MIN_PREFIX) return null;
  if (prefix.length > 1 && prefix === prefix.toUpperCase() && prefix !== prefix.toLowerCase()) return null;
  const lower = prefix.toLowerCase();
  let best: string | null = null;
  let bestCount = 0;
  for (const [word, count] of vocab) {
    if (word.length < lower.length + 2 || !word.startsWith(lower)) continue;
    if (count > bestCount || (count === bestCount && best !== null && word.length < best.length)) { best = word; bestCount = count; }
  }
  return best ? best.slice(lower.length) : null;
}
