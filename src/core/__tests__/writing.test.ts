import { beforeAll, describe, expect, it } from "vitest";
import {
  PAGE_REMINDER_SCHEME, codeLanguage, codeTokens, colorSpans, databaseGroups, databaseRows, decodeWorkspace, encodeWorkspace, findInNote, inlineSpans, makeBlock,
  makeDatabase, makeNote, makeQueryFilter, makeRecord, makeRecordQuery, makeWorkspace, matchingRecords, nsSubstring, pageReminderDate, pageReminderLabel,
  pageReminderUrl, pageReminders, parsePageReminder, plainLine, recordCount, recordOccurs, replaceAllInNote, replaceMatch, setColor, setRecordValue,
  statusTitle, TASK_STATUSES, validationError, withoutColor, databaseUsingTemplate, getDatabase, DATABASE_VIEWS, newId, recordValue,
  type DbRecord, type RecordQuery, type TaskStatus,
} from "../index";
import { pinLocale } from "./helpers";

beforeAll(pinLocale);

describe("inline colour", () => {
  it("colourMarkupStylesAndHides", () => {
    const text = "a {red:warm **bold**} b {blue_bg:sky}";
    const spans = inlineSpans(text);
    const colours = spans.flatMap((s) => (s.style.kind === "color" ? [s.style.name] : []));
    expect(colours).toEqual(["red", "blue_bg"]);
    expect(spans.some((s) => s.style.kind === "bold")).toBe(true);
    expect(withoutColor(text)).toBe("a warm **bold** b sky");
    expect(colorSpans(text).length).toBe(2);
    // not inside code
    expect(inlineSpans("`{red:x}`").every((s) => s.style.kind === "code")).toBe(true);
  });

  it("colourIsSetAndCleared", () => {
    const set = setColor("green", "say hello now", { location: 4, length: 5 });
    expect(set.text).toBe("say {green:hello} now");
    expect(nsSubstring(set.text, set.range)).toBe("hello");
    // recolouring replaces the old colour instead of nesting
    const again = setColor("red", set.text, set.range);
    expect(again.text).toBe("say {red:hello} now");
    expect(nsSubstring(again.text, again.range)).toBe("hello");
    const cleared = setColor(null, again.text, again.range);
    expect(cleared.text).toBe("say hello now");
    expect(cleared.range).toEqual({ location: 4, length: 5 });
  });
});

describe("code highlight", () => {
  it("codeTokensSkipStringsAndComments", () => {
    const code = 'let x = "if // no" // if here\nreturn 42';
    const tokens = codeTokens(code, "Swift");
    const words = tokens.map((t) => [nsSubstring(code, t.range), t.token]);
    const has = (w: string, k: string) => words.some(([a, b]) => a === w && b === k);
    expect(has("let", "keyword")).toBe(true);
    expect(has('"if // no"', "string")).toBe(true);
    expect(has("// if here", "comment")).toBe(true);
    expect(has("42", "number")).toBe(true);
    expect(words.some(([a]) => a === "if")).toBe(false);
    expect(codeTokens("# note\nx = 1", "Python")[0].token).toBe("comment");
    expect(codeTokens(code, "Plain")).toEqual([]);
    const block = makeBlock("code", "x");
    block.ref = "💡";
    expect(codeLanguage(block)).toBe("");
    block.ref = "Go";
    expect(codeLanguage(block)).toBe("Go");
  });
});

