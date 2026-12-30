import { beforeAll, describe, expect, it } from "vitest";
import {
  QUESTION_LEADS, dayDetail, dayTitle, decodeGalleryList, decodeGalleryTemplate, dueText, extractJsonObject, galleryBuiltIn, galleryPages, getNote, looksLikeQuestion,
  makeDraft, minutesText, parseQuickAdd, repeatText, searchWorkspace, smartDraftFromModel, smartExtractPrompt, smartRules, smartUnderstand, soon, spanText, whenText,
  makeNote, makeBlock, makeTask, makeWorkspace, notePlainText, sortTasks, starterWorkspace, upcoming, itemsInFolder, itemsTagged, deleteFolder, deleteTag, touchRecent,
  habitsToday, makeFolder, makeTag, taskProgress, toggleTask, localISO,
} from "../index";
import { parts, pinLocale } from "./helpers";

beforeAll(pinLocale);
const now = new Date(2026, 11, 16, 10, 20);

describe("format", () => {
  it("day titles and details", () => {
    expect(dayTitle(new Date(2026, 11, 16), now)).toBe("Today");
    expect(dayTitle(new Date(2026, 11, 17), now)).toBe("Tomorrow");
    expect(dayTitle(new Date(2026, 11, 15), now)).toBe("Yesterday");
    expect(dayTitle(new Date(2026, 11, 18), now)).toBe("Friday");
    expect(dayTitle(new Date(2026, 11, 28), now)).toBe("Mon, Dec 28");
    expect(dayDetail(new Date(2026, 11, 16), now)).toBe("Wednesday, December 16");
    expect(dayDetail(new Date(2026, 11, 19), now)).toBe("December 19");
    expect(dayDetail(new Date(2026, 11, 28), now)).toBe("");
  });
  it("spans, soon, when, due, repeats, minutes", () => {
    const day = new Date(2026, 11, 16);
    expect(spanText({ allDay: true, start: day, end: day }, day)).toBe("All day");
    expect(spanText({ allDay: false, start: new Date(2026, 11, 16, 9, 30), end: new Date(2026, 11, 16, 10) }, day)).toBe("9:30 AM – 10:00 AM");
    expect(spanText({ allDay: false, start: new Date(2026, 11, 16, 22), end: new Date(2026, 11, 17, 2) }, day)).toBe("From 10:00 PM");
    expect(spanText({ allDay: false, start: new Date(2026, 11, 15, 22), end: new Date(2026, 11, 16, 2) }, day)).toBe("Until 2:00 AM");
    expect(soon(new Date(2026, 11, 16, 10, 32, 30), now)).toBe("in 12 min");
    expect(soon(now, now)).toBe("now");
    expect(soon(new Date(2026, 11, 16, 11, 30), now)).toBeNull();
    const d = parseQuickAdd("Lunch with Sam Fri 1pm", now);
    expect(whenText(d, now)).toBe("Fri, Dec 18 · 1:00 PM – 2:00 PM (1 h)");
    expect(whenText(parseQuickAdd("Plan tomorrow 2pm for 90 min", now), now)).toBe("Tomorrow · 2:00 PM – 3:30 PM (1 h 30 min)");
    expect(whenText(makeDraft("x", { isReminder: true }), now)).toBe("No due date");
    expect(dueText(new Date(2026, 11, 17, 15), true, now)).toBe("Tomorrow, 3:00 PM");
    expect(dueText(new Date(2026, 11, 20), false, now)).toBe("Sun, Dec 20");
    expect(repeatText("weekdays")).toBe("Every weekday");
    expect([minutesText(1440 * 2), minutesText(120), minutesText(45)]).toEqual(["2 d", "2 h", "45 min"]);
  });
});

