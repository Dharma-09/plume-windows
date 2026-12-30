import { describe, expect, it } from "vitest";
import { deepClone, makeDatabase, makeNote, makeTask, makeWorkspace, mergeWorkspace, mergeItems, newId } from "../index";

describe("Merge", () => {
  it("mergeKeepsBothDevicesEdits", () => {
    const base = makeWorkspace();
    base.tasks = [makeTask("Buy milk"), makeTask("Call the bank")];
    base.notes = [makeNote("Ideas")];
    const mac = deepClone(base), phone = deepClone(base);
    mac.tasks[0].title = "Buy oat milk";
    mac.notes.push(makeNote("From the Mac"));
    phone.tasks[1].status = "done";
    phone.tasks.push(makeTask("From the iPhone"));
    phone.databases.push(makeDatabase("Reading list"));
    const merged = mergeWorkspace(base, phone, mac);
    expect(merged.tasks.map((t) => t.title)).toEqual(["Buy oat milk", "Call the bank", "From the iPhone"]);
    expect(merged.tasks[1].status).toBe("done");
    expect(merged.notes.map((n) => n.title)).toEqual(["Ideas", "From the Mac"]);
    expect(merged.databases.map((d) => d.name)).toEqual(["Reading list"]);
  });

  it("mergeDeleteAndEditKeepsTheEdit", () => {
    const base = makeWorkspace();
    base.tasks = [makeTask("Old")];
    const mac = deepClone(base), phone = deepClone(base);
    mac.tasks = [];
    phone.tasks[0].title = "Old, but edited";
    expect(mergeWorkspace(base, phone, mac).tasks.map((t) => t.title)).toEqual(["Old, but edited"]);
    expect(mergeWorkspace(base, base, mac).tasks).toEqual([]);
  });

  it("a restored page does not show twice, and recent merges ours first", () => {
    const base = makeWorkspace();
    const page = makeNote("Page");
    base.trash = [{ note: page, deleted: new Date().toISOString() }];
    base.recent = ["A", "B"];
    const mine = deepClone(base), theirs = deepClone(base);
    mine.trash = []; mine.notes = [page]; // restored here
    mine.recent = ["C", "A"];
    theirs.recent = ["B", "A", "D"];
    const merged = mergeWorkspace(base, mine, theirs);
    expect(merged.notes.map((n) => n.title)).toEqual(["Page"]);
    expect(merged.trash).toEqual([]);
    expect(merged.recent).toEqual(["C", "A", "B", "D"]);
  });

  it("mergeItems keeps the order of theirs, then ours that they lack", () => {
    const a = { id: newId(), v: 1 }, b = { id: newId(), v: 1 }, c = { id: newId(), v: 1 };
    expect(mergeItems([a], [a, b], [a, c]).map((x) => x.id)).toEqual([a.id, c.id, b.id]);
  });
});
