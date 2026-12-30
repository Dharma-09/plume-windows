// Reading and writing workspace.json, the way the Mac does (Sources/PlumeCore/Workspace.swift `WorkspaceFile.encode/decode`
// and the `init(from:)`s), so a file made on a Mac opens here and the other way round:
//   - decoding fills defaults for anything missing, accepts UPPERCASE and lowercase ids (all become UPPERCASE) and dates
//     with or without fractional seconds (all become "...:00.000Z");
//   - encoding writes pretty-printed JSON with sorted keys and `"key" : value` spacing, leaves out empty optionals, and
//     writes dates as ISO-8601 with fractional seconds.

import { toISO, tryParseDate, nowISO } from "./dates";
import { normalizeId } from "./ids";
import type {
  Block, BlockKind, Database, DatabaseViewKind, DbRecord, Field, Folder, ISODate, Note, NoteVersion, PersonLink, Priority, QueryOp,
  RecordQuery, RecordQueryFilter, Subtask, Tag, TaskItem, TaskRepeat, TaskStatus, TrashedNote, UUID, Workspace,
} from "./types";
import { BLOCK_KINDS, TASK_REPEATS, TASK_STATUSES, makeBlock } from "./workspace";
import { DATABASE_VIEWS, FIELD_KINDS } from "./database";
import { QUERY_OPS } from "./writing";

type Obj = Record<string, unknown>;

/** The file could not be read as a workspace (not JSON, or something essential such as an id is missing). */
export class WorkspaceDecodeError extends Error {
  constructor(message: string) { super(message); this.name = "WorkspaceDecodeError"; }
}

const fail = (path: string, what: string): never => { throw new WorkspaceDecodeError(`${path}: ${what}`); };

function obj(v: unknown, path: string): Obj {
  if (v === null || typeof v !== "object" || Array.isArray(v)) return fail(path, "expected an object");
  return v as Obj;
}
function arr(v: unknown, path: string): unknown[] {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) return fail(path, "expected an array");
  return v;
}
const list = <T>(v: unknown, path: string, f: (x: unknown, p: string) => T): T[] => arr(v, path).map((x, i) => f(x, `${path}[${i}]`));

function reqId(v: unknown, path: string): UUID {
  if (typeof v !== "string" || v === "") return fail(path, "missing id");
  return normalizeId(v);
}
function optId(v: unknown): UUID | undefined { return typeof v === "string" && v !== "" ? normalizeId(v) : undefined; }
function ids(v: unknown, path: string): UUID[] { return list(v, path, (x, p) => reqId(x, p)); }
function reqStr(v: unknown, path: string): string {
  if (typeof v !== "string") return fail(path, "expected text");
  return v;
}
const str = (v: unknown, d = ""): string => (typeof v === "string" ? v : d);
const bool = (v: unknown, d = false): boolean => (typeof v === "boolean" ? v : d);
const num = (v: unknown, d = 0): number => (typeof v === "number" && Number.isFinite(v) ? v : d);
const int = (v: unknown, d = 0): number => (typeof v === "number" && Number.isFinite(v) ? Math.trunc(v) : d);
function strings(v: unknown): string[] { return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []; }

function optDate(v: unknown, path: string): ISODate | undefined {
  if (v === undefined || v === null) return undefined;
  const d = typeof v === "string" ? tryParseDate(v) : null;
  if (!d) return fail(path, `Not a date: ${String(v)}`);
  return toISO(d);
}
function date(v: unknown, path: string, fallback: ISODate): ISODate { return optDate(v, path) ?? fallback; }
function oneOf<T extends string>(v: unknown, allowed: readonly T[], d: T): T { return typeof v === "string" && (allowed as readonly string[]).includes(v) ? (v as T) : d; }

function person(v: unknown, path: string): PersonLink {
  const o = obj(v, path);
  return { id: reqStr(o.id, `${path}.id`), name: reqStr(o.name, `${path}.name`) };
}
function subtask(v: unknown, path: string): Subtask {
  const o = obj(v, path);
  return { id: reqId(o.id, `${path}.id`), title: reqStr(o.title, `${path}.title`), done: bool(o.done) };
}

