import { describe, expect, it } from "vitest";
import { makeBlock, makeNote, makeWorkspace, setCoreLocale } from "@/core";
import type { GalleryItem } from "@/core";
import { DEFAULT_API, addTemplatePages, apiBase, builtIn, galleryTabs, safeBase, savedPage, shownItems, yoursItems } from "./gallery";

setCoreLocale("en-US");

const card = (slug: string, category: string, featured = false, title = slug): GalleryItem =>
  ({ slug, title, icon: "📄", category, summary: "", featured, outline: [] });

describe("server address", () => {
  it("accepts https and local http only", () => {
    expect(safeBase("https://example.com")).toBe(true);
    expect(safeBase("http://localhost:8787")).toBe(true);
    expect(safeBase("http://127.0.0.1:8787")).toBe(true);
    expect(safeBase("http://example.com")).toBe(false);
    expect(safeBase("nonsense")).toBe(false);
  });
  it("falls back to the studio nine server", () => {
    expect(apiBase("")).toBe(DEFAULT_API);
    expect(apiBase("http://evil.example")).toBe(DEFAULT_API);
    expect(apiBase(" http://localhost:8787/ ")).toBe("http://localhost:8787");
    expect(apiBase(42)).toBe(DEFAULT_API);
  });
});

describe("tabs and cards", () => {
  const items = [card("a", "Work", true), card("b", "Life"), card("c", "Work")];
  const basics = builtIn().map((b) => b.item);
  it("lists tabs", () => {
    expect(galleryTabs(["Work", "Life"], false)).toEqual(["Featured", "Work", "Life", "Basics"]);
    expect(galleryTabs(["Work"], true)).toEqual(["Featured", "Work", "Basics", "Yours"]);
  });
  it("shows featured, or everything, or the built-in ones", () => {
    expect(shownItems("Featured", "", items, basics, []).map((i) => i.slug)).toEqual(["a"]);
    expect(shownItems("Featured", "", [card("b", "Life")], basics, [])).toHaveLength(1);
    expect(shownItems("Featured", "", [], basics, [])).toBe(basics);
    expect(shownItems("Work", "", items, basics, []).map((i) => i.slug)).toEqual(["a", "c"]);
    expect(shownItems("Basics", "", items, basics, [])).toBe(basics);
  });
  it("searches every tab", () => {
    expect(shownItems("Life", "work", items, basics, []).map((i) => i.slug)).toEqual(["a", "c"]);
    expect(shownItems("Work", "journal", items, basics, []).map((i) => i.title)).toEqual(["Daily journal"]);
  });
});

describe("saved templates", () => {
  it("become cards and pages", () => {
    const n = makeNote("Standup", "🧍");
    n.blocks = [makeBlock("heading2", "Yesterday"), makeBlock("todo", "")];
    n.blocks[1].checked = true;
    const [item] = yoursItems([n]);
    expect(item.slug).toBe(`mine-${n.id}`);
    expect(item.outline).toEqual(["Yesterday"]);
    expect(item.category).toBe("Yours");
    const page = savedPage([n], item.slug)!;
    expect(page.title).toBe("Standup");
    expect(page.blocks[1]).toMatchObject({ kind: "todo", checked: true });
    expect(savedPage([n], "builtin-meeting")).toBeNull();
  });
  it("adds a template's pages at the top and opens the first", () => {
    const ws = makeWorkspace();
    ws.notes.push(makeNote("Old"));
    const id = addTemplatePages(ws, { title: "Plan {{today}}", blocks: [{ kind: "heading9", text: "x" }], children: [{ title: "Child", blocks: [] }] },
      new Date(2026, 11, 23));
    expect(ws.notes[0].id).toBe(id);
    expect(ws.notes[0].title).toBe("Plan Wednesday, December 23");
    expect(ws.notes[0].blocks[0].kind).toBe("text");
    expect(ws.notes[1].title).toBe("Child");
    expect(ws.notes[1].parent).toBe(id);
    expect(ws.notes[2].title).toBe("Old");
    expect(ws.recent[0]).toBe(id);
  });
});
