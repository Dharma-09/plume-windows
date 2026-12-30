import { beforeAll, describe, expect, it } from "vitest";
import {
  TableGrid, ancestorsOf, applyNoteTemplate, applyTemplateNote, childrenOf, duplicateNote, getNote, hiddenBlocks, isInside, keepNoteVersion,
  linkPreviewFromText, linkPreviewText, makeBlock, makeNote, makeWorkspace, newId, noteAsTemplate, noteHeadings, noteWordCount, parseLinkPreview,
  removeNote, sortedVersions, deleteNoteForever, purgeTrash, restoreNote, trashNote, relabelLinks, backlinks, decodeWorkspace,
} from "../index";
import { pinLocale } from "./helpers";

beforeAll(pinLocale);

describe("pages", () => {
  it("foldedHeadingHidesItsSectionOnly", () => {
    const note = makeNote("");
    note.blocks = [makeBlock("heading1", "A"), makeBlock("text", "a1"), makeBlock("heading2", "A.1"), makeBlock("text", "a2"),
      makeBlock("heading1", "B"), makeBlock("text", "b1")];
    expect(hiddenBlocks(note).size).toBe(0);
    note.blocks[0].checked = true;
    expect(hiddenBlocks(note)).toEqual(new Set(note.blocks.slice(1, 4).map((b) => b.id)));
    note.blocks[0].checked = false;
    note.blocks[2].checked = true;
    expect(hiddenBlocks(note)).toEqual(new Set([note.blocks[3].id]));
    expect(noteHeadings(note).map((b) => b.text)).toEqual(["A", "A.1", "B"]);
  });

  it("pageTreeAncestorsRemoveAndDuplicate", () => {
    const ws = makeWorkspace();
    const root = makeNote("Root"), mid = makeNote("Mid"), leaf = makeNote("Leaf");
    mid.parent = root.id;
    leaf.parent = mid.id;
    root.blocks = [makeBlock("text", "two words")];
    ws.notes = [root, mid, leaf];
    expect(ancestorsOf(ws, leaf.id).map((n) => n.title)).toEqual(["Root", "Mid"]);
    expect(childrenOf(ws, null).map((n) => n.title)).toEqual(["Root"]);
    expect(isInside(ws, leaf.id, root.id)).toBe(true);
    expect(isInside(ws, root.id, leaf.id)).toBe(false);
    expect(noteWordCount(root)).toBe(2);

    removeNote(ws, mid.id);
    expect(getNote(ws, leaf.id)?.parent).toBe(root.id);

    const copy = duplicateNote(ws, root.id)!;
    expect(copy.title).toBe("Root (copy)");
    expect(copy.blocks.map((b) => b.text)).toEqual(root.blocks.map((b) => b.text));
    expect(copy.blocks[0].id).not.toBe(root.blocks[0].id);
    expect(ws.notes[0].id).toBe(copy.id); // inserted beside the original, before it

    // a loop never hangs, and an orphan shows at the top level
    ws.notes[ws.notes.findIndex((n) => n.id === root.id)].parent = leaf.id;
    expect(ancestorsOf(ws, leaf.id).length).toBe(1);
    const orphan = makeNote("Orphan");
    orphan.parent = newId();
    ws.notes.push(orphan);
    expect(childrenOf(ws, null).some((n) => n.id === orphan.id)).toBe(true);
  });

  it("oldNotesDecodeWithoutParent", () => {
    const ws = decodeWorkspace(`{"notes":[{"id":"${newId()}","title":"Old"}]}`);
    expect(ws.notes[0].parent).toBeUndefined();
    expect(ws.notes[0].fullWidth).toBe(false);
  });

  it("templatesKeepTypedTitle", () => {
    const note = makeNote("Standup");
    applyNoteTemplate("meeting", note);
    expect(note.title).toBe("Standup");
    expect(note.blocks.some((b) => b.kind === "todo")).toBe(true);
    const blank = makeNote("");
    applyNoteTemplate("project", blank);
    expect(blank.title).toBe("Project brief");
    expect(blank.blocks.some((b) => b.kind === "toc")).toBe(true);
    const journal = makeNote("");
    applyNoteTemplate("journal", journal, new Date(2026, 11, 16));
    expect(journal.title).toBe("Wednesday, December 16");
  });

  it("tableGridEditsAndExports", () => {
    const grid = TableGrid.fromText("");
    expect(grid.rows.length).toBe(3);
    expect(grid.width).toBe(3);
    grid.set(0, 0, "Name\twith tab");
    grid.set(1, 0, "Ada");
    grid.addColumn();
    grid.removeRow(2);
    expect(grid.width).toBe(4);
    expect(grid.rows.length).toBe(2);
    const again = TableGrid.fromText(grid.text);
    expect(again.rows).toEqual(grid.rows);
    expect(again.rows[0][0]).toBe("Name with tab");
    expect(grid.markdown.startsWith("| Name with tab |  |  |  |\n| --- | --- | --- | --- |\n| Ada")).toBe(true);
    const one = new TableGrid([["x"]]);
    one.removeRow(0); one.removeColumn(0);
    expect(one.rows).toEqual([["x"]]);
    expect(TableGrid.fromText("a\tb\nc").rows).toEqual([["a", "b"], ["c", ""]]);
  });

  it("linkPreviewReadsMetaTags", () => {
    const html = `
    <html><head><title> Fallback &amp; title </title>
    <meta property="og:title" content="Plume &amp; friends">
    <meta content="A calm calendar." name="description">
    <meta property="og:image" content="/card.png">
    </head></html>`;
    const preview = parseLinkPreview(html, "https://example.com/post");
    expect(preview.title).toBe("Plume & friends");
    expect(preview.summary).toBe("A calm calendar.");
    expect(preview.image).toBe("https://example.com/card.png");
    expect(linkPreviewFromText(linkPreviewText(preview))).toEqual(preview);
    const bare = parseLinkPreview("<title>Only title</title>", "https://x.io");
    expect(bare.title).toBe("Only title");
    expect(bare.image).toBe("");
    expect(parseLinkPreview("<p>nothing</p>", "https://x.io/a").title).toBe("x.io");
  });

  it("savedTemplatesFillPagesWithFreshBlocks", () => {
    const source = makeNote("Standup");
    source.icon = "🗣️";
    source.font = "serif";
    source.favorite = true;
    source.parent = newId();
    source.blocks = [makeBlock("heading2", "Yesterday"), makeBlock("todo")];
    const template = noteAsTemplate(source);
    expect(template.id).not.toBe(source.id);
    expect(template.parent).toBeUndefined();
    expect(template.favorite).toBe(false);
    const page = makeNote("");
    const filled = applyTemplateNote(template, page);
    expect(filled.id).toBe(page.id);
    expect(filled.title).toBe("Standup");
    expect(filled.font).toBe("serif");
    expect(filled.icon).toBe("🗣️");
    expect(filled.blocks.map((b) => b.text)).toEqual(["Yesterday", ""]);
    expect(filled.blocks[0].id).not.toBe(template.blocks[0].id);
  });

  it("pageHistoryKeepsNewestVersions", () => {
    const note = makeNote("Draft");
    let list = keepNoteVersion([], note, new Date(100_000));
    list = keepNoteVersion(list, note, new Date(200_000)); // unchanged: not kept twice
    note.blocks = [makeBlock("text", "more")];
    list = keepNoteVersion(list, note, new Date(300_000), 2);
    note.title = "Final";
    list = keepNoteVersion(list, note, new Date(400_000), 2);
    const versions = sortedVersions(list);
    expect(versions.map((v) => Date.parse(v.saved) / 1000)).toEqual([400, 300]);
    expect(versions[0].note.title).toBe("Final");
  });
});

