// The template gallery model (GalleryModel in Sources/Plume/TemplateGallery.swift): curated templates read from the
// studio nine server (`GET <base>/templates?app=plume`, `GET <base>/templates/<slug>`), kept on disk
// (app data "templates-cache.json") so it opens offline, plus Plume's built-in templates and the person's saved ones.
import { create } from "zustand";
import { decodeGalleryList, decodeGalleryTemplate, galleryBuiltIn, galleryPages, localizedContains, touchRecent, trimSpaces } from "@/core";
import type { GalleryItem, GalleryList, GalleryPage, Note, UUID, Workspace } from "@/core";
import { appData, http } from "@/platform";
import { extra } from "@/store/prefs";

export const DEFAULT_API = "https://api.getstudionine.com";
export const CACHE_FILE = "templates-cache.json";
export const FEATURED = "Featured";
export const BASICS = "Basics";
export const YOURS = "Yours";

/** A custom server must use https, except one on this PC, so a sign-in token never travels in the clear. */
export function safeBase(base: string): boolean {
  try {
    const url = new URL(base);
    const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
    if (url.protocol === "https:") return host !== "";
    return url.protocol === "http:" && ["localhost", "127.0.0.1", "::1"].includes(host);
  } catch { return false; }
}
/** The studio nine server: the "account.apiBase" setting when it is safe, else the real one. */
export function apiBase(custom: unknown = extra<unknown>("account.apiBase", "")): string {
  const c = typeof custom === "string" ? custom.trim().replace(/\/+$/, "") : "";
  return c !== "" && safeBase(c) ? c : DEFAULT_API;
}

/** The built-in templates (no network needed). */
let builtInCache: { item: GalleryItem; page: GalleryPage }[] | null = null;
export function builtIn(): { item: GalleryItem; page: GalleryPage }[] { return (builtInCache ??= galleryBuiltIn()); }

/** The person's saved templates as gallery cards. */
export function yoursItems(templates: Note[]): GalleryItem[] {
  return templates.map((note) => ({
    slug: `mine-${note.id}`, title: note.title === "" ? "Untitled" : note.title, icon: note.icon, category: YOURS,
    summary: "Saved from one of your pages.", featured: false, outline: note.blocks.map((b) => b.text).filter((s) => s !== "").slice(0, 6),
  }));
}
/** A saved template's page, for the preview and for Use template. */
export function savedPage(templates: Note[], slug: string): GalleryPage | null {
  if (!slug.startsWith("mine-")) return null;
  const id = slug.slice(5);
  const note = templates.find((n) => n.id === id);
  if (!note) return null;
  return {
    title: note.title, icon: note.icon,
    blocks: note.blocks.map((b) => ({ kind: b.kind, text: b.text, checked: b.checked, indent: b.indent, color: b.color })),
  };
}

/** The category tabs: Featured, the server's categories, Basics, and Yours when there are saved templates. */
export function galleryTabs(categories: string[], hasYours: boolean): string[] {
  const list = [FEATURED, ...categories.filter((c) => c !== FEATURED && c !== BASICS && c !== YOURS), BASICS];
  if (hasYours) list.push(YOURS);
  return list;
}

/** The cards a tab shows; a search looks everywhere, not just in the open tab. */
export function shownItems(category: string, query: string, items: GalleryItem[], basics: GalleryItem[], yours: GalleryItem[]): GalleryItem[] {
  const q = trimSpaces(query);
  if (q !== "") {
    return [...items, ...basics, ...yours].filter((i) => localizedContains(i.title, q) || localizedContains(i.summary, q) || localizedContains(i.category, q));
  }
  switch (category) {
    case FEATURED: {
      const featured = items.filter((i) => i.featured);
      return featured.length ? featured : items.length ? items : basics;
    }
    case BASICS: return basics;
    case YOURS: return yours;
    default: return items.filter((i) => i.category === category);
  }
}