function task(v: unknown, path: string): TaskItem {
  const o = obj(v, path);
  const t: TaskItem = {
    id: reqId(o.id, `${path}.id`), title: reqStr(o.title, `${path}.title`), notes: str(o.notes),
    status: oneOf<TaskStatus>(o.status, TASK_STATUSES, "todo"),
    priority: (typeof o.priority === "number" && o.priority >= 0 && o.priority <= 4 ? Math.trunc(o.priority) : 0) as Priority,
    hasTime: bool(o.hasTime), repeats: oneOf<TaskRepeat>(o.repeats, TASK_REPEATS, "never"), habit: bool(o.habit), streak: int(o.streak),
    subtasks: list(o.subtasks, `${path}.subtasks`, subtask), tags: ids(o.tags, `${path}.tags`), events: strings(o.events),
    linkedNotes: ids(o.linkedNotes, `${path}.linkedNotes`), people: list(o.people, `${path}.people`, person),
    created: date(o.created, `${path}.created`, nowISO()), order: num(o.order),
  };
  const due = optDate(o.due, `${path}.due`); if (due) t.due = due;
  const remind = optDate(o.remind, `${path}.remind`); if (remind) t.remind = remind;
  const folder = optId(o.folder); if (folder) t.folder = folder;
  const completed = optDate(o.completed, `${path}.completed`); if (completed) t.completed = completed;
  return t;
}

/** A block's ref is an id for links and attachments (uppercased), but an event id or a web address otherwise (kept as it is). */
function block(v: unknown, path: string): Block {
  const o = obj(v, path);
  const kindText = reqStr(o.kind, `${path}.kind`);
  const kind = oneOf<BlockKind>(kindText, BLOCK_KINDS, "text");
  const b: Block = { id: reqId(o.id, `${path}.id`), kind, text: str(o.text), checked: bool(o.checked), indent: int(o.indent), color: str(o.color) };
  if (typeof o.ref === "string") b.ref = kind === "event" || kind === "bookmark" ? o.ref : normalizeId(o.ref);
  if (typeof o.databaseView === "string") b.databaseView = oneOf<DatabaseViewKind>(o.databaseView, DATABASE_VIEWS, "table");
  return b;
}

function note(v: unknown, path: string): Note {
  const o = obj(v, path);
  const now = nowISO();
  const n: Note = {
    id: reqId(o.id, `${path}.id`), title: str(o.title), icon: str(o.icon, "📝"), cover: str(o.cover),
    blocks: o.blocks === undefined || o.blocks === null ? [makeBlock()] : list(o.blocks, `${path}.blocks`, block),
    fullWidth: bool(o.fullWidth), locked: bool(o.locked), font: oneOf<"" | "serif" | "mono">(o.font, ["", "serif", "mono"], ""), smallText: bool(o.smallText),
    tags: ids(o.tags, `${path}.tags`), favorite: bool(o.favorite), published: bool(o.published), events: strings(o.events),
    people: list(o.people, `${path}.people`, person), created: date(o.created, `${path}.created`, now), updated: date(o.updated, `${path}.updated`, now),
  };
  const folder = optId(o.folder); if (folder) n.folder = folder;
  const parent = optId(o.parent); if (parent) n.parent = parent;
  return n;
}

function folder(v: unknown, path: string): Folder {
  const o = obj(v, path);
  const f: Folder = { id: reqId(o.id, `${path}.id`), name: reqStr(o.name, `${path}.name`), icon: str(o.icon, "📁") };
  const parent = optId(o.parent); if (parent) f.parent = parent;
  return f;
}
function tag(v: unknown, path: string): Tag {
  const o = obj(v, path);
  return { id: reqId(o.id, `${path}.id`), name: reqStr(o.name, `${path}.name`), color: str(o.color, "blue") };
}
function field(v: unknown, path: string): Field {
  const o = obj(v, path);
  return { id: reqId(o.id, `${path}.id`), name: reqStr(o.name, `${path}.name`), kind: oneOf(o.kind, FIELD_KINDS, "text") };
}
/** A property name in a query: "title", "status", "start", "end" or a field id (uppercased like all ids). */
const property = (v: unknown): string => normalizeId(str(v));