describe("trash and links", () => {
  it("trashTakesSubpagesAndRestoresThemTogether", () => {
    const ws = makeWorkspace();
    const root = makeNote("Root"), kid = makeNote("Kid"), grandkid = makeNote("Grandkid"), other = makeNote("Other");
    kid.parent = root.id;
    grandkid.parent = kid.id;
    ws.notes = [root, kid, grandkid, other];
    ws.recent = [kid.id, other.id];

    trashNote(ws, kid.id);
    expect(ws.notes.map((n) => n.title).sort()).toEqual(["Other", "Root"]);
    expect(ws.trash.length).toBe(2);
    expect(ws.trash.filter((t) => !t.with).map((t) => t.note.id)).toEqual([kid.id]);
    expect(ws.recent).toEqual([other.id]);

    restoreNote(ws, kid.id);
    expect(ws.trash).toEqual([]);
    expect(getNote(ws, grandkid.id)?.parent).toBe(kid.id);
    expect(getNote(ws, kid.id)?.parent).toBe(root.id);

    // a page whose parent is gone comes back at the top level
    trashNote(ws, kid.id);
    removeNote(ws, root.id);
    restoreNote(ws, kid.id);
    expect(getNote(ws, kid.id)?.parent).toBeUndefined();
    expect(getNote(ws, grandkid.id)?.parent).toBe(kid.id);

    trashNote(ws, other.id, new Date(Date.now() - 40 * 86_400_000));
    purgeTrash(ws);
    expect(ws.trash).toEqual([]);

    trashNote(ws, kid.id);
    deleteNoteForever(ws, kid.id);
    expect(ws.trash).toEqual([]);
    expect(getNote(ws, grandkid.id)).toBeUndefined();
  });

  it("inlineLinksAreBacklinksAndFollowRenames", () => {
    const ws = makeWorkspace();
    const target = makeNote("Plan");
    const source = makeNote("Diary");
    source.blocks = [makeBlock("text", `See [Plan](plume://note/${target.id}) today`)];
    ws.notes = [target, source];
    expect(backlinks(ws, target.id).map((n) => n.id)).toEqual([source.id]);
    expect(relabelLinks(ws, target.id, "Q1 [draft] plan")).toBe(1);
    expect(ws.notes[1].blocks[0].text).toBe(`See [Q1 (draft) plan](plume://note/${target.id}) today`);
    expect(relabelLinks(ws, target.id, "Q1 [draft] plan")).toBe(0);
  });

  it("oldWorkspaceDecodesWithoutTrash", () => {
    const ws = decodeWorkspace(`{"version":1,"tasks":[],"notes":[],"folders":[],"tags":[],"recent":[]}`);
    expect(ws.trash).toEqual([]);
  });
});