describe("page reminders", () => {
  it("remindersParseAndAreFound", () => {
    const now = new Date(2026, 11, 17, 10);
    expect(parsePageReminder("in 2 hours", now)?.getTime()).toBe(now.getTime() + 7200_000);
    expect(parsePageReminder("remind in 30 min", now)?.getTime()).toBe(now.getTime() + 1800_000);
    expect(parsePageReminder("", now)).toBeNull();
    expect(parsePageReminder("banana", now)).toBeNull();

    const date = new Date(2026, 11, 18, 9);
    const url = pageReminderUrl(date);
    expect(url).toBe("plume://remind/2026-12-18T09:00");
    expect(pageReminderDate(url)?.getTime()).toBe(date.getTime());
    expect(pageReminderDate("plume://remind/2026-13-18T09:00")).toBeNull();
    expect(pageReminderDate("https://x")).toBeNull();
    expect(pageReminderLabel(date, now).startsWith("Tomorrow")).toBe(true);

    const ws = makeWorkspace();
    const page = makeNote("Plan");
    page.blocks = [makeBlock("todo", `Call **Ada** [⏰ Tomorrow 9:00](${url})`), makeBlock("text", "old [⏰](plume://remind/2020-01-01T09:00)")];
    ws.notes = [page];
    const found = pageReminders(ws, now);
    expect(found.length).toBe(1);
    expect(found[0].date.getTime()).toBe(date.getTime());
    expect(found[0].text).toBe("Call Ada");
    expect(plainLine("a **b** [c](https://x.io)")).toBe("a b c");
    expect(PAGE_REMINDER_SCHEME).toBe("plume://remind/");
  });

  it("natural times for @remind", () => {
    const now = new Date(2026, 11, 17, 10); // Thursday
    const at = (s: string) => { const d = parsePageReminder(s, now); return d ? [d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes()] : null; };
    expect(at("tomorrow 9am")).toEqual([12, 18, 9, 0]);
    expect(at("tomorrow")).toEqual([12, 18, 9, 0]);
    expect(at("friday 3pm")).toEqual([12, 18, 15, 0]);
    expect(at("dec 20 10:30")).toEqual([12, 20, 10, 30]);
    expect(at("at 3pm")).toEqual([12, 17, 15, 0]);
    expect(at("tonight")).toEqual([12, 17, 19, 0]);
    expect(at("today 8am")).toBeNull(); // already passed
    expect(at("in 3 days")).toEqual([12, 20, 10, 0]);
  });
});

describe("find and replace", () => {
  it("findAndReplaceInAPage", () => {
    const page = makeNote("x");
    page.blocks = [makeBlock("text", "Cat and cat"), makeBlock("divider", "cat"), makeBlock("bullet", "a CAT")];
    const found = findInNote(page, "cat");
    expect(found.length).toBe(3);
    expect(found[1].range).toEqual({ location: 8, length: 3 });
    expect(replaceMatch(page, found[0], "cat", "Dog")).toBe(true);
    expect(page.blocks[0].text).toBe("Dog and cat");
    // a stale match no longer reads as the term
    expect(replaceMatch(page, found[0], "cat", "Dog")).toBe(false);
    expect(replaceAllInNote(page, "cat", "fox")).toBe(2);
    expect(page.blocks.map((b) => b.text)).toEqual(["Dog and fox", "cat", "a fox"]);
    expect(findInNote(page, "")).toEqual([]);
  });

  it("ignores accents unless case sensitive", () => {
    const page = makeNote("x");
    page.blocks = [makeBlock("text", "Café cafe CAFÉ")];
    expect(findInNote(page, "cafe").map((m) => m.range)).toEqual([{ location: 0, length: 4 }, { location: 5, length: 4 }, { location: 10, length: 4 }]);
    expect(findInNote(page, "cafe", true).length).toBe(1);
    expect(replaceAllInNote(page, "CAFE", "tea")).toBe(3);
    expect(page.blocks[0].text).toBe("tea tea tea");
  });
});

