// Shared building blocks. Import from "@/ui". Styles in ui.css (imported by each window root).
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type CSSProperties, type ButtonHTMLAttributes, type MouseEvent as RMouseEvent } from "react";
import { createPortal } from "react-dom";
import { create } from "zustand";
import { X } from "lucide-react";

export const cx = (...a: (string | false | null | undefined)[]) => a.filter(Boolean).join(" ");

/** tag / calendar colour names (Tag.color) to CSS */
export const TAG_COLORS = ["red", "orange", "yellow", "green", "mint", "teal", "blue", "indigo", "purple", "pink", "brown", "gray"] as const;
export const tagColor = (name: string) => `var(--t-${TAG_COLORS.includes(name as never) ? name : "blue"})`;

// ---------- Buttons ----------
type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "danger" | "quiet"; size?: "sm" | "lg"; icon?: ReactNode };
export function Button({ variant, size, icon, className, children, ...rest }: BtnProps) {
  return <button type="button" className={cx("btn", variant, size, className)} {...rest}>{icon}{children}</button>;
}
export function IconButton({ title, on, className, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { on?: boolean }) {
  return <button type="button" title={title} aria-label={title} className={cx("iconbtn", on && "on", className)} {...rest}>{children}</button>;
}
export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label?: string }) {
  return <button type="button" role="switch" aria-checked={checked} aria-label={label} className="switch" onClick={() => onChange(!checked)} />;
}
export function Segmented<T extends string | number>({ value, options, onChange }: { value: T; options: { value: T; label: ReactNode; title?: string }[]; onChange: (v: T) => void }) {
  return <div className="seg" role="group">{options.map((o) => <button key={String(o.value)} type="button" title={o.title} aria-pressed={o.value === value} onClick={() => onChange(o.value)}>{o.label}</button>)}</div>;
}
export function Select<T extends string | number>({ value, options, onChange, className }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; className?: string }) {
  return <select className={cx("select", className)} value={String(value)} onChange={(e) => { const o = options.find((x) => String(x.value) === e.target.value); if (o) onChange(o.value); }}>{options.map((o) => <option key={String(o.value)} value={String(o.value)}>{o.label}</option>)}</select>;
}
export function Chip({ color, children, onClick, style }: { color?: string; children: ReactNode; onClick?: () => void; style?: CSSProperties }) {
  return <span className="chip" onClick={onClick} style={{ ...(color ? { background: `color-mix(in srgb, ${tagColor(color)} 18%, transparent)`, color: tagColor(color) } : null), ...style }}>{children}</span>;
}
export const Kbd = ({ children }: { children: ReactNode }) => <span className="kbd">{children}</span>;
export const Spinner = () => <span className="spinner" role="progressbar" />;

// ---------- Avatar ----------
const AV_COLORS = ["#ff3b30", "#ff9500", "#34c759", "#00c7be", "#007aff", "#5856d6", "#af52de", "#ff2d55"];
export function Avatar({ name, src, size = 28 }: { name: string; src?: string | null; size?: number }) {
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "?";
  const hue = AV_COLORS[[...name].reduce((a, c) => a + c.charCodeAt(0), 0) % AV_COLORS.length];
  return <span className="avatar" style={{ width: size, height: size, fontSize: size * 0.4, background: src ? undefined : hue, backgroundImage: src ? `url(${src})` : undefined }}>{src ? "" : initials}</span>;
}

// ---------- Sheet (modal) ----------
export function Sheet({ title, onClose, children, footer, width = 460 }: { title?: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode; width?: number }) {
  useEffect(() => { const h = (e: KeyboardEvent) => { if (e.key === "Escape") { if (document.querySelector(".popover")) return; /* a menu over the sheet takes the first Escape */ e.stopPropagation(); onClose(); } }; window.addEventListener("keydown", h, true); return () => window.removeEventListener("keydown", h, true); }, [onClose]);
  return createPortal(
    <div className="scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="sheet" style={{ width }} role="dialog" aria-modal="true">
        {title !== undefined && <div className="sheet-head"><span>{title}</span><IconButton title="Close" onClick={onClose}><X size={16} /></IconButton></div>}
        <div className="sheet-body">{children}</div>
        {footer && <div className="sheet-foot">{footer}</div>}
      </div>
    </div>, document.body);
}

