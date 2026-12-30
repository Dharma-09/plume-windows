// Databases: named tables of records with fields, a view kind and (optionally) a saved query
// (Sources/PlumeCore/Database.swift). The Swift `Record` is `DbRecord` here, to keep clear of TypeScript's `Record<>`.

import { startOfDay, tryParseDate } from "./dates";
import { newId } from "./ids";
import { localizedContains, parseDouble, trimAll } from "./text";
import type { Database, DatabaseViewKind, DbRecord, Field, TaskStatus, UUID, Workspace } from "./types";

export type FieldKind = Field["kind"];
export const FIELD_KINDS: FieldKind[] = ["text", "number", "checkbox", "date"];
export const DATABASE_VIEWS: DatabaseViewKind[] = ["table", "board", "calendar", "timeline", "chart", "dashboard"];

/** The Mac's SF Symbol name of a view (a hint for choosing a lucide icon). */
export function databaseViewSymbol(v: DatabaseViewKind): string {
  switch (v) {
    case "table": return "tablecells"; case "board": return "rectangle.split.3x1"; case "calendar": return "calendar";
    case "timeline": return "chart.bar.xaxis"; case "chart": return "chart.pie"; case "dashboard": return "square.grid.2x2";
  }
}

/** A new field with a fresh id. */
export function makeField(name: string, kind: FieldKind = "text"): Field { return { id: newId(), name, kind }; }

/** Ready-made sets of fields to start a database from. */
export type DatabaseTemplate = "blank" | "notes" | "tasks" | "projects" | "contacts";
export const DATABASE_TEMPLATES: DatabaseTemplate[] = ["blank", "notes", "tasks", "projects", "contacts"];

/** The fields of a template, each with a fresh id. */
export function templateFields(t: DatabaseTemplate): Field[] {
  switch (t) {
    case "blank": return [];
    case "notes": return [makeField("Topic"), makeField("Summary")];
    case "tasks": return [makeField("Owner"), makeField("Hours", "number")];
    case "projects": return [makeField("Lead"), makeField("Budget", "number"), makeField("Approved", "checkbox")];
    case "contacts": return [makeField("Email"), makeField("Phone"), makeField("Company")];
  }
}

/** A new empty record (status "todo"). */
export function makeRecord(title = ""): DbRecord { return { id: newId(), title, status: "todo", values: {} }; }

/** A record's value for a field ("" when none). Checkbox fields hold "1" when ticked. */
export function recordValue(record: DbRecord, field: Field): string { return record.values[field.id] ?? ""; }
/** Sets a record's value for a field; an empty value removes it. */
export function setRecordValue(record: DbRecord, field: Field, value: string): void {
  if (value === "") delete record.values[field.id]; else record.values[field.id] = value;
}

/** Whether a dated record covers the day (start through end, or just the start day). */
export function recordOccurs(record: DbRecord, day: Date): boolean {
  const start = tryParseDate(record.start);
  if (!start) return false;
  const d = startOfDay(day).getTime();
  const end = tryParseDate(record.end);
  return d >= startOfDay(start).getTime() && d <= startOfDay(end ?? start).getTime();
}

/** A new database with the template's fields. */
export function makeDatabase(name: string, template: DatabaseTemplate = "blank"): Database {
  return { id: newId(), name, fields: templateFields(template), records: [], view: "table", notify: false };
}

/** An empty copy of the database's structure (same fields, same view), under a new name and id. */
export function databaseUsingTemplate(db: Database, name: string): Database {
  const copy = makeDatabase(name);
  copy.fields = db.fields.map((f) => ({ ...f }));
  copy.view = db.view;
  return copy;
}

/** What is wrong with a record, in words, or null when it is fine to save. */
export function validationError(db: Database, record: DbRecord): string | null {
  if (trimAll(record.title) === "") return "Enter a title.";
  if (record.end) {
    const end = tryParseDate(record.end), start = tryParseDate(record.start);
    if (!start || !end || start.getTime() > end.getTime()) return "Choose a start date on or before the end.";
  }
  for (const field of db.fields) {
    const v = recordValue(record, field);
    if (field.kind === "number" && v !== "") {
      const n = parseDouble(v);
      if (n === null || !Number.isFinite(n)) return `Enter a number for ${field.name}.`;
    }
  }
  return null;
}

/** Records that have a start date, soonest first. */
export function scheduledRecords(db: Database): DbRecord[] {
  return db.records.filter((r) => r.start).sort((a, b) => (tryParseDate(a.start)?.getTime() ?? Infinity) - (tryParseDate(b.start)?.getTime() ?? Infinity));
}

/** How many records have this status. */
export function recordCount(db: Database, status: TaskStatus): number { return db.records.filter((r) => r.status === status).length; }

export const getDatabase = (ws: Workspace, id: UUID | null | undefined): Database | undefined => ws.databases.find((d) => d.id === id);

/** Records (with their database) whose database name, title or any value contains the text. */
export function matchingRecords(ws: Workspace, text: string): { database: Database; record: DbRecord }[] {
  const term = trimAll(text);
  if (term === "") return [];
  const out: { database: Database; record: DbRecord }[] = [];
  for (const database of ws.databases) {
    for (const record of database.records) {
      if ([database.name, record.title, ...Object.values(record.values)].some((s) => localizedContains(s, term))) out.push({ database, record });
    }
  }
  return out;
}

