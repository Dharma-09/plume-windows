// Writing tools: code highlighting, "@remind" reminders in a page, find and replace in a page, and database
// filters, sorts and groups (Sources/PlumeCore/Writing.swift).

import { addDays, addHours, addMinutes, isSameDay, makeDate, setTime, tryParseDate } from "./dates";
import { formatTime, formatWeekdayDayMonthShort } from "./format";
import { inlineSpans } from "./inline";
import { parseNaturalDate } from "./naturalDate";
import { isWriting } from "./noteEditing";
import {
  equalsIgnoringCase, fold, localizedContains, localizedStandardCompare, nsIntersection, nsMax, nsReplace, nsSubstring, nsUnion, parseDouble,
  swiftDouble, trimSpaces, WORD_CLASS, type NSRange,
} from "./text";
import { TASK_STATUSES, statusTitle } from "./workspace";
import type { Block, Database, DbRecord, Field, Note, QueryOp, RecordQuery, RecordQueryFilter, TaskStatus, UUID, Workspace } from "./types";
import { newId } from "./ids";
import { recordValue } from "./database";

// ---- code highlighting

export type CodeToken = "keyword" | "string" | "comment" | "number";

/** Colours for a code block: keywords, strings, comments and numbers, close enough for most languages. */
export const CODE_LANGUAGES = ["Plain", "Swift", "JavaScript", "TypeScript", "Python", "Go", "Rust", "Ruby",
  "Java", "Kotlin", "C", "C++", "C#", "PHP", "Shell", "SQL", "HTML", "CSS", "JSON", "YAML", "Markdown"];

const COMMON = new Set([
  "if", "else", "for", "while", "do", "return", "break", "continue", "switch", "case", "default", "in", "true", "false",
  "null", "nil", "none", "None", "True", "False", "import", "from", "class", "struct", "enum", "try", "catch", "throw",
  "new", "this", "self", "Self", "super", "public", "private", "static", "const", "let", "var", "func", "function", "def",
  "async", "await", "yield", "interface", "type", "extends", "implements", "package", "fn", "pub", "mut", "impl", "use",
  "match", "where", "guard", "protocol", "extension", "export", "lambda", "pass", "with", "as", "is", "not", "and", "or",
  "elif", "end", "then", "fi", "echo", "select", "insert", "update", "delete", "into", "values", "create", "table",
  "SELECT", "FROM", "WHERE", "INSERT", "UPDATE", "DELETE", "INTO", "VALUES", "CREATE", "TABLE", "JOIN", "ON", "AND", "OR",
  "void", "int", "float", "double", "bool", "string", "char", "long", "go", "defer", "chan", "map", "range", "throws",
  "typeof", "instanceof", "undefined", "finally", "raise", "except", "unless", "module", "require", "local", "init",
]);

const SLASH = String.raw`//[^\n]*|/\*[\s\S]*?\*/`;
const HASH = String.raw`(?<![${WORD_CLASS}$&])#(?![!\[{])[^\n]*`;
const DASH = String.raw`--[^\n]*`;
const HTML = String.raw`<!--[\s\S]*?-->`;
const STRING = String.raw`"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|\x60(?:\\.|[^\x60\\])*\x60`;
const scan = (comment: string): RegExp => new RegExp(`(${comment})|(${STRING})`, "gu");
const HASH_SCAN = scan(HASH), SQL_SCAN = scan(DASH + "|" + SLASH), HTML_SCAN = scan(HTML), STRING_SCAN = scan("(?!)");
const ANY_SCAN = scan(SLASH + "|" + HASH), SLASH_SCAN = scan(SLASH);
const NUMBER = /\b(?:0x[0-9a-fA-F]+|\d+(?:\.\d+)?)\b/g;
const WORD = /\b[A-Za-z_][A-Za-z0-9_]*\b/g;