// ---------- Popover & Menu ----------
export interface Anchor { x: number; y: number; w?: number; h?: number }
export const anchorOf = (el: Element): Anchor => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.bottom + 4, w: r.width, h: r.height }; };
export function Popover({ anchor, onClose, children, align = "start", style }: { anchor: Anchor; onClose: () => void; children: ReactNode; align?: "start" | "end"; style?: CSSProperties }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: anchor.x, top: anchor.y });
  useLayoutEffect(() => {
    const el = ref.current; if (!el) return;
    const r = el.getBoundingClientRect();
    let left = align === "end" ? anchor.x + (anchor.w ?? 0) - r.width : anchor.x;
    let top = anchor.y;
    if (left + r.width > window.innerWidth - 8) left = window.innerWidth - r.width - 8;
    if (top + r.height > window.innerHeight - 8) top = Math.max(8, anchor.y - r.height - (anchor.h ?? 0) - 8);
    setPos({ left: Math.max(8, left), top: Math.max(8, top) });
  }, [anchor, align]);
  useEffect(() => {
    const down = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) onClose(); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { if (ref.current?.querySelector(".ap-back")) return; /* an action panel inside a submenu takes this Esc to go back */ e.stopPropagation(); onClose(); } };
    window.addEventListener("mousedown", down, true); window.addEventListener("keydown", key, true); window.addEventListener("blur", onClose);
    return () => { window.removeEventListener("mousedown", down, true); window.removeEventListener("keydown", key, true); window.removeEventListener("blur", onClose); };
  }, [onClose]);
  return createPortal(<div ref={ref} className="popover" style={{ ...pos, ...style }} onClick={(e) => e.stopPropagation()} onContextMenu={(e) => e.stopPropagation()}>{children}</div>, document.body);
}

export interface MenuEntry { label?: string; icon?: ReactNode; hint?: string; danger?: boolean; disabled?: boolean; checked?: boolean; onSelect?: () => void; separator?: boolean; header?: string; /** submenu items shown inline under a header */ }
export function Menu({ anchor, entries, onClose, align }: { anchor: Anchor; entries: MenuEntry[]; onClose: () => void; align?: "start" | "end" }) {
  return (
    <Popover anchor={anchor} onClose={onClose} align={align}>
      {entries.map((e, i) =>
        e.separator ? <div key={i} className="divider" /> :
        e.header ? <div key={i} className="menu-label">{e.header}</div> :
        <div key={i} role="menuitem" aria-disabled={e.disabled} className={cx("menu-item", e.danger && "danger")} onClick={() => { onClose(); e.onSelect?.(); }}>
          {e.icon}<span className="grow">{e.label}</span>{e.checked && <span>✓</span>}{e.hint && <span className="hint">{e.hint}</span>}
        </div>)}
    </Popover>
  );
}
/** Hook: right-click / button menus. `const [menu, openMenu] = useMenu(() => entries)`; render `{menu}`; call `openMenu(event)`. */
export function useMenu(build: () => MenuEntry[]) {
  const [anchor, setAnchor] = useState<Anchor | null>(null);
  const open = useCallback((e: RMouseEvent) => { e.preventDefault(); e.stopPropagation(); const t = e.currentTarget as Element; setAnchor(e.type === "contextmenu" ? { x: e.clientX, y: e.clientY } : anchorOf(t)); }, []);
  const node = anchor ? <Menu anchor={anchor} entries={build()} onClose={() => setAnchor(null)} /> : null;
  return [node, open] as const;
}

// ---------- Toast ----------
interface ToastItem { id: number; text: string; action?: { label: string; run: () => void } }
const useToasts = create<{ items: ToastItem[]; push: (t: Omit<ToastItem, "id">, ms: number) => void }>((set) => ({
  items: [],
  push: (t, ms) => { const id = Date.now() + Math.random(); set((s) => ({ items: [...s.items, { ...t, id }] })); setTimeout(() => set((s) => ({ items: s.items.filter((x) => x.id !== id) })), ms); },
}));
/** toast("Task done", { undo: () => ... }) */
export function toast(text: string, o?: { action?: { label: string; run: () => void }; ms?: number }) { useToasts.getState().push({ text, action: o?.action }, o?.ms ?? 3500); }
export function Toasts() {
  const items = useToasts((s) => s.items);
  return <div className="toasts">{items.map((t) => <div key={t.id} className="toast"><span>{t.text}</span>{t.action && <button onClick={t.action.run}>{t.action.label}</button>}</div>)}</div>;
}

// ---------- Settings pane pieces ----------
export function PaneHeader({ title, subtitle }: { title: string; subtitle?: string }) { return <><h1 className="pane-title">{title}</h1>{subtitle && <p className="pane-sub">{subtitle}</p>}<hr className="pane-rule" /></>; }
export function Group({ title, children }: { title?: string; children: ReactNode }) { return <section className="group">{title && <div className="group-title">{title}</div>}{children}</section>; }
export function Row({ label, desc, children }: { label: ReactNode; desc?: ReactNode; children?: ReactNode }) {
  return <div className="row"><div><div className="label">{label}</div>{desc && <div className="desc">{desc}</div>}</div><div className="control">{children}</div></div>;
}
export function Tile({ color, children }: { color: string; children: ReactNode }) { return <span className="tile" style={{ background: color }}>{children}</span>; }

// ---------- a modal confirm ----------
const ConfirmCtx = createContext<null>(null);
export function useConfirm() {
  const [state, setState] = useState<{ text: string; ok: string; run: () => void } | null>(null);
  const node = state ? <Sheet title={undefined} width={380} onClose={() => setState(null)} footer={<><Button onClick={() => setState(null)}>Cancel</Button><Button variant="danger" onClick={() => { const r = state.run; setState(null); r(); }}>{state.ok}</Button></>}><p style={{ margin: "14px 0 4px" }}>{state.text}</p></Sheet> : null;
  return [node, (text: string, ok: string, run: () => void) => setState({ text, ok, run })] as const;
}
void ConfirmCtx;