describe("databases", () => {
  it("linkedDatabaseRecordsRoundTripAndTemplatesStayIndependent", () => {
    const db = makeDatabase("Projects", "projects");
    const row = makeRecord("New issue");
    setRecordValue(row, db.fields[0], "Mira");
    setRecordValue(row, db.fields[1], "NaN");
    expect(validationError(db, row)).not.toBeNull();
    setRecordValue(row, db.fields[1], "170");
    row.start = new Date(86400_000).toISOString();
    row.end = new Date(100_000).toISOString();
    expect(validationError(db, row)).not.toBeNull();
    row.end = new Date(86400_000 * 4).toISOString();
    expect(recordOccurs(row, new Date(86400_000 * 2))).toBe(true);
    expect(recordOccurs(row, new Date(86400_000 * 6))).toBe(false);
    expect(validationError(db, row)).toBeNull();
    expect(validationError(db, makeRecord("  "))).toBe("Enter a title.");
    db.records = [row];
    const copy = databaseUsingTemplate(db, "Copy");
    expect(copy.id).not.toBe(db.id);
    expect(copy.records).toEqual([]);
    expect(copy.fields).toEqual(db.fields);
    const w = makeWorkspace();
    w.databases = [db];
    w.notes = DATABASE_VIEWS.map((view) => {
      const note = makeNote(view);
      const link = makeBlock("database", "", db.id);
      link.databaseView = view;
      note.blocks = [link];
      return note;
    });
    const saved = decodeWorkspace(encodeWorkspace(w));
    saved.databases[0].records[0].status = "doing";
    expect(matchingRecords(saved, "mira").length).toBe(1);
    expect(saved.notes.map((n) => n.blocks[0].databaseView)).toEqual(DATABASE_VIEWS);
    for (const note of saved.notes) {
      expect(recordCount(getDatabase(saved, note.blocks[0].ref)!, "doing")).toBe(1);
    }
  });

  it("databaseQueriesFilterSortAndGroup", () => {
    const db = makeDatabase("Work", "projects");
    const [lead, budget, approved] = db.fields;
    const row = (title: string, status: TaskStatus, b: string, a: boolean, l: string): DbRecord => {
      const r = makeRecord(title);
      r.status = status;
      setRecordValue(r, budget, b);
      setRecordValue(r, approved, a ? "1" : "");
      setRecordValue(r, lead, l);
      return r;
    };
    db.records = [row("Alpha", "done", "900", true, "Ada"), row("beta", "todo", "50", false, ""), row("Gamma", "doing", "", true, "Bo")];
    const titles = (q: RecordQuery | null) => databaseRows(db, q).map((r) => r.title);
    expect(databaseRows(db, null).length).toBe(3);

    let q = makeRecordQuery();
    q.filters = [makeQueryFilter(budget.id, "greater", "100")];
    expect(titles(q)).toEqual(["Alpha"]);
    q.filters = [makeQueryFilter(approved.id, "isEmpty")];
    expect(titles(q)).toEqual(["beta"]);
    q.filters = [makeQueryFilter("status", "equals", "done"), makeQueryFilter("title", "contains", "gam")];
    expect(titles(q)).toEqual([]);
    q.matchAll = false;
    expect(new Set(titles(q))).toEqual(new Set(["Alpha", "Gamma"]));

    q = makeRecordQuery();
    q.sort = budget.id;
    expect(titles(q)).toEqual(["beta", "Alpha", "Gamma"]);
    q.descending = true;
    expect(titles(q)).toEqual(["Alpha", "beta", "Gamma"]);
    q.sort = "title"; q.descending = false;
    expect(titles(q)).toEqual(["Alpha", "beta", "Gamma"]);
    q.sort = "status";
    expect(titles(q)).toEqual(["beta", "Gamma", "Alpha"]);
    delete q.sort; q.search = "bo";
    expect(titles(q)).toEqual(["Gamma"]);

    const byLead = databaseGroups(db, db.records, lead.id);
    expect(byLead.map((g) => g.title)).toEqual(["Ada", "Bo", "No Lead"]);
    expect(byLead[byLead.length - 1].rows.map((r) => r.title)).toEqual(["beta"]);
    expect(databaseGroups(db, db.records, approved.id).map((g) => g.rows.length)).toEqual([2, 1]);
    expect(databaseGroups(db, db.records, null).length).toBe(TASK_STATUSES.length);
    expect(databaseGroups(db, db.records, null).map((g) => g.title)).toEqual(TASK_STATUSES.map(statusTitle));

    // saved with the database, and old saves without a query still load
    db.query = q;
    const w = makeWorkspace();
    w.databases = [db];
    expect(decodeWorkspace(encodeWorkspace(w)).databases[0].query).toEqual(q);
    delete db.query;
    expect(decodeWorkspace(encodeWorkspace(w)).databases[0].query).toBeUndefined();
    expect(recordValue(db.records[0], budget)).toBe("900");
    expect(newId()).toHaveLength(36);
  });
});
