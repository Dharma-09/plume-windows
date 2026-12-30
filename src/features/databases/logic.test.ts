import { describe, expect, it } from "vitest";
import { makeDatabase, makeField, makeRecord, makeRecordQuery, makeQueryFilter, makeWorkspace, setCoreLocale } from "@/core";
import {
  addDatabase, addField, dateFieldString, dateFieldValue, defaultOp, deleteField, displayValue, filterKind, filterOps, monthCells,
  parseDayInput, placeRecord, properties, queryToSave, recordIsStale, renameField, setRecordDate, sortTitle, statusCounts,
  templateName, timelineBars, upcomingRecords, writeRecord, fieldNameError, dayInput,
} from "./logic";

setCoreLocale("en-US");

function sample() {
  const ws = makeWorkspace();
  const db = makeDatabase("Projects", "projects");
  ws.databases.push(db);
  return { ws, db };
}

describe("properties and filters", () => {
  it("lists built-in properties then fields", () => {
    const { db } = sample();
    expect(properties(db).map((p) => p.name)).toEqual(["Name", "Status", "Start", "End", "Lead", "Budget", "Approved"]);
  });
  it("picks a sensible first condition", () => {
    const { db } = sample();
    const [lead, budget, approved] = db.fields;
    expect(defaultOp(db, "status")).toBe("equals");
    expect(defaultOp(db, approved.id)).toBe("notEmpty");
    expect(defaultOp(db, budget.id)).toBe("greater");
    expect(defaultOp(db, "start")).toBe("greater");
    expect(defaultOp(db, lead.id)).toBe("contains");
    expect(filterKind(db, budget.id)).toBe("number");
    expect(filterOps("number").find((o) => o.op === "greater")?.title).toBe("is above");
    expect(filterOps("date").map((o) => o.title)).toEqual(["is after", "is before", "is empty", "is not empty"]);
  });
  it("saves nothing for an empty query", () => {
    expect(queryToSave(makeRecordQuery())).toBeNull();
    const q = makeRecordQuery(); q.matchAll = false;
    expect(queryToSave(q)).toBe(q);
    const g = makeRecordQuery(); g.group = "x";
    expect(queryToSave(g)).toBe(g);
  });
  it("names the sort", () => {
    const { db } = sample();
    const q = makeRecordQuery();
    expect(sortTitle(db, q)).toBe("Sort");
    q.sort = "title"; expect(sortTitle(db, q)).toBe("Name ↑");
    q.descending = true; expect(sortTitle(db, q)).toBe("Name ↓");
  });
});

describe("writing records", () => {
  it("adds, updates, skips unchanged, deletes", () => {
    const { ws, db } = sample();
    const r = makeRecord("Launch");
    expect(writeRecord(ws, db.id, r)).toBe("Added");
    expect(writeRecord(ws, db.id, r)).toBeNull();
    expect(writeRecord(ws, db.id, { ...r, title: "Launch v2" })).toBe("Updated");
    expect(db.records[0].title).toBe("Launch v2");
    expect(writeRecord(ws, db.id, r, true)).toBe("Deleted");
    expect(db.records).toHaveLength(0);
  });
  it("refuses a record that doesn't validate", () => {
    const { ws, db } = sample();
    expect(writeRecord(ws, db.id, makeRecord(""))).toBeNull();
    const r = makeRecord("Budget"); r.values[db.fields[1].id] = "lots";
    expect(writeRecord(ws, db.id, r)).toBeNull();
    expect(db.records).toHaveLength(0);
  });
  it("notices a record changed elsewhere", () => {
    const { ws, db } = sample();
    const r = makeRecord("A"); writeRecord(ws, db.id, r);
    expect(recordIsStale(ws, db.id, r, true)).toBe(false);
    db.records[0].title = "B";
    expect(recordIsStale(ws, db.id, r, true)).toBe(true);
    const fresh = makeRecord("C");
    expect(recordIsStale(ws, db.id, fresh, false)).toBe(false);
    expect(recordIsStale(ws, "nope", fresh, false)).toBe(true);
  });
  it("places a record in a board column", () => {
    const { db } = sample();
    const r = makeRecord("A");
    placeRecord(db, r, "doing");
    expect(r.status).toBe("doing");
    db.query = { ...makeRecordQuery(), group: db.fields[0].id };
    placeRecord(db, r, "Ana");
    expect(r.values[db.fields[0].id]).toBe("Ana");
    placeRecord(db, r, "");
    expect(r.values[db.fields[0].id]).toBeUndefined();
  });
  it("clears the end with the start", () => {
    const r = makeRecord("A");
    setRecordDate(r, "start", new Date(2026, 0, 2));
    setRecordDate(r, "end", new Date(2026, 0, 4));
    setRecordDate(r, "start", null);
    expect(r.start).toBeUndefined();
    expect(r.end).toBeUndefined();
  });
});

