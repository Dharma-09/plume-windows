// Small text helpers that stand in for Foundation's String/NSString/NSRange behaviour.
// JS strings are UTF-16 like NSString, so NSRange offsets carry over unchanged.

/** Foundation's NSRange: UTF-16 offsets. */
export interface NSRange { location: number; length: number }

export const nsRange = (location: number, length: number): NSRange => ({ location, length });
export const nsMax = (r: NSRange): number => r.location + r.length;
export function nsIntersection(a: NSRange, b: NSRange): NSRange {
  const start = Math.max(a.location, b.location), end = Math.min(nsMax(a), nsMax(b));
  return end > start ? { location: start, length: end - start } : { location: 0, length: 0 };
}
export function nsUnion(a: NSRange, b: NSRange): NSRange {
  const start = Math.min(a.location, b.location), end = Math.max(nsMax(a), nsMax(b));
  return { location: start, length: end - start };
}
export const nsLocationIn = (loc: number, r: NSRange): boolean => loc >= r.location && loc < nsMax(r);
export const nsSubstring = (s: string, r: NSRange): string => s.slice(r.location, nsMax(r));
export const nsReplace = (s: string, r: NSRange, rep: string): string => s.slice(0, r.location) + rep + s.slice(nsMax(r));
export const nsEqual = (a: NSRange, b: NSRange): boolean => a.location === b.location && a.length === b.length;

// ---- trimming

const SPACES = "[ \\t\\u00a0\\u1680\\u2000-\\u200a\\u202f\\u205f\\u3000]";
const TRIM_SPACES = new RegExp(`^${SPACES}+|${SPACES}+$`, "g");
/** Swift `trimmingCharacters(in: .whitespaces)`: spaces and tabs, not line breaks. */
export const trimSpaces = (s: string): string => s.replace(TRIM_SPACES, "");
/** Swift `trimmingCharacters(in: .whitespacesAndNewlines)`. */
export const trimAll = (s: string): string => s.trim();
/** Swift `trimmingCharacters(in: CharacterSet(charactersIn: chars))`. */
export function trimChars(s: string, chars: string): string {
  const set = new Set(Array.from(chars));
  const a = Array.from(s);
  let i = 0, j = a.length;
  while (i < j && set.has(a[i])) i++;
  while (j > i && set.has(a[j - 1])) j--;
  return a.slice(i, j).join("");
}

// ---- comparing

/** Lowercase and strip accents: what "case- and diacritic-insensitive" means here. */
export function fold(s: string): string {
  return s.normalize("NFD").replace(/\p{M}+/gu, "").toLowerCase();
}

/** Foundation's `localizedCaseInsensitiveContains`: case- and diacritic-insensitive; an empty needle is never found. */
export function localizedContains(haystack: string, needle: string): boolean {
  if (!needle) return false;
  return fold(haystack).includes(fold(needle));
}

/** Case-insensitive equality (Swift `compare(_, options: .caseInsensitive) == .orderedSame`). */
export const equalsIgnoringCase = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

let collator: Intl.Collator | undefined;
let tieBreaker: Intl.Collator | undefined;
/** Foundation's `localizedStandardCompare`: numbers sort by value ("2" before "10"), ignoring case and accents. -1, 0 or 1. */
export function localizedStandardCompare(a: string, b: string): number {
  collator ??= new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
  tieBreaker ??= new Intl.Collator(undefined, { numeric: true, sensitivity: "variant" });
  const r = collator.compare(a, b) || tieBreaker.compare(a, b);
  return r < 0 ? -1 : r > 0 ? 1 : 0;
}

/** Swift `Double(string)`: nil (null) unless the whole text is a number. */
export function parseDouble(s: string): number | null {
  if (/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(s)) return Number(s);
  if (/^[+-]?(inf|infinity)$/i.test(s)) return s.startsWith("-") ? -Infinity : Infinity;
  if (/^[+-]?nan$/i.test(s)) return NaN;
  return null;
}
/** Swift `Int(string)`. */
export function parseInt10(s: string | null | undefined): number | null {
  return s != null && /^[+-]?\d+$/.test(s) ? Number(s) : null;
}
/** How Swift prints a Double: "3.0" for whole numbers. */
export const swiftDouble = (n: number): string => (Number.isInteger(n) && Math.abs(n) < 1e15 ? n.toFixed(1) : String(n));

// ---- words

/** First character uppercased, the rest untouched. */
export function capitalizeFirst(s: string): string {
  const chars = Array.from(s);
  return chars.length ? chars[0].toUpperCase() + chars.slice(1).join("") : s;
}
/** The words of a text, split on whitespace and line breaks. */
export const splitWords = (s: string): string[] => s.split(/\s+/).filter(Boolean);
export const escapeRegExp = (s: string): string => s.replace(/[.*+?^${}()|[\]\\\/-]/g, "\\$&");

// ---- regex helpers (NSRegularExpression stand-ins)

/** ICU's `\w` is Unicode aware; JS's is ASCII. Use inside a character class of a `u` regex. */
export const WORD_CLASS = "\\p{L}\\p{M}\\p{Nd}\\p{Pc}";

export interface Match {
  /** Start offset (UTF-16). */
  index: number;
  length: number;
  end: number;
  /** [0] is the whole match; unmatched groups are undefined. */
  groups: (string | undefined)[];
}

const cache = new Map<string, RegExp>();
/** A compiled (and cached) regex. Flags never include g/y here; helpers add them. */
export function rx(pattern: string, flags = "i"): RegExp {
  const key = flags + "/" + pattern;
  let r = cache.get(key);
  if (!r) { r = new RegExp(pattern, flags); cache.set(key, r); }
  return r;
}
const toMatch = (m: RegExpExecArray): Match => ({ index: m.index, length: m[0].length, end: m.index + m[0].length, groups: Array.from(m) });

/** The first match of a pattern (case-insensitive unless flags say otherwise). */
export function firstMatch(pattern: string, text: string, flags = "i"): Match | null {
  const m = rx(pattern, flags).exec(text);
  return m ? toMatch(m) : null;
}
/** Every match of a pattern. */
export function allMatches(pattern: string, text: string, flags = "i"): Match[] {
  const re = new RegExp(pattern, flags.includes("g") ? flags : flags + "g");
  const out: Match[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    out.push(toMatch(m));
    if (m[0].length === 0) re.lastIndex++;
  }
  return out;
}
export const matchRange = (m: Match): NSRange => ({ location: m.index, length: m.length });
/** Whether the pattern matches anywhere (Swift `range(of:options:.regularExpression) != nil`). */
export const regexTest = (pattern: string, text: string, flags = "i"): boolean => rx(pattern, flags).test(text);

/** A deep copy that also works on immer drafts (JSON.stringify/structuredClone choke or lose data on proxies). */
export function deepClone<T>(v: T): T {
  if (Array.isArray(v)) return v.map(deepClone) as unknown as T;
  if (v && typeof v === "object") {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(v as object)) out[k] = deepClone((v as Record<string, unknown>)[k]);
    return out as T;
  }
  return v;
}

/** Structural equality, like Swift's synthesized `==`: key order does not matter and null equals a missing key. */
export function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a == null || b == null) return a == null && b == null;
  if (typeof a !== "object" || typeof b !== "object") return Number.isNaN(a) && Number.isNaN(b);
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((x, i) => deepEqual(x, b[i]));
  }
  const ra = a as Record<string, unknown>, rb = b as Record<string, unknown>;
  const keys = new Set([...Object.keys(ra), ...Object.keys(rb)]);
  for (const k of keys) if (!deepEqual(ra[k], rb[k])) return false;
  return true;
}