describe("smart", () => {
  it("questions versus plans", () => {
    expect(QUESTION_LEADS).toContain("what");
    expect(looksLikeQuestion("What is on tomorrow")).toBe(true);
    expect(looksLikeQuestion("Lunch tomorrow?")).toBe(true);
    expect(looksLikeQuestion("lunch with Sam tomorrow")).toBe(false);
    expect(smartUnderstand("when am I free", 60, now)).toEqual({ kind: "question" });
    const u = smartUnderstand("I have a meeting tomorrow with Jam at 3", 60, now);
    expect(u.kind).toBe("add");
    expect(u.kind === "add" && u.draft.title).toBe("Meeting with Jam");
    expect(smartRules("remind me to stretch", 60, now)?.isReminder).toBe(true);
    expect(smartRules("random words", 60, now)).toBeNull();
  });
  it("model replies", () => {
    expect(extractJsonObject('Sure! {"kind":"none"} bye')).toEqual({ kind: "none" });
    expect(extractJsonObject("no json")).toBeNull();
    expect(smartDraftFromModel('{"kind":"none"}', "hi", 60, now)).toBeNull();
    const d = smartDraftFromModel('{"kind":"event","title":"Interview","start":"2026-12-23T15:00:00","end":null,"allDay":false,"location":"Zoom","alertMinutes":10}',
      "interview dec 23 at 3pm", 45, now)!;
    expect(d.title).toBe("Interview");
    expect(parts(d.start)).toBe("12-23 15:00");
    expect(parts(d.end)).toBe("12-23 15:45");
    expect(d.location).toBe("Zoom");
    expect(d.alertMinutes).toBe(10);
    // a model that slips into the past is corrected to the parser's reading
    const past = smartDraftFromModel('{"kind":"event","title":"Lunch","start":"2026-12-10T12:00:00"}', "Lunch tomorrow 12pm", 60, now)!;
    expect(parts(past.start)).toBe("12-17 12:00");
    const prompt = smartExtractPrompt(now);
    expect(prompt).toContain("Reply with JSON only");
    expect(prompt).toContain("(Wednesday)");
    expect(localISO(now)).toMatch(/^2026-12-16T10:20:00[+-]\d\d:\d\d$/);
  });
});

describe("gallery", () => {
  it("decodes the server's JSON with defaults", () => {
    const list = decodeGalleryList({ categories: ["Work"], templates: [{ slug: "a", title: "A" }] });
    expect(list.templates[0]).toEqual({ slug: "a", title: "A", icon: "📄", category: "Other", summary: "", featured: false, outline: [] });
    const t = decodeGalleryTemplate({ slug: "s", title: "T", page: { title: "P", blocks: [{ kind: "text", text: "x" }], children: [{ title: "C", blocks: [] }] } });
    expect(t.page.children?.[0].title).toBe("C");
    expect(() => decodeGalleryTemplate({ title: "no slug" })).toThrow();
  });
  it("pages from a template: children linked by page blocks, unknown kinds become text, {{today}} filled", () => {
    const pages = galleryPages({
      title: "Plan {{today}}", icon: "🎯",
      blocks: [{ kind: "heading1", text: "Hi" }, { kind: "hologram", text: "x {{today}}", indent: 9, checked: true, color: "red" }],
      children: [{ title: "Sub", blocks: [] }],
    }, "P-ID", "F-ID", now);
    expect(pages.map((p) => p.title)).toEqual(["Plan Wednesday, December 16", "Sub"]);
    expect(pages[0].icon).toBe("🎯");
    expect(pages[0].parent).toBe("P-ID");
    expect(pages[0].folder).toBe("F-ID");
    expect(pages[0].blocks.map((b) => b.kind)).toEqual(["heading1", "text", "page"]);
    expect(pages[0].blocks[1]).toMatchObject({ text: "x Wednesday, December 16", indent: 6, checked: true, color: "red" });
    expect(pages[0].blocks[2]).toMatchObject({ text: "Sub", ref: pages[1].id });
    expect(pages[1].parent).toBe(pages[0].id);
    expect(pages[1].blocks).toHaveLength(1);
  });
  it("built-in templates", () => {
    const all = galleryBuiltIn(now);
    expect(all.map((x) => x.item.slug)).toEqual(["builtin-meeting", "builtin-journal", "builtin-project", "builtin-weekly", "builtin-reading", "builtin-todo"]);
    expect(all[0].item).toMatchObject({ title: "Meeting notes", icon: "🗣️", category: "Basics", summary: "A starting point that comes with Plume." });
    expect(all[0].item.outline).toEqual(["Wednesday, December 16", "Attendees", "Agenda", "Notes", "Action items"]);
    expect(all[0].page.blocks[0]).toEqual({ kind: "callout", text: "Wednesday, December 16" });
    expect(all[5].page.blocks).toEqual([{ kind: "todo" }, { kind: "todo" }, { kind: "todo" }]);
  });
});

