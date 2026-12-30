import { describe, expect, it } from "vitest";
import {
  attachmentFileName, attachmentRefs, backlinks, decodeWorkspace, duplicateBlocks, hiddenBlocks, indentBlocks, inlineSpans, insertImage, makeBlock,
  makeNote, makeWorkspace, moveBlock, moveBlocks, newId, numberAt, orderedIds, removeBlocks, searchWorkspace, shiftBlocks, splitBlock, turnBlocks,
  type Block, type BlockKind,
} from "../index";

describe("note editing", () => {
  it("pickedBlocksRemoveDuplicateShiftIndent", () => {
    const note = makeNote("");
    note.blocks = ["a", "b", "c", "d"].map((t) => makeBlock("text", t));
    const ids = note.blocks.map((b) => b.id);
    const copies = duplicateBlocks(note, [ids[1], ids[2]]);
    expect(note.blocks.map((b) => b.text)).toEqual(["a", "b", "c", "b", "c", "d"]);
    expect(copies.length).toBe(2);
    expect(ids.includes(copies[0])).toBe(false);
    removeBlocks(note, new Set(copies));
    expect(note.blocks.map((b) => b.id)).toEqual(ids);
    expect(shiftBlocks(note, [ids[1], ids[2]], -1)).toBe(true);
    expect(note.blocks.map((b) => b.text)).toEqual(["b", "c", "a", "d"]);
    expect(shiftBlocks(note, [ids[1]], -1)).toBe(false);
    expect(shiftBlocks(note, [ids[1], ids[2]], 1)).toBe(true);
    expect(note.blocks.map((b) => b.text)).toEqual(["a", "b", "c", "d"]);
    indentBlocks(note, [ids[0], ids[1], ids[2]], 1);
    // the first block cannot nest; each other one at most one level under the block above
    expect(note.blocks.map((b) => b.indent)).toEqual([0, 1, 1, 0]);
    indentBlocks(note, [ids[2]], 1);
    expect(note.blocks[2].indent).toBe(2);
    const land = removeBlocks(note, new Set(ids));
    expect(note.blocks.length).toBe(1);
    expect(land).toBe(note.blocks[0].id);
    expect(orderedIds(note, [note.blocks[0].id, "x"])).toEqual([note.blocks[0].id]);
  });

  it("toggleFoldsDeeperBlocksAndReturnNests", () => {
    const note = makeNote("");
    const toggle = makeBlock("toggle", "More");
    note.blocks = [toggle];
    const inside = splitBlock(note, toggle.id, { location: 4, length: 0 })!;
    expect(inside).toBeTruthy();
    expect(note.blocks[1].id).toBe(inside);
    expect(note.blocks[1].indent).toBe(1);
    expect(note.blocks[1].kind).toBe("text");
    note.blocks.push(makeBlock("text", "after"));
    note.blocks[0].checked = true;
    expect(hiddenBlocks(note)).toEqual(new Set([inside]));
    // an empty nested list item steps out a level before it leaves the list
    const item = makeBlock("bullet");
    item.indent = 1;
    note.blocks = [makeBlock("bullet", "x"), item];
    const out = splitBlock(note, item.id, { location: 0, length: 0 });
    expect(out).toBe(item.id);
    expect(note.blocks[1].indent).toBe(0);
    expect(note.blocks[1].kind).toBe("bullet");
  });

  it("pastedMarkdownBecomesBlocks", () => {
    const note = makeNote("");
    note.blocks = [makeBlock("text", "")];
    const first = note.blocks[0].id;
    splitBlock(note, first, { location: 0, length: 0 }, ["Intro", "# Title", "- [x] done", "  - nested", "3. third", "plain"]);
    expect(note.blocks.map((b) => b.kind)).toEqual(["text", "heading1", "todo", "bullet", "numbered", "text"]);
    expect(note.blocks.map((b) => b.text)).toEqual(["Intro", "Title", "done", "nested", "third", "plain"]);
    expect(note.blocks[2].checked).toBe(true);
    expect(note.blocks[3].indent).toBe(1);
  });

  it("numbersCountSiblingsAtTheirDepth", () => {
    const note = makeNote("");
    const nested = makeBlock("numbered", "1.1");
    nested.indent = 1;
    note.blocks = [makeBlock("numbered", "1"), nested, makeBlock("numbered", "2"), makeBlock("text"), makeBlock("numbered", "again")];
    expect([0, 1, 2, 3, 4].map((i) => numberAt(note, i))).toEqual([1, 1, 2, 0, 1]);
  });

  it("splitPasteMoveAndExitList", () => {
    const note = makeNote("");
    note.blocks = [makeBlock("todo", "a🍎tail")];
    note.blocks[0].checked = true;
    const first = note.blocks[0].id;
    const last = splitBlock(note, first, { location: 1, length: 2 }, ["b", "", "c"])!;
    expect(last).toBeTruthy();
    expect(note.blocks.map((b) => b.text)).toEqual(["ab", "", "ctail"]);
    expect(note.blocks.map((b) => b.checked)).toEqual([true, false, false]);
    expect(note.blocks.every((b) => b.kind === "todo")).toBe(true);
    const middle = note.blocks[1].id;
    expect(splitBlock(note, middle, { location: 0, length: 0 })).toBe(middle);
    expect(note.blocks[1].kind).toBe("text");
    expect(moveBlock(note, last, first)).toBe(true);
    expect(note.blocks.map((b) => b.id)).toEqual([last, first, middle]);
    expect(moveBlock(note, last, null)).toBe(true);
    expect(note.blocks.map((b) => b.id)).toEqual([first, middle, last]);
    expect(moveBlock(note, first, newId())).toBe(false);
    expect(splitBlock(note, first, { location: 8, length: 0 })).toBeNull();
    // a selection through the middle of the apple is not a place to split
    note.blocks = [makeBlock("text", "a🍎b")];
    expect(splitBlock(note, note.blocks[0].id, { location: 2, length: 0 })).toBeNull();
  });

  it("moveBlocks keeps page order and lands before the target", () => {
    const note = makeNote("");
    note.blocks = ["a", "b", "c", "d"].map((t) => makeBlock("text", t));
    const [a, b, c, d] = note.blocks.map((x) => x.id);
    expect(moveBlocks(note, [c, a], d)).toBe(true);
    expect(note.blocks.map((x) => x.text)).toEqual(["b", "a", "c", "d"]);
    expect(moveBlocks(note, [a], a)).toBe(false);
    expect(moveBlocks(note, [], null)).toBe(false);
    expect(moveBlocks(note, new Set([b]), null)).toBe(true);
    expect(note.blocks.map((x) => x.text)).toEqual(["a", "c", "d", "b"]);
  });

  it("turnBlocks keeps words and resets ticks", () => {
    const note = makeNote("");
    const todo = makeBlock("todo", "x"); todo.checked = true;
    const h = makeBlock("heading1", "H"); h.checked = true;
    const img = makeBlock("image", "", "ref");
    note.blocks = [todo, h, img];
    turnBlocks(note, note.blocks.map((b) => b.id), "bullet");
    expect(note.blocks.map((b) => b.kind)).toEqual(["bullet", "bullet", "image"]);
    expect(note.blocks.map((b) => b.checked)).toEqual([false, false, false]);
  });

  it("attachmentsMoveWithWorkspaceAndStayOutOfSearch", () => {
    const ws = makeWorkspace();
    const note = makeNote("First");
    const ref = newId();
    const tail = insertImage(note, ref, note.blocks[0].id);
    expect(note.blocks[note.blocks.length - 1].id).toBe(tail);
    expect(note.blocks[0].kind).toBe("image");
    note.blocks[0].text = "Cover illustration";
    const link = makeNote("Second");
    link.blocks = [makeBlock("note", "", note.id)];
    ws.notes = [note, link];
    expect(backlinks(ws, note.id).map((n) => n.id)).toEqual([link.id]);
    expect(searchWorkspace(ws, "illustration").notes.length).toBe(1);
    expect(searchWorkspace(ws, ref).notes.length).toBe(0);
    expect(attachmentRefs(ws)).toEqual([ref]);
    expect(attachmentFileName(ref)).toBe(`${ref}.png`);
    expect(attachmentFileName("../../private")).toBeNull();
  });

  it("insertImage splits the paragraph at the caret", () => {
    const note = makeNote("");
    note.blocks = [makeBlock("bullet", "abcdef")];
    const id = note.blocks[0].id;
    const tail = insertImage(note, "R", id, { location: 3, length: 0 });
    expect(note.blocks.map((b) => [b.kind, b.text])).toEqual([["bullet", "abc"], ["image", ""], ["text", "def"]]);
    expect(note.blocks[2].id).toBe(tail);
    const n2 = makeNote("");
    n2.blocks = [makeBlock("bullet", "abc")];
    const t2 = insertImage(n2, "R", n2.blocks[0].id, { location: 0, length: 0 });
    expect(n2.blocks.map((b) => b.kind)).toEqual(["image", "bullet"]);
    expect(n2.blocks[1].id).toBe(t2);
    // the note's own id puts the image first
    const n3 = makeNote("");
    insertImage(n3, "R", n3.id);
    expect(n3.blocks.map((b: Block) => b.kind as BlockKind)).toEqual(["image", "text"]);
  });

  it("inlineMarkdownSpans", () => {
    const text = "a **bold** *it* `co*de*` ~~gone~~ [site](https://x.io) https://y.io.";
    const styles = inlineSpans(text).map((s) => s.style);
    const has = (k: string, url?: string) => styles.some((s) => s.kind === k && (url === undefined || (s.kind === "link" && s.url === url)));
    expect(has("bold") && has("italic") && has("code") && has("strike")).toBe(true);
    expect(has("link", "https://x.io") && has("link", "https://y.io")).toBe(true);
    // nothing inside code is styled: one italic only, from *it*
    expect(styles.filter((s) => s.kind === "italic").length).toBe(1);
    expect(inlineSpans("2 * 3 * 4")).toEqual([]);
  });

  it("oldBlocksDecodeWithoutIndentOrColor", () => {
    const ws = decodeWorkspace(`{"notes":[{"id":"${newId()}","title":"n","blocks":[{"id":"${newId()}","kind":"bullet","text":"x","checked":false}]}]}`);
    const b = ws.notes[0].blocks[0];
    expect(b.indent).toBe(0);
    expect(b.color).toBe("");
    expect(b.kind).toBe("bullet");
  });
});
