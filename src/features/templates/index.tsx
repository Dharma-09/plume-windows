// Templates, in the sidebar (Sources/Plume/TemplateGallery.swift): browse by category, preview, and add a page in one click.
import { useEffect, useMemo, useState } from "react";
import { ChevronRight, LayoutGrid, ListTree, RefreshCw, Search, Square, SquareCheck, Star, WifiOff } from "lucide-react";
import { formatWeekdayMonthDay } from "@/core";
import type { GalleryItem, GalleryPage, GalleryPageBlock } from "@/core";
import { useWorkspace } from "@/store/workspace";
import { useNav } from "@/store/nav";
import { Button, Sheet, Spinner, cx } from "@/ui";
import { BASICS, addTemplatePages, builtIn, galleryTabs, savedPage, shownItems, useGallery, yoursItems } from "./gallery";
import "./templates.css";

export { useGallery } from "./gallery";

export function TemplatesPage() {
  const templates = useWorkspace((s) => s.ws.templates);
  const update = useWorkspace((s) => s.update);
  const { items, categories, loading, offline, refresh } = useGallery();
  const [category, setCategory] = useState("Featured");
  const [query, setQuery] = useState("");
  const [previewing, setPreviewing] = useState<GalleryItem | null>(null);

  useEffect(() => { void refresh(); }, [refresh]);

  const yours = useMemo(() => yoursItems(templates), [templates]);
  const basics = useMemo(() => builtIn().map((b) => b.item), []);
  const tabs = galleryTabs(categories, templates.length > 0);
  const tab = tabs.includes(category) ? category : "Featured";
  const shown = shownItems(tab, query, items, basics, yours);

  const use = (page: GalleryPage) => {
    setPreviewing(null);
    let top: string | null = null;
    update((w) => { top = addTemplatePages(w, page); });
    if (top) useNav.getState().openNoteById(top);
  };

  return (
    <div className="tg">
      <div className="tg-head">
        <span className="ttl"><LayoutGrid size={16} />Templates</span>
        <span className="grow" />
        <label className="tg-search"><Search size={14} />
          <input placeholder="Search templates" aria-label="Search templates" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
        <button type="button" className="iconbtn" title="Check for new templates" aria-label="Refresh templates" onClick={() => { void refresh(true); }}>
          {loading ? <Spinner /> : <RefreshCw size={15} />}
        </button>
      </div>
      <div className="tg-scroll">
        <div className="tg-body">
          <div className="tg-chips" role="tablist">
            {tabs.map((t) => <button key={t} type="button" role="tab" aria-selected={t === tab} className={cx("tg-chip", t === tab && "on")} onClick={() => setCategory(t)}>{t}</button>)}
          </div>
          {offline && (
            <div className="tg-offline"><WifiOff size={13} />
              {items.length === 0 ? `Can't reach the template gallery. The templates that come with Plume are under ${BASICS}.` : "Offline: showing the templates from your last visit."}
            </div>
          )}
          {shown.length === 0 ? (
            <div className="tg-empty">
              <LayoutGrid size={28} />
              <span>{query === "" ? (loading ? "Loading templates…" : "No templates here yet.") : `No templates match “${query}”.`}</span>
            </div>
          ) : (
            <div className="tg-grid">
              {shown.map((item) => <TemplateCard key={item.slug} item={item} open={() => setPreviewing(item)} />)}
            </div>
          )}
        </div>
      </div>
      {previewing && <TemplatePreview item={previewing} saved={savedPage(templates, previewing.slug)} use={use} close={() => setPreviewing(null)} />}
    </div>
  );
}

/** A card: icon, name, what it's for, and a sketch of the page. */
function TemplateCard({ item, open }: { item: GalleryItem; open: () => void }) {
  return (
    <button type="button" className="tg-card" onClick={open} aria-label={`${item.title} template`}>
      <div className="tg-sketch">
        <span className="ic">{item.icon}</span>
        {item.outline.slice(0, 4).map((line, i) => <span key={i} className="ln">{line}</span>)}
      </div>
      <div className="tg-meta">
        <div className="name"><span>{item.title}</span>{item.featured && <Star size={10} fill="var(--t-yellow)" color="var(--t-yellow)" />}</div>
        <div className="sum">{item.summary}</div>
        <div className="cat">{item.category}</div>
      </div>
    </button>
  );
}

