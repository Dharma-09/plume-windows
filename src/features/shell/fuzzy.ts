// Ranked matching for the Ctrl+P palette (Sources/Plume/Palette.swift `Fuzzy` and the ordering in `results()`).
// Pure: no React, no stores.

const isLetter = (c: string) => /\p{L}/u.test(c);

/** Scores `text` against `query`: whole match, start, word start, anywhere, then letters in order. Null: no match. */
export function fuzzyScore(text: string, query: string): number | null {
  const t = text.toLowerCase(), q = query.toLowerCase();
  if (q === "") return 0;
  if (t === q) return 1000;
  const tc = [...t];
  if (t.startsWith(q)) return 800 - Math.min(tc.length, 200);
  const at = t.indexOf(q);
  if (at >= 0) {
    const pos = [...t.slice(0, at)].length;
    const atWord = pos === 0 || !isLetter(tc[pos - 1]!);
    return (atWord ? 600 : 400) - pos;
  }
  // every letter of the query, in order, with a bonus for letters next to each other
  let score = 200, last: number | null = null, i = 0;
  for (const c of q) {
    if (/\s/.test(c)) continue;
    let found = -1;
    for (let j = i; j < tc.length; j++) if (tc[j] === c) { found = j; break; }
    if (found < 0) return null;
    if (last !== null && last + 1 === found) score += 6; else score -= 4;
    last = found;
    i = found + 1;
  }
  return Math.max(score, 1);
}

/** A few words around the first place `query` appears in `text`. */
export function fuzzySnippet(text: string, query: string): string | null {
  if (query === "") return null;
  const at = text.toLowerCase().indexOf(query.toLowerCase());
  if (at < 0) return null;
  const start = Math.max(0, at - 40);
  const end = Math.min(text.length, at + query.length + 60);
  const words = text.slice(start, end).replace(/\n/g, " ");
  return (start > 0 ? "…" : "") + words + (end < text.length ? "…" : "");
}

export const PALETTE_GROUPS = ["Recent", "Pages", "Create", "Tasks", "Go to", "Databases", "Folders", "Tags", "Actions"] as const;

export interface Rankable { id: string; group: string; title: string; score: number }

/**
 * Orders palette items for a query, as the Mac does: with nothing typed, everything but folders and tags; with a query,
 * places and actions only when they match, the best 40 matches grouped (pages and tasks first, mixed by score), then the
 * "Create" choices. Pages, tasks and create items must already carry their score.
 */
export function rankPalette<T extends Rankable>(items: T[], query: string): T[] {
  const q = query.trim();
  if (q === "") return items.filter((i) => i.group !== "Folders" && i.group !== "Tags");
  const kept: T[] = [];
  for (const item of items) {
    if (item.group === "Pages" || item.group === "Tasks" || item.group === "Create") { kept.push(item); continue; }
    const s = fuzzyScore(item.title, q);
    if (s !== null) kept.push({ ...item, score: s });
  }
  const order = new Map<string, number>(PALETTE_GROUPS.map((g, i) => [g, i]));
  const rank = (g: string) => order.get(g) ?? 9;
  const best = kept.filter((i) => i.group !== "Create").sort((a, b) => b.score - a.score).slice(0, 40);
  best.sort((a, b) => {
    const ga = a.group === "Pages" || a.group === "Tasks" ? 0 : rank(a.group);
    const gb = b.group === "Pages" || b.group === "Tasks" ? 0 : rank(b.group);
    if (ga !== gb) return ga - gb;
    if (a.group !== b.group) return rank(a.group) - rank(b.group);
    return b.score - a.score;
  });
  return [...best, ...kept.filter((i) => i.group === "Create")];
}
