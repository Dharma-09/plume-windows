// Pure helpers behind the database views (Sources/Plume/DatabaseViews.swift: RecordsView, RecordForm, QueryMenus,
// FilterChips and the WorkspaceModel extension). No React here, so they are tested on their own.
import {
  DATABASE_TEMPLATES, TASK_STATUSES, deepClone, deepEqual, getCoreLocale, getDatabase, isNumericProperty, makeDatabase, makeField,
  parseDouble, queryIsEmpty, recordOccurs, recordValue, startOfDay, swiftDouble, tryParseDate, trimAll, validationError, firstWeekday,
} from "@/core";
import type {
  Database, DatabaseTemplate, DbRecord, Field, FieldKind, QueryOp, RecordQuery, TaskStatus, UUID, Workspace,
} from "@/core";

/** The properties a view can filter or sort by: the built-in ones, then the database's own fields. */
export function properties(db: Database): { key: string; name: string }[] {
  return [{ key: "title", name: "Name" }, { key: "status", name: "Status" }, { key: "start", name: "Start" }, { key: "end", name: "End" },
    ...db.fields.map((f) => ({ key: f.id, name: f.name }))];
}
export const propertyName = (db: Database, key: string): string => properties(db).find((p) => p.key === key)?.name ?? "Deleted field";

/** The condition a new filter starts with. */
export function defaultOp(db: Database, key: string): QueryOp {
  if (key === "status") return "equals";
  const field = db.fields.find((f) => f.id === key);
  if (field?.kind === "checkbox") return "notEmpty";
  return isNumericProperty(db, key) ? "greater" : "contains";
}

/** The kind of editor a filter's condition uses. */
export type FilterKind = "checkbox" | "status" | "date" | "number" | "text";
export function filterKind(db: Database, key: string): FilterKind {
  const field = db.fields.find((f) => f.id === key);
  if (field?.kind === "checkbox") return "checkbox";
  if (key === "status") return "status";
  if (key === "start" || key === "end" || field?.kind === "date") return "date";
  if (field?.kind === "number") return "number";
  return "text";
}
/** The conditions offered for a filter, with their wording. */
export function filterOps(kind: FilterKind): { op: QueryOp; title: string }[] {
  switch (kind) {
    case "checkbox": return [{ op: "notEmpty", title: "is checked" }, { op: "isEmpty", title: "is not checked" }];
    case "status": return [{ op: "equals", title: "is" }, { op: "notEquals", title: "is not" }];
    case "date": return [{ op: "greater", title: "is after" }, { op: "less", title: "is before" }, { op: "isEmpty", title: "is empty" }, { op: "notEmpty", title: "is not empty" }];
    case "number": return [{ op: "equals", title: "is" }, { op: "notEquals", title: "is not" }, { op: "greater", title: "is above" }, { op: "less", title: "is below" },
      { op: "isEmpty", title: "is empty" }, { op: "notEmpty", title: "is not empty" }];
    case "text": return [{ op: "contains", title: "contains" }, { op: "notContains", title: "does not contain" }, { op: "equals", title: "is" },
      { op: "notEquals", title: "is not" }, { op: "isEmpty", title: "is empty" }, { op: "notEmpty", title: "is not empty" }];
  }
}

/** What a saved query becomes: nothing at all when it changes nothing. */
export function queryToSave(q: RecordQuery): RecordQuery | null {
  return queryIsEmpty(q) && q.group == null && q.matchAll ? null : q;
}

/** "Name ↑" / "Name ↓", or "Sort". */
export function sortTitle(db: Database, q: RecordQuery): string {
  if (!q.sort) return "Sort";
  const name = properties(db).find((p) => p.key === q.sort)?.name;
  return name ? `${name} ${q.descending ? "↓" : "↑"}` : "Sort";
}

// ---- dates

/** "Dec 23, 2026": Swift `formatted(date: .abbreviated, time: .omitted)`. */
export const formatShort = (d: Date): string => new Intl.DateTimeFormat(getCoreLocale(), { month: "short", day: "numeric", year: "numeric" }).format(d);