function record(v: unknown, path: string): DbRecord {
  const o = obj(v, path);
  const values: Record<string, string> = {};
  if (o.values && typeof o.values === "object" && !Array.isArray(o.values)) {
    for (const [k, x] of Object.entries(o.values as Obj)) if (typeof x === "string") values[normalizeId(k)] = x;
  }
  const r: DbRecord = { id: reqId(o.id, `${path}.id`), title: reqStr(o.title, `${path}.title`), status: oneOf<TaskStatus>(o.status, TASK_STATUSES, "todo"), values };
  const start = optDate(o.start, `${path}.start`); if (start) r.start = start;
  const end = optDate(o.end, `${path}.end`); if (end) r.end = end;
  const nid = optId(o.note); if (nid) r.note = nid;
  const tid = optId(o.task); if (tid) r.task = tid;
  return r;
}
function filter(v: unknown, path: string): RecordQueryFilter {
  const o = obj(v, path);
  return { id: reqId(o.id, `${path}.id`), property: property(o.property), op: oneOf<QueryOp>(o.op, QUERY_OPS, "contains"), value: str(o.value) };
}
function query(v: unknown, path: string): RecordQuery {
  const o = obj(v, path);
  const q: RecordQuery = { filters: list(o.filters, `${path}.filters`, filter), matchAll: bool(o.matchAll, true), search: str(o.search), descending: bool(o.descending) };
  if (typeof o.sort === "string") q.sort = property(o.sort);
  if (typeof o.group === "string") q.group = property(o.group);
  return q;
}
function database(v: unknown, path: string): Database {
  const o = obj(v, path);
  const d: Database = {
    id: reqId(o.id, `${path}.id`), name: reqStr(o.name, `${path}.name`), fields: list(o.fields, `${path}.fields`, field),
    records: list(o.records, `${path}.records`, record), view: oneOf<DatabaseViewKind>(o.view, DATABASE_VIEWS, "table"), notify: bool(o.notify),
  };
  if (o.query !== undefined && o.query !== null) d.query = query(o.query, `${path}.query`);
  return d;
}
function trashed(v: unknown, path: string): TrashedNote {
  const o = obj(v, path);
  const t: TrashedNote = { note: note(o.note, `${path}.note`), deleted: date(o.deleted, `${path}.deleted`, nowISO()) };
  const w = optId(o.with); if (w) t.with = w;
  return t;
}

/** Reads a workspace from JSON text or an already-parsed object. Throws `WorkspaceDecodeError` when it is not one. */
export function decodeWorkspace(json: string | unknown): Workspace {
  let raw: unknown;
  if (typeof json === "string") {
    try { raw = JSON.parse(json); } catch (e) { throw new WorkspaceDecodeError(`Not JSON: ${(e as Error).message}`); }
  } else raw = json;
  const o = obj(raw, "workspace");
  return {
    version: int(o.version, 1),
    tasks: list(o.tasks, "tasks", task), notes: list(o.notes, "notes", note), folders: list(o.folders, "folders", folder), tags: list(o.tags, "tags", tag),
    recent: ids(o.recent, "recent"), databases: list(o.databases, "databases", database), trash: list(o.trash, "trash", trashed),
    templates: list(o.templates, "templates", note),
  };
}

// ---- encoding

const iso = (v: ISODate | null | undefined): ISODate | undefined => { const d = tryParseDate(v); return d ? toISO(d) : undefined; };
/** Drops undefined entries so the file leaves out what is not set, as Swift's synthesized encoder does for nil. */
function clean(o: Obj): Obj { for (const k of Object.keys(o)) if (o[k] === undefined || o[k] === null) delete o[k]; return o; }
const up = (s: string | null | undefined): string | undefined => (s == null ? undefined : normalizeId(s));
const upAll = (a: readonly string[] | undefined): string[] => (a ?? []).map(normalizeId);

const wTask = (t: TaskItem): Obj => clean({
  id: up(t.id), title: t.title, notes: t.notes ?? "", status: t.status ?? "todo", priority: t.priority ?? 0, due: iso(t.due), hasTime: !!t.hasTime, remind: iso(t.remind),
  repeats: t.repeats ?? "never", habit: !!t.habit, streak: t.streak ?? 0, subtasks: (t.subtasks ?? []).map((s) => ({ id: up(s.id), title: s.title, done: !!s.done })),
  tags: upAll(t.tags), folder: up(t.folder), events: [...(t.events ?? [])], linkedNotes: upAll(t.linkedNotes), people: (t.people ?? []).map((p) => ({ id: p.id, name: p.name })),
  created: iso(t.created) ?? nowISO(), completed: iso(t.completed), order: t.order ?? 0,
});
const wBlock = (b: Block): Obj => clean({
  id: up(b.id), kind: b.kind, text: b.text ?? "", checked: !!b.checked,
  ref: typeof b.ref === "string" ? (b.kind === "event" || b.kind === "bookmark" ? b.ref : normalizeId(b.ref)) : undefined,
  databaseView: b.databaseView ?? undefined, indent: b.indent ?? 0, color: b.color ?? "",
});
const wNote = (n: Note): Obj => clean({
  id: up(n.id), title: n.title ?? "", icon: n.icon ?? "📝", cover: n.cover ?? "", blocks: (n.blocks ?? []).map(wBlock), folder: up(n.folder), parent: up(n.parent),
  fullWidth: !!n.fullWidth, locked: !!n.locked, font: n.font ?? "", smallText: !!n.smallText, tags: upAll(n.tags), favorite: !!n.favorite, published: !!n.published,
  events: [...(n.events ?? [])], people: (n.people ?? []).map((p) => ({ id: p.id, name: p.name })), created: iso(n.created) ?? nowISO(), updated: iso(n.updated) ?? nowISO(),
});
const wDb = (d: Database): Obj => clean({
  id: up(d.id), name: d.name, fields: d.fields.map((f) => ({ id: up(f.id), name: f.name, kind: f.kind })),
  records: d.records.map((r) => clean({
    id: up(r.id), title: r.title, status: r.status, start: iso(r.start), end: iso(r.end), note: up(r.note), task: up(r.task),
    values: Object.fromEntries(Object.entries(r.values ?? {}).map(([k, v]) => [normalizeId(k), v])),
  })),
  view: d.view, notify: !!d.notify,
  query: d.query ? clean({
    filters: d.query.filters.map((f) => ({ id: up(f.id), property: normalizeId(f.property), op: f.op, value: f.value })),
    matchAll: d.query.matchAll, search: d.query.search, sort: d.query.sort == null ? undefined : normalizeId(d.query.sort), descending: d.query.descending,
    group: d.query.group == null ? undefined : normalizeId(d.query.group),
  }) : undefined,
});