/** The whole template before adding it, with Use template. */
function TemplatePreview({ item, saved, use, close }: { item: GalleryItem; saved: GalleryPage | null; use: (p: GalleryPage) => void; close: () => void }) {
  const [page, setPage] = useState<GalleryPage | null>(saved);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (saved) return;
    let live = true;
    useGallery.getState().page(item.slug).then((p) => { if (live) setPage(p); }, () => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [item.slug, saved]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Enter" && page) { e.preventDefault(); use(page); } };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [page, use]);

  return (
    <Sheet onClose={close} width={620}>
      <div className="tg-preview">
        <div className="tg-preview-head">
          <span className="ic">{item.icon}</span>
          <div className="grow"><div className="t">{item.title}</div><div className="s">{item.summary}</div></div>
          <Button onClick={close}>Cancel</Button>
          <Button variant="primary" disabled={!page} onClick={() => { if (page) use(page); }}>Use template</Button>
        </div>
        <div className="tg-preview-body">
          {page ? <PagePreview page={page} />
            : failed ? <div className="tg-preview-msg"><WifiOff size={15} />Couldn't load this template. Check your connection and try again.</div>
            : <div className="tg-preview-msg"><Spinner /></div>}
        </div>
      </div>
    </Sheet>
  );
}

/** A read-only drawing of a template page, close to how the editor shows it. */
export function PagePreview({ page, depth = 0 }: { page: GalleryPage; depth?: number }) {
  const day = formatWeekdayMonthDay(new Date());
  const fill = (s: string) => s.split("{{today}}").join(day);
  return (
    <div className={cx("pp", depth > 0 && "child")}>
      <div className="pp-title">{fill(page.title)}</div>
      {page.blocks.map((b, i) => <PreviewRow key={i} block={b} text={fill(b.text ?? "")} />)}
      {(page.children ?? []).map((child, i) => (
        <div key={"c" + i} className="child-link"><span>{child.icon ?? "📄"}</span><span>{child.title}</span></div>
      ))}
    </div>
  );
}

function PreviewRow({ block: b, text }: { block: GalleryPageBlock; text: string }) {
  const ph = (empty: string) => (text === "" ? <span className="ph">{empty}</span> : <span>{text}</span>);
  let el;
  switch (b.kind) {
    case "heading1": el = <div className="h1">{text}</div>; break;
    case "heading2": el = <div className="h2">{text}</div>; break;
    case "heading3": el = <div className="h3">{text}</div>; break;
    case "bullet": el = <div className="li"><span>•</span>{ph("List item")}</div>; break;
    case "numbered": el = <div className="li"><span>1.</span>{ph("List item")}</div>; break;
    case "todo": el = <div className="li" style={{ alignItems: "center" }}><span className="muted" style={{ display: "inline-flex" }}>{b.checked ? <SquareCheck size={15} /> : <Square size={15} />}</span>{ph("To-do")}</div>; break;
    case "toggle": el = <div className="li" style={{ alignItems: "center", gap: 6 }}><ChevronRight size={12} /><span>{text}</span></div>; break;
    case "quote": el = <div className="quote">{ph("Quote")}</div>; break;
    case "callout": el = <div className="callout"><span>💡</span><span>{text}</span></div>; break;
    case "divider": el = <div className="div" />; break;
    case "toc": el = <div className="toc"><ListTree size={14} />Table of contents</div>; break;
    case "table": el = <table><tbody>{text.split("\n").map((r, i) => <tr key={i}>{r.split("\t").map((c, j) => <td key={j}>{c === "" ? " " : c}</td>)}</tr>)}</tbody></table>; break;
    case "code": el = <div className="code">{text}</div>; break;
    default: el = ph("");
  }
  return <div style={{ paddingLeft: (b.indent ?? 0) * 20 }}>{el}</div>;
}
