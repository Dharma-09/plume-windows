import { describe, expect, it } from "vitest";
import { WorkspaceDecodeError, decodeNoteVersions, decodeWorkspace, encodeNoteVersions, encodeWorkspace, makeNote, makeWorkspace, workspaceToJSON } from "../index";

// A workspace.json the way the Mac writes it (JSONEncoder: prettyPrinted + sortedKeys, ISO-8601 with fractions),
// plus the things older versions and other writers produce: lowercase ids, dates without fractions, missing fields.
const MAC_JSON = `{
  "databases" : [
    {
      "fields" : [
        {
          "id" : "11111111-AAAA-4BBB-8CCC-000000000001",
          "kind" : "number",
          "name" : "Budget"
        }
      ],
      "id" : "DB000000-0000-4000-8000-000000000001",
      "name" : "Projects",
      "notify" : false,
      "query" : {
        "descending" : true,
        "filters" : [
          {
            "id" : "F1000000-0000-4000-8000-000000000001",
            "op" : "greater",
            "property" : "11111111-AAAA-4BBB-8CCC-000000000001",
            "value" : "100"
          }
        ],
        "group" : "status",
        "matchAll" : true,
        "search" : "",
        "sort" : "title"
      },
      "records" : [
        {
          "id" : "AEC00000-0000-4000-8000-000000000001",
          "start" : "2026-12-16T09:00:00.000Z",
          "status" : "doing",
          "title" : "Launch",
          "values" : {
            "11111111-AAAA-4BBB-8CCC-000000000001" : "170"
          }
        }
      ],
      "view" : "board"
    }
  ],
  "folders" : [
    {
      "icon" : "💼",
      "id" : "F0000000-0000-4000-8000-000000000001",
      "name" : "Work"
    },
    {
      "icon" : "📁",
      "id" : "F0000000-0000-4000-8000-000000000002",
      "name" : "Sub",
      "parent" : "F0000000-0000-4000-8000-000000000001"
    }
  ],
  "notes" : [
    {
      "blocks" : [
        {
          "checked" : true,
          "color" : "red",
          "id" : "B0000000-0000-4000-8000-000000000001",
          "indent" : 1,
          "kind" : "todo",
          "text" : "Call {red:Ada} http:\\/\\/x.io"
        },
        {
          "checked" : false,
          "color" : "",
          "id" : "B0000000-0000-4000-8000-000000000002",
          "indent" : 0,
          "kind" : "task",
          "ref" : "7a000000-0000-4000-8000-000000000001",
          "text" : ""
        },
        {
          "checked" : false,
          "color" : "",
          "databaseView" : "calendar",
          "id" : "B0000000-0000-4000-8000-000000000003",
          "indent" : 0,
          "kind" : "database",
          "ref" : "DB000000-0000-4000-8000-000000000001",
          "text" : ""
        },
        {
          "checked" : false,
          "color" : "",
          "id" : "B0000000-0000-4000-8000-000000000004",
          "indent" : 0,
          "kind" : "event",
          "ref" : "ab12cd34-eventkit:identifier",
          "text" : "Standup"
        },
        {
          "checked" : false,
          "color" : "",
          "id" : "B0000000-0000-4000-8000-000000000005",
          "indent" : 0,
          "kind" : "bookmark",
          "ref" : "https:\\/\\/example.com\\/a",
          "text" : "Example\\nA site\\n"
        }
      ],
      "cover" : "sunset",
      "created" : "2026-12-01T08:00:00.123Z",
      "events" : [
        "ab12cd34-eventkit:identifier"
      ],
      "favorite" : true,
      "folder" : "F0000000-0000-4000-8000-000000000001",
      "font" : "serif",
      "fullWidth" : false,
      "icon" : "⭐️",
      "id" : "A0000000-0000-4000-8000-000000000001",
      "locked" : false,
      "people" : [
        {
          "id" : "contact-1",
          "name" : "Ada"
        }
      ],
      "published" : false,
      "smallText" : true,
      "tags" : [
        "C0000000-0000-4000-8000-000000000001"
      ],
      "title" : "Welcome",
      "updated" : "2026-12-02T08:00:00.000Z"
    }
  ],
  "recent" : [
    "a0000000-0000-4000-8000-000000000001",
    "7A000000-0000-4000-8000-000000000001"
  ],
  "tags" : [
    {
      "color" : "green",
      "id" : "C0000000-0000-4000-8000-000000000001",
      "name" : "Health"
    }
  ],
  "tasks" : [
    {
      "completed" : "2026-12-10T10:00:00.500Z",
      "created" : "2026-12-01T08:00:00.000Z",
      "due" : "2026-12-16T00:00:00.000Z",
      "events" : [],
      "habit" : true,
      "hasTime" : false,
      "id" : "7a000000-0000-4000-8000-000000000001",
      "linkedNotes" : [
        "a0000000-0000-4000-8000-000000000001"
      ],
      "notes" : "",
      "order" : 1766000000.125,
      "people" : [],
      "priority" : 3,
      "remind" : "2026-12-16T08:30:00Z",
      "repeats" : "daily",
      "status" : "done",
      "streak" : 4,
      "subtasks" : [
        {
          "done" : true,
          "id" : "5B000000-0000-4000-8000-000000000001",
          "title" : "Step"
        }
      ],
      "tags" : [
        "C0000000-0000-4000-8000-000000000001"
      ],
      "title" : "Walk"
    }
  ],
  "templates" : [

  ],
  "trash" : [
    {
      "deleted" : "2026-12-05T12:00:00.000Z",
      "note" : {
        "blocks" : [
          {
            "checked" : false,
            "color" : "",
            "id" : "B0000000-0000-4000-8000-000000000009",
            "indent" : 0,
            "kind" : "text",
            "text" : ""
          }
        ],
        "cover" : "",
        "created" : "2026-12-01T08:00:00.000Z",
        "events" : [

        ],
        "favorite" : false,
        "fullWidth" : false,
        "icon" : "📝",
        "id" : "ab000000-0000-4000-8000-000000000009",
        "locked" : false,
        "people" : [

        ],
        "published" : false,
        "smallText" : false,
        "tags" : [

        ],
        "title" : "Gone",
        "updated" : "2026-12-01T08:00:00.000Z",
        "font" : ""
      },
      "with" : "A0000000-0000-4000-8000-000000000001"
    }
  ],
  "version" : 1
}`;