/** The workspace as a plain object shaped exactly like the Mac's file (unset optionals left out, ids uppercased, dates normalised). */
export function workspaceToJSON(ws: Workspace): Obj {
  return {
    version: ws.version ?? 1, tasks: ws.tasks.map(wTask), notes: ws.notes.map(wNote),
    folders: ws.folders.map((f) => clean({ id: up(f.id), name: f.name, icon: f.icon ?? "📁", parent: up(f.parent) })),
    tags: ws.tags.map((t) => ({ id: up(t.id), name: t.name, color: t.color })), recent: upAll(ws.recent), databases: (ws.databases ?? []).map(wDb),
    trash: (ws.trash ?? []).map((t) => clean({ note: wNote(t.note), deleted: iso(t.deleted) ?? nowISO(), with: up(t.with) })), templates: (ws.templates ?? []).map(wNote),
  };
}

function stringify(v: unknown, depth: number): string {
  const pad = "  ".repeat(depth + 1), close = "  ".repeat(depth);
  if (v === null || v === undefined) return "null";
  if (typeof v === "string") return JSON.stringify(v).replace(/\//g, "\\/");
  if (typeof v === "number") return Number.isFinite(v) ? String(v) : "null";
  if (typeof v === "boolean") return String(v);
  if (Array.isArray(v)) {
    if (v.length === 0) return "[\n\n" + close + "]";
    return "[\n" + v.map((x) => pad + stringify(x, depth + 1)).join(",\n") + "\n" + close + "]";
  }
  const o = v as Obj;
  const keys = Object.keys(o).filter((k) => o[k] !== undefined).sort();
  if (keys.length === 0) return "{\n\n" + close + "}";
  return "{\n" + keys.map((k) => `${pad}${JSON.stringify(k).replace(/\//g, "\\/")} : ${stringify(o[k], depth + 1)}`).join(",\n") + "\n" + close + "}";
}

/** The workspace as the text of workspace.json: pretty-printed, keys sorted, like the Mac writes it. */
export function encodeWorkspace(ws: Workspace): string { return stringify(workspaceToJSON(ws), 0); }

// ---- page history files (History/<id>.json): dates without fractions, as Swift's .iso8601 strategy writes them

const plainISO = (s: string): string => { const d = tryParseDate(s); return d ? toISO(d).replace(/\.\d{3}Z$/, "Z") : s; };

/** Reads a page-history file. Unreadable files give an empty list, newest first otherwise. */
export function decodeNoteVersions(json: string | unknown): NoteVersion[] {
  try {
    const raw = typeof json === "string" ? JSON.parse(json) : json;
    return list(raw, "versions", (v, p) => {
      const o = obj(v, p);
      return { note: note(o.note, `${p}.note`), saved: date(o.saved, `${p}.saved`, nowISO()) };
    }).sort((a, b) => Date.parse(b.saved) - Date.parse(a.saved));
  } catch { return []; }
}

/** The text of a page-history file. */
export function encodeNoteVersions(versions: NoteVersion[]): string {
  return stringify(versions.map((v) => ({ note: wNote(v.note), saved: plainISO(v.saved) })), 0);
}