describe("workspace queries", () => {
  it("search, sort, upcoming, folders, tags, recent, habits", () => {
    const ws = starterWorkspace(now);
    expect(ws.tasks.map((t) => t.title)).toEqual(["Plan the week", "Walk for 30 minutes", "Read something new"]);
    expect(ws.tasks[0]).toMatchObject({ priority: 3 });
    expect(searchWorkspace(ws, "  CALENDAR ").tasks.map((t) => t.title)).toEqual(["Plan the week"]); // from a subtask
    expect(searchWorkspace(ws, "calendar").notes.length).toBe(1);
    expect(searchWorkspace(ws, "plan the Wéek").tasks.length).toBe(1); // accent-insensitive
    expect(searchWorkspace(ws, "  ")).toEqual({ tasks: [], notes: [] });
    expect(notePlainText(ws.notes[0]).split("\n")[0]).toBe("Welcome to Plume");
    expect(upcoming(ws, 14, now).map((u) => [parts(u.day), u.tasks.map((t) => t.title)])).toEqual([["12-16 00:00", ["Plan the week", "Walk for 30 minutes"]]]);
    expect(habitsToday(ws, now).map((t) => t.title)).toEqual(["Walk for 30 minutes"]);
    expect(taskProgress(ws.tasks[0])).toEqual({ done: 0, total: 2 });
    const work = ws.folders[0], health = ws.tags[0];
    expect(itemsInFolder(ws, work.id).tasks.map((t) => t.title)).toEqual(["Plan the week"]);
    expect(itemsTagged(ws, health.id).tasks.map((t) => t.title)).toEqual(["Walk for 30 minutes"]);
    deleteTag(ws, health.id);
    expect(ws.tasks[1].tags).toEqual([]);
    deleteFolder(ws, work.id);
    expect(ws.tasks[0].folder).toBeUndefined();
    expect(ws.folders.map((f) => f.name)).toEqual(["Personal"]);
    for (let i = 0; i < 15; i++) touchRecent(ws, `R${i}`);
    touchRecent(ws, "R3");
    expect(ws.recent.length).toBe(12);
    expect(ws.recent[0]).toBe("R3");
    expect(getNote(ws, ws.notes[0].id)).toBe(ws.notes[0]);
  });
  it("sorting: open first, then due, priority and creation order", () => {
    const a = makeTask("a"), b = makeTask("b", new Date(2026, 11, 20)), c = makeTask("c", new Date(2026, 11, 18)), d = makeTask("d");
    d.priority = 4;
    const done = makeTask("done", new Date(2026, 11, 1));
    done.status = "done";
    expect(sortTasks([done, a, b, c, d]).map((t) => t.title)).toEqual(["c", "b", "d", "a", "done"]);
    const ws = makeWorkspace();
    ws.tasks = [makeTask("x")];
    expect(toggleTask(ws, "missing")).toBeUndefined();
    expect(toggleTask(ws, ws.tasks[0].id, now)?.status).toBe("done");
    expect(toggleTask(ws, ws.tasks[0].id, now)?.completed).toBeUndefined();
    const n = makeNote("n");
    n.blocks = [makeBlock("text", "{red:hi}")];
    expect(notePlainText(n)).toBe("n\nhi");
    expect(makeFolder("F", "x", "P").parent).toBe("P");
    expect(makeTag("T").color).toBe("blue");
  });
});