const pad = (n: number) => String(n).padStart(2, "0");
/** A date as an <input type="date"> value (local day). */
export const dayInput = (d: Date): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** An <input type="date"> value as local midnight, or null. */
export function parseDayInput(v: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(d.getTime()) ? null : d;
}
/** A date field's stored value (seconds since 1970, as Swift's String(Double)) as a Date. */
export function dateFieldValue(v: string): Date | null {
  const n = parseDouble(v);
  return n === null || !Number.isFinite(n) ? null : new Date(n * 1000);
}
/** A Date as a date field's stored value. */
export const dateFieldString = (d: Date): string => swiftDouble(d.getTime() / 1000);

/** A record's value for a field as shown in a cell: Yes/No for checkboxes, dates in words. */
export function displayValue(record: DbRecord, field: Field): string {
  const v = recordValue(record, field);
  switch (field.kind) {
    case "checkbox": return v === "1" ? "Yes" : "No";
    case "date": { const d = dateFieldValue(v); return d ? formatShort(d) : ""; }
    default: return v;
  }
}
/** A record's start or end in words ("" when none). */
export function recordDate(iso: string | null | undefined): string { const d = tryParseDate(iso); return d ? formatShort(d) : ""; }

// ---- writing records

export type RecordChange = "Added" | "Updated" | "Deleted";

/**
 * Saves (or deletes) a record in a database, in place. Refuses a record that doesn't validate, and does nothing when the
 * record is unchanged. Returns what happened, for the change notification, or null.
 */
export function writeRecord(ws: Workspace, dbId: UUID, row: DbRecord, del = false): RecordChange | null {
  const db = getDatabase(ws, dbId);
  if (!db) return null;
  if (!del && validationError(db, row) !== null) return null;
  const index = db.records.findIndex((r) => r.id === row.id);
  if (!del && index >= 0 && deepEqual(db.records[index], row)) return null;
  if (index >= 0) {
    if (del) { db.records.splice(index, 1); return "Deleted"; }
    db.records[index] = deepClone(row);
    return "Updated";
  }
  if (del) return null;
  db.records.push(deepClone(row));
  return "Added";
}

/** "Updated · Launch plan", the body of a change notification. */
export const changeText = (change: RecordChange, title: string): string => `${change} · ${title}`;

/** Puts a record in a board column: its status, or the grouping field's value. */
export function placeRecord(db: Database, row: DbRecord, key: string): void {
  const group = db.query?.group;
  const field = group && group !== "status" ? db.fields.find((f) => f.id === group) : undefined;
  if (field) { if (key === "") delete row.values[field.id]; else row.values[field.id] = key; }
  else if ((TASK_STATUSES as string[]).includes(key)) row.status = key as TaskStatus;
}

/** Whether the form's record has gone stale: changed or deleted elsewhere since it was opened. */
export function recordIsStale(ws: Workspace, dbId: UUID, original: DbRecord, existing: boolean): boolean {
  const db = getDatabase(ws, dbId);
  if (!db) return true;
  const now = db.records.find((r) => r.id === original.id);
  return existing ? !now || !deepEqual(now, original) : now !== undefined;
}

// ---- fields

/** Why a field can't be added (or renamed to) this name, or null. */
export function fieldNameError(db: Database, name: string, except?: UUID): string | null {
  const n = trimAll(name);
  if (n === "") return "Enter a name.";
  if (db.fields.some((f) => f.id !== except && f.name.toLowerCase() === n.toLowerCase())) return "A field with this name already exists.";
  return null;
}
export function addField(db: Database, name: string, kind: FieldKind): Field | null {
  if (fieldNameError(db, name)) return null;
  const f = makeField(trimAll(name), kind);
  db.fields.push(f);
  return f;
}
export function renameField(db: Database, id: UUID, name: string): boolean {
  const f = db.fields.find((x) => x.id === id);
  if (!f || fieldNameError(db, name, id)) return false;
  f.name = trimAll(name);
  return true;
}
/** Removes a field, its values in every record, and any filter, sort or grouping that used it. */
export function deleteField(db: Database, id: UUID): void {
  db.fields = db.fields.filter((f) => f.id !== id);
  for (const r of db.records) delete r.values[id];
  const q = db.query;
  if (q) {
    q.filters = q.filters.filter((f) => f.property !== id);
    if (q.sort === id) { q.sort = null; q.descending = false; }
    if (q.group === id) q.group = null;
    db.query = queryToSave(q);
  }
}

