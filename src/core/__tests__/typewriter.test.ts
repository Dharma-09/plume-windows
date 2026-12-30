import { describe, expect, it } from "vitest";
import {
  makeBlock, makeNote, typewriterApply, typewriterEarlier, typewriterEditableStart, typewriterReplace, typewriterSheet, typewriterSheets, typewriterTear,
  typewriterText,
} from "../index";

describe("Typewriter", () => {
  it("typewriterEditsOnlyTheTrailingPlainText", () => {
    const blocks = [makeBlock("heading1", "Plan"), makeBlock("bullet", "one"), makeBlock("text", "First"), makeBlock("text", "Second")];
    expect(typewriterEditableStart(blocks)).toBe(2);
    expect(typewriterText(blocks)).toBe("First\nSecond");
    expect(typewriterEarlier(blocks)).toBe("PLAN\n- one");
  });

  it("typewriterKeepsBlockIDsAndAddsParagraphs", () => {
    const blocks = [makeBlock("quote", "q"), makeBlock("text", "a"), makeBlock("text", "b")];
    const out = typewriterApply("a!\nb\nc", blocks);
    expect(out.length).toBe(4);
    expect(out[0]).toEqual(blocks[0]);
    expect(out[1].id).toBe(blocks[1].id);
    expect(out[1].text).toBe("a!");
    expect(out[2].id).toBe(blocks[2].id);
    expect(out[3].kind).toBe("text");
    expect(out[3].text).toBe("c");
    expect(typewriterText(out)).toBe("a!\nb\nc");
    expect(blocks[1].text).toBe("a"); // the input is not changed
  });

  it("typewriterOnRichEndingStartsANewParagraph", () => {
    const blocks = [makeBlock("text", "kept"), makeBlock("todo", "task")];
    expect(typewriterText(blocks)).toBe("");
    const out = typewriterApply("typed", blocks);
    expect(out.map((b) => b.kind)).toEqual(["text", "todo", "text"]);
    expect(out[out.length - 1].text).toBe("typed");
  });

  it("typewriterOnEmptyNote", () => {
    const note = makeNote("");
    expect(typewriterText(note.blocks)).toBe("");
    expect(typewriterApply("", note.blocks).length).toBe(1);
    const coloured = makeBlock("text", "red");
    coloured.color = "red";
    expect(typewriterEditableStart([coloured])).toBe(1);
  });

  it("sheets are torn off with a divider and can be edited", () => {
    let blocks = [makeBlock("text", "one"), makeBlock("text", "two"), makeBlock("text", "")];
    blocks = typewriterTear(blocks);
    expect(blocks.map((b) => b.kind)).toEqual(["text", "text", "divider", "text"]);
    blocks = typewriterApply("three", blocks);
    expect(typewriterSheet(blocks)).toEqual({ number: 2, earlier: "" });
    const sheets = typewriterSheets(blocks);
    expect(sheets.length).toBe(1);
    expect(sheets[0].text).toBe("one\ntwo");
    expect(sheets[0].editable).toBe(true);
    expect(sheets[0].words).toBe(2);
    const edited = typewriterReplace(sheets[0], "uno\ndos\ntres", blocks);
    expect(edited.map((b) => b.text)).toEqual(["uno", "dos", "tres", "", "three"]);
    expect(edited[0].id).toBe(blocks[0].id);
    expect(typewriterTear([makeBlock("divider", "")]).map((b) => b.kind)).toEqual(["divider", "text"]);
  });
});
