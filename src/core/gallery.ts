// The template gallery, as the studio nine server sends it (`GET /templates`, `GET /templates/:slug`)
// (Sources/PlumeCore/Gallery.swift).

import { formatWeekdayMonthDay } from "./format";
import { BLOCK_KINDS, makeBlock, makeNote } from "./workspace";
import { NOTE_TEMPLATES, applyNoteTemplate, noteTemplateIcon, noteTemplateTitle } from "./pages";
import type { BlockKind, Note, UUID } from "./types";

/** A card in the gallery: no page yet. */
export interface GalleryItem {
  slug: string; title: string; icon: string; category: string; summary: string; featured: boolean; outline: string[];
}
export interface GalleryList { categories: string[]; templates: GalleryItem[] }
export interface GalleryPageBlock { kind: string; text?: string | null; checked?: boolean | null; indent?: number | null; color?: string | null }
export interface GalleryPage { title: string; icon?: string | null; blocks: GalleryPageBlock[]; children?: GalleryPage[] | null }
export interface GalleryTemplate { slug: string; title: string; icon?: string | null; page: GalleryPage }

const str = (v: unknown, d: string): string => (typeof v === "string" ? v : d);

/** Reads a gallery card from the server's JSON (missing fields take their defaults). Throws when slug or title are missing. */
export function decodeGalleryItem(json: unknown): GalleryItem {
  const o = (json ?? {}) as Record<string, unknown>;
  if (typeof o.slug !== "string" || typeof o.title !== "string") throw new Error("Not a template card");
  return {
    slug: o.slug, title: o.title, icon: str(o.icon, "📄"), category: str(o.category, "Other"), summary: str(o.summary, ""),
    featured: typeof o.featured === "boolean" ? o.featured : false,
    outline: Array.isArray(o.outline) ? o.outline.filter((x): x is string => typeof x === "string") : [],
  };
}

/** Reads the gallery list from the server's JSON. */
export function decodeGalleryList(json: unknown): GalleryList {
  const o = (json ?? {}) as Record<string, unknown>;
  return {
    categories: Array.isArray(o.categories) ? o.categories.filter((x): x is string => typeof x === "string") : [],
    templates: Array.isArray(o.templates) ? o.templates.map(decodeGalleryItem) : [],
  };
}

function decodePage(json: unknown): GalleryPage {
  const o = (json ?? {}) as Record<string, unknown>;
  if (typeof o.title !== "string") throw new Error("Not a template page");
  const blocks = Array.isArray(o.blocks) ? o.blocks.map((b) => {
    const x = (b ?? {}) as Record<string, unknown>;
    const out: GalleryPageBlock = { kind: str(x.kind, "text") };
    if (typeof x.text === "string") out.text = x.text;
    if (typeof x.checked === "boolean") out.checked = x.checked;
    if (typeof x.indent === "number") out.indent = x.indent;
    if (typeof x.color === "string") out.color = x.color;
    return out;
  }) : [];
  const page: GalleryPage = { title: o.title, blocks };
  if (typeof o.icon === "string") page.icon = o.icon;
  if (Array.isArray(o.children)) page.children = o.children.map(decodePage);
  return page;
}

/** Reads one template (with its page) from the server's JSON. */
export function decodeGalleryTemplate(json: unknown): GalleryTemplate {
  const o = (json ?? {}) as Record<string, unknown>;
  if (typeof o.slug !== "string" || typeof o.title !== "string") throw new Error("Not a template");
  const t: GalleryTemplate = { slug: o.slug, title: o.title, page: decodePage(o.page) };
  if (typeof o.icon === "string") t.icon = o.icon;
  return t;
}

/**
 * The pages a template makes: the page itself first, then the pages inside it, each linked from its parent
 * with a page block. Unknown block kinds become text, so a newer template still opens in an older Plume.
 * "{{today}}" in titles and text becomes today's date in words.
 */
export function galleryPages(page: GalleryPage, parent?: UUID | null, folder?: UUID | null, now: Date = new Date()): Note[] {
  const day = formatWeekdayMonthDay(now);
  const fill = (s: string): string => s.split("{{today}}").join(day);
  const note = makeNote(fill(page.title));
  if (page.icon) note.icon = page.icon;
  if (parent) note.parent = parent;
  if (folder) note.folder = folder;
  note.blocks = page.blocks.map((b) => {
    const kind = (BLOCK_KINDS as string[]).includes(b.kind) ? (b.kind as BlockKind) : "text";
    const block = makeBlock(kind, fill(b.text ?? ""));
    block.checked = b.checked ?? false;
    block.indent = Math.max(0, Math.min(6, b.indent ?? 0));
    block.color = b.color ?? "";
    return block;
  });
  if (note.blocks.length === 0) note.blocks = [makeBlock()];
  const inside: Note[] = [];
  for (const child of page.children ?? []) {
    const made = galleryPages(child, note.id, folder, now);
    if (made.length > 0) {
      note.blocks.push(makeBlock("page", made[0].title, made[0].id));
      inside.push(...made);
    }
  }
  return [note, ...inside];
}

/** Templates shipped inside Plume, shown when the gallery can't be reached. */
export function galleryBuiltIn(now: Date = new Date()): { item: GalleryItem; page: GalleryPage }[] {
  return NOTE_TEMPLATES.map((t) => {
    const note = makeNote("");
    applyNoteTemplate(t, note, now);
    const page: GalleryPage = {
      title: noteTemplateTitle(t), icon: noteTemplateIcon(t),
      blocks: note.blocks.map((b) => {
        const out: GalleryPageBlock = { kind: b.kind };
        if (b.text !== "") out.text = b.text;
        if (b.checked) out.checked = true;
        return out;
      }),
    };
    const outline = note.blocks.map((b) => b.text).filter((s) => s !== "").slice(0, 6);
    const item: GalleryItem = {
      slug: `builtin-${t}`, title: noteTemplateTitle(t), icon: noteTemplateIcon(t), category: "Basics",
      summary: "A starting point that comes with Plume.", featured: false, outline,
    };
    return { item, page };
  });
}