// ---- databases

/** The name a new database from a template gets ("New database", "Projects"...). */
export const templateName = (t: DatabaseTemplate): string => (t === "blank" ? "New database" : t.charAt(0).toUpperCase() + t.slice(1));
export const templateTitle = (t: DatabaseTemplate): string => t.charAt(0).toUpperCase() + t.slice(1);
export { DATABASE_TEMPLATES };

/** Adds a database from a template and returns it. */
export function addDatabase(ws: Workspace, t: DatabaseTemplate = "blank", name = templateName(t)): Database {
  const db = makeDatabase(name, t);
  ws.databases.push(db);
  return db;
}

// ---- calendar, timeline, chart, dashboard

/** The cells of a month grid: blank leading cells, then each day. */
export function monthCells(month: Date, first: number = firstWeekday()): { offset: number; days: Date[]; weekdays: number[] } {
  const start = new Date(month.getFullYear(), month.getMonth(), 1);
  const offset = (start.getDay() + 1 - first + 7) % 7;
  const count = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const days = Array.from({ length: count }, (_, i) => new Date(month.getFullYear(), month.getMonth(), i + 1));
  const weekdays = Array.from({ length: 7 }, (_, i) => (i + first - 1) % 7); // 0 = Sunday
  return { offset, days, weekdays };
}
export const recordsOn = (rows: DbRecord[], day: Date): DbRecord[] => rows.filter((r) => recordOccurs(r, day));

const DAY = 86_400_000;
/** The timeline's bars: each dated record's place and length, as fractions of the whole span. */
export function timelineBars(rows: DbRecord[]): { row: DbRecord; start: Date; end: Date | null; left: number; width: number }[] {
  const dated = rows.map((row) => ({ row, start: tryParseDate(row.start), end: tryParseDate(row.end) }))
    .filter((x): x is { row: DbRecord; start: Date; end: Date | null } => x.start !== null)
    .sort((a, b) => a.start.getTime() - b.start.getTime());
  if (dated.length === 0) return [];
  const first = dated[0].start.getTime();
  const last = Math.max(...dated.map((x) => (x.end ?? x.start).getTime()));
  const span = Math.max(DAY, last - first + DAY);
  return dated.map(({ row, start, end }) => {
    const length = (end ?? start).getTime() - start.getTime() + DAY;
    return { row, start, end, left: (start.getTime() - first) / span, width: length / span };
  });
}

export function statusCounts(rows: DbRecord[]): { status: TaskStatus; count: number }[] {
  return TASK_STATUSES.map((status) => ({ status, count: rows.filter((r) => r.status === status).length }));
}

/** Records still to come: dated, not done, ending today or later, soonest first. */
export function upcomingRecords(rows: DbRecord[], now: Date = new Date(), limit = 6): DbRecord[] {
  const today = startOfDay(now).getTime();
  return rows.map((row) => ({ row, start: tryParseDate(row.start), end: tryParseDate(row.end) }))
    .filter((x) => x.start !== null && x.row.status !== "done" && (x.end ?? x.start)!.getTime() >= today)
    .sort((a, b) => a.start!.getTime() - b.start!.getTime())
    .slice(0, limit).map((x) => x.row);
}

/** Sets or clears a record's start or end (clearing the start clears the end too). */
export function setRecordDate(row: DbRecord, key: "start" | "end", d: Date | null): void {
  if (d) row[key] = d.toISOString();
  else { delete row[key]; if (key === "start") delete row.end; }
}