describe("decodeWorkspace", () => {
  const ws = decodeWorkspace(MAC_JSON);

  it("reads a Mac-shaped file", () => {
    expect(ws.version).toBe(1);
    expect(ws.tasks).toHaveLength(1);
    const t = ws.tasks[0];
    expect(t).toMatchObject({ title: "Walk", status: "done", priority: 3, habit: true, streak: 4, repeats: "daily", order: 1766000000.125, hasTime: false });
    expect(t.due).toBe("2026-12-16T00:00:00.000Z");
    expect(t.completed).toBe("2026-12-10T10:00:00.500Z");
    expect(t.subtasks).toEqual([{ id: "5B000000-0000-4000-8000-000000000001", title: "Step", done: true }]);
    const n = ws.notes[0];
    expect(n).toMatchObject({ title: "Welcome", icon: "⭐️", cover: "sunset", font: "serif", smallText: true, favorite: true, fullWidth: false });
    expect(n.people).toEqual([{ id: "contact-1", name: "Ada" }]);
    expect(n.blocks[0]).toMatchObject({ kind: "todo", checked: true, indent: 1, color: "red", text: "Call {red:Ada} http://x.io" });
    expect(n.blocks[2].databaseView).toBe("calendar");
    expect(ws.folders[1].parent).toBe("F0000000-0000-4000-8000-000000000001");
    expect(ws.trash[0].note.title).toBe("Gone");
    expect(ws.trash[0].with).toBe("A0000000-0000-4000-8000-000000000001");
    expect(ws.databases[0].records[0]).toMatchObject({ status: "doing", title: "Launch", start: "2026-12-16T09:00:00.000Z" });
    expect(ws.databases[0].query).toMatchObject({ descending: true, group: "status", sort: "title", matchAll: true });
  });

  it("uppercases ids but leaves event ids, bookmark addresses and contact ids alone", () => {
    expect(ws.tasks[0].id).toBe("7A000000-0000-4000-8000-000000000001");
    expect(ws.tasks[0].linkedNotes).toEqual(["A0000000-0000-4000-8000-000000000001"]);
    expect(ws.recent).toEqual(["A0000000-0000-4000-8000-000000000001", "7A000000-0000-4000-8000-000000000001"]);
    expect(ws.notes[0].blocks[1].ref).toBe("7A000000-0000-4000-8000-000000000001");
    expect(ws.notes[0].blocks[3].ref).toBe("ab12cd34-eventkit:identifier");
    expect(ws.notes[0].blocks[4].ref).toBe("https://example.com/a");
    expect(ws.notes[0].events).toEqual(["ab12cd34-eventkit:identifier"]);
    expect(ws.trash[0].note.id).toBe("AB000000-0000-4000-8000-000000000009");
    expect(ws.databases[0].records[0].values).toEqual({ "11111111-AAAA-4BBB-8CCC-000000000001": "170" });
  });

  it("normalises dates to fractional ISO and fills defaults", () => {
    expect(ws.tasks[0].remind).toBe("2026-12-16T08:30:00.000Z");
    const t = decodeWorkspace(`{"tasks":[{"id":"6F9619FF-8B86-D011-B42D-00C04FC964FF","title":"x"}]}`).tasks[0];
    expect(t).toMatchObject({ notes: "", status: "todo", priority: 0, hasTime: false, repeats: "never", habit: false, streak: 0, subtasks: [], tags: [], events: [],
      linkedNotes: [], people: [], order: 0 });
    expect(t.due).toBeUndefined();
    expect(Date.parse(t.created)).not.toBeNaN();
    const n = decodeWorkspace(`{"notes":[{"id":"6f9619ff-8b86-d011-b42d-00c04fc964ff"}]}`).notes[0];
    expect(n).toMatchObject({ title: "", icon: "📝", cover: "", font: "", locked: false, fullWidth: false, smallText: false, favorite: false, published: false });
    expect(n.id).toBe("6F9619FF-8B86-D011-B42D-00C04FC964FF");
    expect(n.blocks).toHaveLength(1);
    expect(n.blocks[0]).toMatchObject({ kind: "text", text: "", checked: false, indent: 0, color: "" });
    const empty = decodeWorkspace("{}");
    expect(empty).toEqual({ version: 1, tasks: [], notes: [], folders: [], tags: [], recent: [], databases: [], trash: [], templates: [] });
  });

  it("is tolerant of unknown kinds and strict about essentials", () => {
    const b = decodeWorkspace(`{"notes":[{"id":"${"A".repeat(8)}-0000-4000-8000-000000000001","blocks":[{"id":"B1","kind":"hologram","text":"x"}]}]}`).notes[0].blocks[0];
    expect(b.kind).toBe("text");
    expect(() => decodeWorkspace("not json")).toThrow(WorkspaceDecodeError);
    expect(() => decodeWorkspace(`{"tasks":[{"title":"no id"}]}`)).toThrow(WorkspaceDecodeError);
    expect(() => decodeWorkspace(`{"tasks":[{"id":"6F9619FF-8B86-D011-B42D-00C04FC964FF","title":"x","due":"yesterday"}]}`)).toThrow(/Not a date/);
    expect(() => decodeWorkspace("[]")).toThrow(WorkspaceDecodeError);
  });
});