/** Ranges of `code` to colour. Strings and comments come first, and nothing inside them is coloured again. */
export function codeTokens(code: string, language = ""): { range: NSRange; token: CodeToken }[] {
  const lang = language.toLowerCase();
  if (code === "" || lang === "plain") return [];
  const out: { range: NSRange; token: CodeToken }[] = [];
  const free = (r: NSRange): boolean => !out.some((o) => nsIntersection(o.range, r).length > 0);
  let both: RegExp;
  switch (lang) {
    case "python": case "ruby": case "shell": case "yaml": both = HASH_SCAN; break;
    case "sql": both = SQL_SCAN; break;
    case "html": case "markdown": both = HTML_SCAN; break;
    case "json": both = STRING_SCAN; break;
    case "": both = ANY_SCAN; break;
    default: both = SLASH_SCAN;
  }
  // one pass, left to right: whichever of a comment or a string starts first wins,
  // so "//" inside a string stays a string and a quote inside a comment stays a comment
  for (const m of code.matchAll(both)) {
    if (m[0].length === 0) continue;
    out.push({ range: { location: m.index as number, length: m[0].length }, token: m[1] !== undefined && m[1].length > 0 ? "comment" : "string" });
  }
  for (const m of code.matchAll(NUMBER)) {
    const r = { location: m.index as number, length: m[0].length };
    if (free(r)) out.push({ range: r, token: "number" });
  }
  if (lang !== "json" && lang !== "markdown") {
    for (const m of code.matchAll(WORD)) {
      const r = { location: m.index as number, length: m[0].length };
      if (free(r) && COMMON.has(m[0])) out.push({ range: r, token: "keyword" });
    }
  }
  return out.sort((a, b) => a.range.location - b.range.location);
}

/** A code block's language, kept in `ref`; empty when none was chosen. */
export function codeLanguage(block: Block): string {
  return block.kind === "code" && block.ref && CODE_LANGUAGES.includes(block.ref) ? block.ref : "";
}

// ---- reminders in a page

/** "@remind" in a page: a mention like [⏰ Tomorrow 9:00](plume://remind/2026-12-18T09:00) that rings at that time. */
export interface PageReminder {
  note: UUID;
  block: UUID;
  date: Date;
  /** The line it sits in, without the mention or any markdown. */
  text: string;
}

export const PAGE_REMINDER_SCHEME = "plume://remind/";

const pad = (n: number, w = 2): string => String(n).padStart(w, "0");

