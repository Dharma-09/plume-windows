// Port of Sources/Plume/ActionPanel.swift: a searchable list of actions with their shortcuts, shown in a popover.
// Type to narrow it down, Return runs the first match, Esc goes back out of a submenu or closes.
//
//   <ActionPanel sections={[{ title: "Page", items: [{ title: "Duplicate", icon: <Copy size={15}/>, keys: "Ctrl+D", run: dup }] }]} onClose={close} />
//   <ActionPanelPopover anchor={anchorOf(button)} sections={...} onClose={close} />   (the same inside a Popover)
// An item is one of: `run` (does something and closes), `toggle` {value, set} (a switch, stays open), `sub` (a submenu).
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Check, ChevronLeft, ChevronRight, Search } from "lucide-react";
import { cx, Popover, Switch, type Anchor } from "@/ui";

export interface ActionItem {
  title: string;
  icon?: ReactNode;
  /** The keyboard shortcut, as shown at the right ("Ctrl+D"). */
  keys?: string;
  /** A grey word before the chevron, such as the current choice. */
  detail?: string;
  destructive?: boolean;
  /** A tick, for the current choice in a list. */
  checked?: boolean;
  /** A block colour to show as a swatch in place of the icon ("blue", "blue_bg", "" for default). */
  swatch?: string;
  run?: () => void;
  toggle?: { value: boolean; set: (v: boolean) => void };
  sub?: ActionItem[];
}
export interface ActionSection { title?: string; items: ActionItem[] }
export interface ActionPanelProps {
  sections: ActionSection[];
  footer?: string[];
  /** Open straight on this submenu. */
  start?: ActionItem;
  onClose: () => void;
  /** Alias of onClose (the Swift name). */
  close?: () => void;
}

/** Every item, with the ones in submenus named after their menu ("Turn into › Heading 1"), for searching. */
export function flattenActions(items: ActionItem[]): ActionItem[] {
  return items.flatMap((item) => item.sub ? [item, ...flattenActions(item.sub).map((x) => ({ ...x, title: `${item.title} › ${x.title}` }))] : [item]);
}

function swatchStyle(name: string): React.CSSProperties {
  if (!name) return { background: "transparent" };
  const bg = name.endsWith("_bg");
  const base = bg ? name.slice(0, -3) : name;
  return bg ? { background: `var(--c-${base}-bg)` } : { background: "transparent", color: `var(--c-${base})`, display: "grid", placeItems: "center", fontSize: 11, fontWeight: 700 };
}

export function ActionPanel({ sections, footer = [], start, onClose, close }: ActionPanelProps) {
  const done = onClose ?? close ?? (() => {});
  const [query, setQuery] = useState("");
  const [trail, setTrail] = useState<ActionItem[]>(start ? [start] : []);
  const [, force] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { input.current?.focus(); }, [trail.length]);   // a clicked row unmounts, so focus goes back to the search box
  // Esc inside a submenu goes back one level. A popover around the panel closes on Esc in the capture phase, so this
  // listens there too (registered earlier, so it runs first) and swallows the key while there is a level to go back to.
  const depth = useRef(0);
  depth.current = trail.length;
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape" && depth.current > 0) { e.preventDefault(); e.stopPropagation(); setTrail((t) => t.slice(0, -1)); } };
    window.addEventListener("keydown", k, true);
    return () => window.removeEventListener("keydown", k, true);
  }, []);
  const q = query.trim().toLowerCase();
  const open = trail[trail.length - 1];
  const found = q === "" ? [] : flattenActions(open ? open.sub ?? [] : sections.flatMap((s) => s.items)).filter((i) => i.title.toLowerCase().includes(q));

  const run = (item: ActionItem) => {
    if (item.sub) { setQuery(""); setTrail([...trail, item]); return; }
    if (item.toggle) { item.toggle.set(!item.toggle.value); force((n) => n + 1); return; }
    done(); item.run?.();
  };
  const row = (item: ActionItem, i: number, first = false) => (
    <button key={item.title + i} type="button" className={cx("ap-row", item.destructive && "danger", first && "first")} aria-label={item.title} onClick={() => run(item)}>
      {item.swatch !== undefined
        ? <span className="ic"><span className="ap-swatch" style={swatchStyle(item.swatch)}>{item.swatch && !item.swatch.endsWith("_bg") ? "A" : ""}</span></span>
        : <span className="ic">{item.icon}</span>}
      <span className="grow">{item.title}</span>
      {item.checked && <Check size={14} style={{ color: "var(--accent)" }} />}
      {item.detail && <span className="det">{item.detail}</span>}
      {item.keys && <span className="keys">{item.keys}</span>}
      {item.sub && <ChevronRight size={13} style={{ color: "var(--text-3)" }} />}
      {item.toggle && <span onClick={(e) => e.stopPropagation()}><Switch checked={item.toggle.value} onChange={(v) => { item.toggle!.set(v); force((n) => n + 1); }} /></span>}
    </button>
  );

  return (
    <div className="ap" onKeyDown={(e) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); if (trail.length) setTrail(trail.slice(0, -1)); else done(); }
    }}>
      <div className="ap-search">
        <Search size={14} />
        <input ref={input} value={query} placeholder={open ? `Search ${open.title.toLowerCase()}…` : "Search actions…"} onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && found[0]) { e.preventDefault(); run(found[0]); } }} />
      </div>
      <div className="ap-list">
        {q !== "" ? (
          <>{found.map((it, i) => row(it, i, i === 0))}{found.length === 0 && <div className="ap-none">No matching actions</div>}</>
        ) : open ? (
          <>
            <button type="button" className="ap-back" onClick={() => setTrail(trail.slice(0, -1))}><ChevronLeft size={14} />{open.title}</button>
            {(open.sub ?? []).map((it, i) => row(it, i))}
          </>
        ) : sections.map((s, si) => (
          <div key={si} style={{ display: "contents" }}>
            {si > 0 && <div className="divider" />}
            {s.title && <div className="ap-sec">{s.title}</div>}
            {s.items.map((it, i) => row(it, i))}
          </div>
        ))}
      </div>
      {footer.length > 0 && <div className="ap-foot">{footer.map((f) => <span key={f}>{f}</span>)}</div>}
    </div>
  );
}

/** The action panel in a popover at `anchor`. */
export function ActionPanelPopover({ anchor, align, ...props }: ActionPanelProps & { anchor: Anchor; align?: "start" | "end" }) {
  const done = props.onClose ?? props.close ?? (() => {});
  return <Popover anchor={anchor} onClose={done} align={align} style={{ padding: 0 }}><ActionPanel {...props} /></Popover>;
}
