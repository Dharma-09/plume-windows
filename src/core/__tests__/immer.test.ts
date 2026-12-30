import { describe, expect, it } from "vitest";
import { produce } from "immer";
import {
  deepClone, duplicateNote, getNote, insertImage, makeBlock, makeNote, makeTask, makeWorkspace, newId, relabelLinks, removeNote, restoreNote, splitBlock,
  toggleTask, trashNote, indentBlocks, moveBlocks, replaceAllInNote, touchRecent, deleteTag, mergeWorkspace,
} from "../index";

// The UI store runs these on an immer draft; they must work there and leave the original untouched.
describe("on an immer draft", () => {
  const base = makeWorkspace();
  const a = makeNote("A"), b = makeNote("B");
  b.parent = a.id;
  a.blocks = [makeBlock("todo", "cat one"), makeBlock("text", "cat two")];
  base.notes = [a, b];
  const t = makeTask("Walk", new Date(2026, 11, 14));
  t.repeats = "daily"; t.habit = true; t.tags = [newId()];
  base.tasks = [t];
  Object.freeze(base); // produce() freezes deeply anyway; start from a frozen copy to prove nothing mutates the input
  const frozen = produce(base, () => undefined);

  it("toggles, splits, trashes, restores and duplicates without touching the original", () => {
    const out = produce(frozen, (ws) => {
      expect(toggleTask(ws, t.id, new Date(2026, 11, 14, 8))?.streak).toBe(1);
      const first = ws.notes[0];
      expect(splitBlock(first, first.blocks[0].id, { location: 3, length: 0 })).not.toBeNull();
      indentBlocks(first, [first.blocks[1].id], 1);
      moveBlocks(first, [first.blocks[0].id], null);
      expect(replaceAllInNote(first, "cat", "dog")).toBe(2);
      insertImage(first, "REF", first.blocks[0].id);
      relabelLinks(ws, a.id, "Renamed");
      touchRecent(ws, a.id);
      trashNote(ws, a.id);
      expect(ws.notes).toHaveLength(0);
      expect(ws.trash).toHaveLength(2);
      restoreNote(ws, a.id);
      expect(ws.notes.map((n) => n.title).sort()).toEqual(["A", "B"]);
      const copy = duplicateNote(ws, a.id)!;
      expect(copy.title).toBe("A (copy)");
      removeNote(ws, a.id);
      deleteTag(ws, ws.tasks[0].tags[0]);
    });
    expect(base.tasks[0].streak).toBe(0);
    expect(base.notes[0].blocks.map((x) => x.text)).toEqual(["cat one", "cat two"]);
    expect(out.tasks[0].tags).toEqual([]);
    expect(getNote(out, b.id)?.parent).toBeUndefined();
    expect(JSON.stringify(deepClone(out))).toBe(JSON.stringify(out));
  });

  it("merges results of two drafts", () => {
    const mine = produce(frozen, (ws) => { ws.tasks[0].title = "Mine"; });
    const theirs = produce(frozen, (ws) => { ws.notes[0].title = "Theirs"; });
    const merged = mergeWorkspace(frozen, mine, theirs);
    expect(merged.tasks[0].title).toBe("Mine");
    expect(merged.notes[0].title).toBe("Theirs");
  });
});