/** "plume://remind/2026-12-18T09:00" (local time). */
export function pageReminderUrl(date: Date): string {
  return `${PAGE_REMINDER_SCHEME}${pad(date.getFullYear(), 4)}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** The date in a reminder address, or null when it is not one. */
export function pageReminderDate(url: string): Date | null {
  if (!url.startsWith(PAGE_REMINDER_SCHEME)) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(url.slice(PAGE_REMINDER_SCHEME.length));
  if (!m) return null;
  const [y, mo, d, h, mi] = m.slice(1).map(Number);
  if (mo < 1 || mo > 12 || d < 1 || h > 23 || mi > 59) return null;
  const date = makeDate(y, mo, d, h, mi);
  return date.getFullYear() === y && date.getMonth() === mo - 1 && date.getDate() === d ? date : null;
}

/**
 * A time typed after "@remind": "tomorrow 9am", "in 2 hours", "friday 3pm", "dec 20 10:30".
 * A day with no time means 9 in the morning. Null when nothing in it reads as a time to come.
 */
export function parsePageReminder(text: string, now: Date = new Date()): Date | null {
  let words = trimSpaces(text.toLowerCase());
  for (const lead of ["remind me", "remind", "at", "on"]) {
    if (words.startsWith(lead + " ") || words === lead) words = trimSpaces(words.slice(lead.length));
  }
  if (words === "") return null;
  // "in 20 minutes", "in 2 hours", "in 3 days"
  const parts = words.split(" ").filter(Boolean);
  if (parts.length === 3 && parts[0] === "in" && /^\d+$/.test(parts[1]) && Number(parts[1]) > 0) {
    const n = Number(parts[1]);
    const u = parts[2];
    if (u.startsWith("min")) return addMinutes(now, n);
    if (u.startsWith("h")) return addHours(now, n);
    if (u.startsWith("d")) return addDays(now, n);
    if (u.startsWith("w")) return addDays(now, 7 * n);
  }
  if (words === "tonight") {
    const tonight = setTime(now, 19, 0, 0);
    return tonight.getTime() > now.getTime() ? tonight : null;
  }
  const found = parseNaturalDate(words, now);
  if (!found) return null;
  let date = found.date;
  // a bare day ("tomorrow", "friday") comes back at midnight: ring at 9 instead
  const timed = /\d\s*(am|pm)|\d:\d|noon|morning|evening|afternoon|night/i.test(words);
  if (!timed) date = setTime(date, 9, 0, 0);
  return date.getTime() > now.getTime() ? date : null;
}

/** A short label for the mention: "Today 3:00 PM", "Tomorrow 9:00 AM", "Fri, Dec 18 9:00 AM". */
export function pageReminderLabel(date: Date, now: Date = new Date()): string {
  const time = formatTime(date);
  if (isSameDay(date, now)) return `Today ${time}`;
  if (isSameDay(date, addDays(now, 1))) return `Tomorrow ${time}`;
  return formatWeekdayDayMonthShort(date) + " " + time;
}

/** The line without its markdown: links keep their words, reminders and markers go. */
export function plainLine(text: string): string {
  let out = text;
  const spans = inlineSpans(text).sort((a, b) => b.content.location - a.content.location);
  for (const span of spans) {
    if (span.style.kind === "link" && span.style.url.startsWith(PAGE_REMINDER_SCHEME)) {
      const whole = span.markers.reduce(nsUnion, span.content);
      out = nsReplace(out, whole, "");
      continue;
    }
    for (const marker of span.markers.slice().sort((a, b) => b.location - a.location)) {
      if (nsMax(marker) <= out.length) out = nsReplace(out, marker, "");
    }
  }
  return trimSpaces(out.split("  ").join(" "));
}

/** Every page reminder still to ring after `after`, soonest first. */
export function pageReminders(ws: Workspace, after: Date = new Date()): PageReminder[] {
  const out: PageReminder[] = [];
  for (const note of ws.notes) {
    for (const block of note.blocks) {
      if (!block.text.includes(PAGE_REMINDER_SCHEME)) continue;
      const words = plainLine(block.text);
      for (const span of inlineSpans(block.text)) {
        if (span.style.kind !== "link") continue;
        const date = pageReminderDate(span.style.url);
        if (date && date.getTime() > after.getTime()) out.push({ note: note.id, block: block.id, date, text: words });
      }
    }
  }
  return out.sort((a, b) => a.date.getTime() - b.date.getTime());
}

// ---- find and replace in a page

export interface FindMatch { block: UUID; range: NSRange }

/** The text folded for searching, with where each folded character came from (and where its original ends). */
function foldWithMap(text: string): { folded: string; starts: number[]; ends: number[] } {
  let folded = "";
  const starts: number[] = [], ends: number[] = [];
  let i = 0;
  for (const ch of text) {
    const f = fold(ch);
    const next = i + ch.length;
    if (f === "") {
      // a combining mark: it belongs to the character before it
      for (let k = ends.length - 1; k >= 0 && ends[k] === i; k--) ends[k] = next;
    } else {
      for (let k = 0; k < f.length; k++) { starts.push(i); ends.push(next); }
      folded += f;
    }
    i = next;
  }
  return { folded, starts, ends };
}

/** Ranges of `term` in `text`, non-overlapping, left to right. */
function occurrences(text: string, term: string, caseSensitive: boolean): NSRange[] {
  const found: NSRange[] = [];
  if (term === "") return found;
  if (caseSensitive) {
    for (let from = text.indexOf(term); from >= 0; from = text.indexOf(term, from + term.length)) found.push({ location: from, length: term.length });
    return found;
  }
  const { folded, starts, ends } = foldWithMap(text);
  const needle = fold(term);
  if (needle === "") return found;
  for (let at = folded.indexOf(needle); at >= 0; at = folded.indexOf(needle, at + needle.length)) {
    const location = starts[at], end = ends[at + needle.length - 1];
    found.push({ location, length: end - location });
  }
  return found;
}

/** Every place `term` occurs in the page's text, block by block, ignoring case and accents (unless `caseSensitive`). */
export function findInNote(note: Note, term: string, caseSensitive = false): FindMatch[] {
  if (term === "") return [];
  const out: FindMatch[] = [];
  for (const block of note.blocks) {
    if (!(isWriting(block.kind) || block.kind === "table")) continue;
    for (const range of occurrences(block.text, term, caseSensitive)) out.push({ block: block.id, range });
  }
  return out;
}

/** Replaces one match, if the text there still reads as the term. True when it did. */
export function replaceMatch(note: Note, match: FindMatch, term: string, replacement: string, caseSensitive = false): boolean {
  const block = note.blocks.find((b) => b.id === match.block);
  if (!block) return false;
  if (nsMax(match.range) > block.text.length) return false;
  const there = nsSubstring(block.text, match.range);
  const same = caseSensitive ? there === term : fold(there) === fold(term) && there.length > 0;
  if (!same) return false;
  block.text = nsReplace(block.text, match.range, replacement);
  return true;
}

/** Replaces every match and says how many. */
export function replaceAllInNote(note: Note, term: string, replacement: string, caseSensitive = false): number {
  const matches = findInNote(note, term, caseSensitive);
  // from the back, so earlier ranges in the same block stay true
  for (const m of matches.slice().reverse()) replaceMatch(note, m, term, replacement, caseSensitive);
  return matches.length;
}

// ---- database filters, sorts and groups

export const QUERY_OPS: QueryOp[] = ["contains", "notContains", "equals", "notEquals", "isEmpty", "notEmpty", "greater", "less"];

/** "contains", "does not contain", "is", "is not", "is empty", "is not empty", "is after / above", "is before / below". */
export function queryOpTitle(op: QueryOp): string {
  switch (op) {
    case "contains": return "contains"; case "notContains": return "does not contain"; case "equals": return "is"; case "notEquals": return "is not";
    case "isEmpty": return "is empty"; case "notEmpty": return "is not empty"; case "greater": return "is after / above"; case "less": return "is before / below";
  }
}
/** False for "is empty" and "is not empty". */
export const queryOpNeedsValue = (op: QueryOp): boolean => op !== "isEmpty" && op !== "notEmpty";

/** A new filter. `property` is "title", "status", "start", "end", or a field's id. */
export function makeQueryFilter(property: string, op: QueryOp = "contains", value = ""): RecordQueryFilter {
  return { id: newId(), property, op, value };
}

/** An empty query: no filters, no search, no sort, every filter must hold. */
export function makeRecordQuery(): RecordQuery {
  return { filters: [], matchAll: true, search: "", descending: false };
}

/** True when the query changes nothing (no filters, search or sort). */
export const queryIsEmpty = (q: RecordQuery): boolean => q.filters.length === 0 && q.search === "" && !q.sort;

/** A property's value as text: status by its raw value, dates as seconds since 1970. */
export function propertyValue(db: Database, property: string, row: DbRecord): string {
  switch (property) {
    case "title": return row.title;
    case "status": return row.status;
    case "start": { const d = tryParseDate(row.start); return d ? swiftDouble(d.getTime() / 1000) : ""; }
    case "end": { const d = tryParseDate(row.end); return d ? swiftDouble(d.getTime() / 1000) : ""; }
    default: return row.values[property] ?? "";
  }
}

/** Whether the property compares as a number: dates, and number or date fields. */
export function isNumericProperty(db: Database, property: string): boolean {
  if (property === "start" || property === "end") return true;
  const f = db.fields.find((x) => x.id === property);
  return f ? f.kind === "number" || f.kind === "date" : false;
}

/** Whether a record passes one filter. */
export function recordMatches(db: Database, row: DbRecord, filter: RecordQueryFilter): boolean {
  const have = propertyValue(db, filter.property, row), want = filter.value;
  switch (filter.op) {
    case "isEmpty": return have === "" || (have === "0" && db.fields.some((f) => f.id === filter.property && f.kind === "checkbox"));
    case "notEmpty": return !recordMatches(db, row, { id: filter.id, property: filter.property, op: "isEmpty", value: "" });
    case "contains": return want === "" || localizedContains(have, want);
    case "notContains": return want === "" || !localizedContains(have, want);
    case "equals": {
      const a = parseDouble(have), b = parseDouble(want);
      return equalsIgnoringCase(have, want) || (a !== null && a === b);
    }
    case "notEquals": return !recordMatches(db, row, { id: filter.id, property: filter.property, op: "equals", value: want });
    case "greater": case "less": {
      const a = parseDouble(have), b = parseDouble(want);
      if (a === null || b === null) {
        if (have === "") return false;
        const c = localizedStandardCompare(have, want);
        return filter.op === "greater" ? c > 0 : c < 0;
      }
      return filter.op === "greater" ? a > b : a < b;
    }
  }
}

/** The records the query lets through, in its order. A null query shows every record as entered. */
export function databaseRows(db: Database, query?: RecordQuery | null): DbRecord[] {
  if (!query) return db.records;
  const term = trimSpaces(query.search);
  const out = db.records.filter((row) => {
    if (term !== "" && ![row.title, ...Object.values(row.values)].some((s) => localizedContains(s, term))) return false;
    if (query.filters.length === 0) return true;
    return query.matchAll ? query.filters.every((f) => recordMatches(db, row, f)) : query.filters.some((f) => recordMatches(db, row, f));
  });
  if (query.sort) {
    const key = query.sort;
    const numeric = isNumericProperty(db, key);
    const order: string[] = TASK_STATUSES;
    const rank = (v: string): number => Math.max(0, order.indexOf(v));
    const less = (a: DbRecord, b: DbRecord): boolean => {
      const x = propertyValue(db, key, a), y = propertyValue(db, key, b);
      // empty values go last whichever way the sort runs
      if ((x === "") !== (y === "")) return y === "";
      let before: boolean;
      const p = parseDouble(x), q = parseDouble(y);
      if (key === "status") before = rank(x) < rank(y);
      else if (numeric && p !== null && q !== null) before = p < q;
      else before = localizedStandardCompare(x, y) < 0;
      return query.descending ? !before && x !== y : before;
    };
    out.sort((a, b) => (less(a, b) ? -1 : less(b, a) ? 1 : 0));
  }
  return out;
}

/**
 * The board's columns: each value of the group property with its records, empty values last ("No <field>").
 * `property` null or "status" groups by status; a checkbox field gives Yes and No.
 */
export function databaseGroups(db: Database, rows: DbRecord[], property?: string | null): { key: string; title: string; rows: DbRecord[] }[] {
  const field: Field | undefined = property && property !== "status" ? db.fields.find((f) => f.id === property) : undefined;
  if (!field) return TASK_STATUSES.map((s: TaskStatus) => ({ key: s, title: statusTitle(s), rows: rows.filter((r) => r.status === s) }));
  if (field.kind === "checkbox") {
    return [{ key: "1", title: "Yes", rows: rows.filter((r) => recordValue(r, field) === "1") }, { key: "", title: "No", rows: rows.filter((r) => recordValue(r, field) !== "1") }];
  }
  const keys: string[] = [];
  for (const row of rows) { const v = recordValue(row, field); if (v !== "" && !keys.includes(v)) keys.push(v); }
  keys.sort(localizedStandardCompare);
  const out = keys.map((k) => ({ key: k, title: k, rows: rows.filter((r) => recordValue(r, field) === k) }));
  out.push({ key: "", title: `No ${field.name}`, rows: rows.filter((r) => recordValue(r, field) === "") });
  return out;
}