/** Adds a template's pages to the workspace (top page first, at the head of the list) and returns the top page's id. */
export function addTemplatePages(ws: Workspace, page: GalleryPage, now: Date = new Date()): UUID | null {
  const made = galleryPages(page, null, null, now);
  if (made.length === 0) return null;
  ws.notes.unshift(...made);
  touchRecent(ws, made[0].id);
  return made[0].id;
}

// ---- the store

interface CacheFile { categories: string[]; templates: unknown[]; pages?: Record<string, unknown> }

interface GalleryState {
  items: GalleryItem[];
  categories: string[];
  loading: boolean;
  offline: boolean;
  loaded: number | null;
  pages: Record<string, GalleryPage>;
  cacheRead: boolean;
  /** Reads the cache, then fetches the list (at most every five minutes unless forced). */
  refresh: (force?: boolean) => Promise<void>;
  /** The whole page of a template. Built-in ones need no network; fetched ones are kept for offline. */
  page: (slug: string) => Promise<GalleryPage>;
}

let cachePages: Record<string, unknown> = {};
let cacheList: GalleryList | null = null;

async function readCache(): Promise<void> {
  if (useGallery.getState().cacheRead) return;
  useGallery.setState({ cacheRead: true });
  try {
    const text = await appData.read(CACHE_FILE);
    if (!text) return;
    const raw = JSON.parse(text) as CacheFile;
    const list = decodeGalleryList(raw);
    cacheList = list;
    cachePages = raw.pages && typeof raw.pages === "object" ? raw.pages : {};
    const pages: Record<string, GalleryPage> = {};
    for (const [slug, p] of Object.entries(cachePages)) { try { pages[slug] = decodeGalleryTemplate(p).page; } catch { /* skip */ } }
    if (useGallery.getState().items.length === 0) useGallery.setState({ items: list.templates, categories: list.categories });
    useGallery.setState((s) => ({ pages: { ...pages, ...s.pages } }));
  } catch { /* a broken cache is as good as none */ }
}

async function writeCache(): Promise<void> {
  const { categories, items } = useGallery.getState();
  const out: CacheFile = cacheList ? { categories: cacheList.categories, templates: cacheList.templates, pages: cachePages } : { categories, templates: items, pages: cachePages };
  try { await appData.write(CACHE_FILE, JSON.stringify(out)); } catch { /* best effort */ }
}

export const useGallery = create<GalleryState>((set, get) => ({
  items: [], categories: [], loading: false, offline: false, loaded: null, pages: {}, cacheRead: false,

  refresh: async (force = false) => {
    await readCache();
    const { loaded, items, loading } = get();
    if (!force && loaded && Date.now() - loaded < 300_000 && items.length > 0) return;
    if (loading) return;
    set({ loading: true });
    try {
      const r = await http.fetch({ url: `${apiBase()}/templates?app=plume`, headers: { Accept: "application/json" }, timeoutMs: 15_000 });
      if (r.status !== 200) throw new Error(`HTTP ${r.status}`);
      const list = decodeGalleryList(JSON.parse(r.body));
      cacheList = list;
      set({ items: list.templates, categories: list.categories, offline: false, loaded: Date.now() });
      void writeCache();
    } catch {
      set({ offline: true });
    } finally {
      set({ loading: false });
    }
  },

  page: async (slug) => {
    const b = builtIn().find((x) => x.item.slug === slug);
    if (b) return b.page;
    const known = get().pages[slug];
    if (known) return known;
    {
      const r = await http.fetch({ url: `${apiBase()}/templates/${encodeURIComponent(slug)}`, headers: { Accept: "application/json" }, timeoutMs: 15_000 });
      if (r.status !== 200) throw new Error(`HTTP ${r.status}`);
      const raw = JSON.parse(r.body) as unknown;
      const page = decodeGalleryTemplate(raw).page;
      cachePages = { ...cachePages, [slug]: raw };
      set((s) => ({ pages: { ...s.pages, [slug]: page } }));
      void writeCache();
      return page;
    }
  },
}));