describe("encodeWorkspace", () => {
  it("writes the Mac's layout: sorted keys, `\"key\" : value`, escaped slashes, no nulls", () => {
    const text = encodeWorkspace(decodeWorkspace(MAC_JSON));
    const lines = text.split("\n");
    expect(lines[0]).toBe("{");
    expect(lines[1]).toBe('  "databases" : [');
    expect(text).toContain('"ref" : "https:\\/\\/example.com\\/a"');
    expect(text).not.toContain("null");
    expect(text).toContain('"templates" : [\n\n  ]');
    // keys sorted at the top level
    const top = text.split("\n").filter((l) => /^ {2}"/.test(l)).map((l) => /"(\w+)"/.exec(l)![1]);
    expect(top).toEqual([...top].sort());
    expect(top).toEqual(["databases", "folders", "notes", "recent", "tags", "tasks", "templates", "trash", "version"]);
  });

  it("round-trips exactly, and a Mac-shaped file survives unchanged except for normalised ids and dates", () => {
    const once = encodeWorkspace(decodeWorkspace(MAC_JSON));
    expect(encodeWorkspace(decodeWorkspace(once))).toBe(once);
    expect(decodeWorkspace(once)).toEqual(decodeWorkspace(MAC_JSON));
    // everything the file said is still there (compare as data, with ids uppercased by hand)
    const original = JSON.parse(MAC_JSON.replace(/7a000000-/g, "7A000000-").replace(/a0000000-0000-4000-8000-000000000001/g, "A0000000-0000-4000-8000-000000000001").replace(/ab000000/g, "AB000000").replace("T08:30:00Z", "T08:30:00.000Z"));
    expect(JSON.parse(once)).toEqual(original);
  });

  it("omits unset optionals, keeps empty ones", () => {
    const ws = makeWorkspace();
    ws.notes = [makeNote("Plain")];
    const json = workspaceToJSON(ws) as { notes: Record<string, unknown>[] };
    expect(Object.keys(json.notes[0]).sort()).toEqual(["blocks", "cover", "created", "events", "favorite", "font", "fullWidth", "icon", "id", "locked", "people", "published", "smallText", "tags", "title", "updated"]);
    expect(Object.keys((json.notes[0].blocks as Record<string, unknown>[])[0]).sort()).toEqual(["checked", "color", "id", "indent", "kind", "text"]);
  });

  it("page-history files use dates without fractions", () => {
    const note = makeNote("Draft");
    const text = encodeNoteVersions([{ note, saved: "2026-12-16T14:30:00.000Z" }, { note, saved: "2026-12-17T14:30:00.000Z" }]);
    expect(text).toContain('"saved" : "2026-12-16T14:30:00Z"');
    const back = decodeNoteVersions(text);
    expect(back.map((v) => v.saved)).toEqual(["2026-12-17T14:30:00.000Z", "2026-12-16T14:30:00.000Z"]);
    expect(decodeNoteVersions("garbage")).toEqual([]);
  });
});