describe("fields", () => {
  it("adds, renames and refuses duplicate names", () => {
    const { db } = sample();
    expect(fieldNameError(db, " lead ")).toBe("A field with this name already exists.");
    expect(fieldNameError(db, "  ")).toBe("Enter a name.");
    expect(addField(db, "Owner", "text")?.name).toBe("Owner");
    expect(renameField(db, db.fields[0].id, "Budget")).toBe(false);
    expect(renameField(db, db.fields[0].id, "Head")).toBe(true);
    expect(db.fields[0].name).toBe("Head");
  });
  it("deletes a field with its values, filters, sort and group", () => {
    const { db } = sample();
    const f = db.fields[0];
    const r = makeRecord("A"); r.values[f.id] = "x"; db.records.push(r);
    db.query = { ...makeRecordQuery(), filters: [makeQueryFilter(f.id)], sort: f.id, group: f.id };
    deleteField(db, f.id);
    expect(db.fields.some((x) => x.id === f.id)).toBe(false);
    expect(r.values[f.id]).toBeUndefined();
    expect(db.query).toBeNull();
  });
  it("shows values by kind", () => {
    const r = makeRecord("A");
    const check = makeField("Done", "checkbox"), date = makeField("Due", "date");
    r.values[check.id] = "1";
    r.values[date.id] = dateFieldString(new Date(2026, 11, 23));
    expect(displayValue(r, check)).toBe("Yes");
    expect(displayValue(r, date)).toBe("Dec 23, 2026");
    expect(dateFieldValue("abc")).toBeNull();
    expect(dayInput(parseDayInput("2026-03-04")!)).toBe("2026-03-04");
    expect(parseDayInput("nope")).toBeNull();
  });
});

describe("views", () => {
  it("lays out a month", () => {
    const { offset, days, weekdays } = monthCells(new Date(2026, 11, 1), 1); // December 2026 starts on a Tuesday
    expect(offset).toBe(2);
    expect(days).toHaveLength(31);
    expect(weekdays[0]).toBe(0);
    expect(monthCells(new Date(2026, 11, 1), 2).offset).toBe(1);
  });
  it("draws the timeline across the whole span", () => {
    const a = makeRecord("A"); a.start = new Date(2026, 0, 1).toISOString();
    const b = makeRecord("B"); b.start = new Date(2026, 0, 2).toISOString(); b.end = new Date(2026, 0, 3).toISOString();
    const bars = timelineBars([b, a, makeRecord("C")]);
    expect(bars.map((x) => x.row.title)).toEqual(["A", "B"]);
    expect(bars[0].left).toBe(0);
    expect(bars[0].width).toBeCloseTo(1 / 3);
    expect(bars[1].left).toBeCloseTo(1 / 3);
    expect(bars[1].width).toBeCloseTo(2 / 3);
  });
  it("counts by status and lists what's coming up", () => {
    const now = new Date(2026, 5, 10, 12);
    const past = makeRecord("Past"); past.start = new Date(2026, 5, 1).toISOString();
    const today = makeRecord("Today"); today.start = new Date(2026, 5, 10, 8).toISOString();
    const done = makeRecord("Done"); done.status = "done"; done.start = new Date(2026, 5, 12).toISOString();
    const long = makeRecord("Long"); long.start = new Date(2026, 5, 1).toISOString(); long.end = new Date(2026, 5, 20).toISOString();
    expect(upcomingRecords([past, today, done, long], now).map((r) => r.title)).toEqual(["Long", "Today"]);
    expect(statusCounts([past, done]).map((s) => s.count)).toEqual([0, 1, 0, 1]);
  });
  it("names databases made from templates", () => {
    const ws = makeWorkspace();
    expect(templateName("blank")).toBe("New database");
    const db = addDatabase(ws, "contacts");
    expect(db.name).toBe("Contacts");
    expect(db.fields.map((f) => f.name)).toEqual(["Email", "Phone", "Company"]);
    expect(ws.databases).toHaveLength(1);
  });
});
