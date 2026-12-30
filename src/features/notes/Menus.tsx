// Menus of the editor: the searchable action panel (page and block menus, ActionPanel.swift), the "/" block menu,
// the "[[" / "@" link picker (MentionPicker, NoteBlocks.swift), colour swatches and the icon picker.
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  AlignLeft, Heading1, Heading2, Heading3, List, ListOrdered, SquareCheck, Quote, Code2, Lightbulb, Minus, ListChecks, Calendar,
  FileText, Image as ImageIcon, Table2, FilePlus2, ListTree, SquareChevronRight, Table, Link2, ChevronLeft, ChevronRight, Search, Check,
} from "lucide-react";
import { Popover, Switch, cx, type Anchor } from "@/ui";
import {
  BLOCK_KINDS, blockKindTitle, ancestorsOf, parsePageReminder, pageReminderLabel, pageReminderUrl, addDays, startOfDay, nextWeekday,
  localizedContains,
} from "@/core";
import type { BlockKind, UUID } from "@/core/types";
import { useWorkspace } from "@/store/workspace";
import { colorBackground, colorText, colorTitle, COLOR_NAMES, slashMatches } from "./model";

// ---------------------------------------------------------------- block icons

export function KindIcon({ kind, size = 15 }: { kind: BlockKind; size?: number }) {
  const p = { size, strokeWidth: 1.8 };
  switch (kind) {
    case "text": return <AlignLeft {...p} />;
    case "heading1": return <Heading1 {...p} />;
    case "heading2": return <Heading2 {...p} />;
    case "heading3": return <Heading3 {...p} />;
    case "bullet": return <List {...p} />;
    case "numbered": return <ListOrdered {...p} />;
    case "todo": return <SquareCheck {...p} />;
    case "quote": return <Quote {...p} />;
    case "code": return <Code2 {...p} />;
    case "callout": return <Lightbulb {...p} />;
    case "divider": return <Minus {...p} />;
    case "task": return <ListChecks {...p} />;
    case "event": return <Calendar {...p} />;
    case "note": return <FileText {...p} />;
    case "image": return <ImageIcon {...p} />;
    case "database": return <Table2 {...p} />;
    case "page": return <FilePlus2 {...p} />;
    case "toc": return <ListTree {...p} />;
    case "toggle": return <SquareChevronRight {...p} />;
    case "table": return <Table {...p} />;
    case "bookmark": return <Link2 {...p} />;
  }
}

/** The shortcut shown beside a kind in the "/" menu. */
export const SHORTCUT_HINT: Partial<Record<BlockKind, string>> = {
  text: "Ctrl+Alt+0", heading1: "Ctrl+Alt+1", heading2: "Ctrl+Alt+2", heading3: "Ctrl+Alt+3", todo: "Ctrl+Alt+4",
  bullet: "Ctrl+Alt+5", numbered: "Ctrl+Alt+6", toggle: "Ctrl+Alt+7", code: "Ctrl+Alt+8",
};

/** A small picture of a colour: a coloured "A" for text, a tinted square for a background. */
export function Swatch({ name }: { name: string }) {
  const bg = colorBackground(name);
  return (
    <span className="ne-swatch" style={bg ? { background: bg, borderColor: "transparent" } : { color: colorText(name) ?? "var(--text)" }}>
      {bg ? "" : "A"}
    </span>
  );
}

// ---------------------------------------------------------------- action panel

export interface ActionItem {
  title: string;
  icon?: ReactNode;
  keys?: string;
  detail?: string;
  danger?: boolean;
  checked?: boolean;
  swatch?: string;
  run?: () => void;
  toggle?: { value: boolean; set: (v: boolean) => void };
  sub?: ActionItem[];
}
export interface ActionSection { title?: string; items: ActionItem[] }

function flatten(items: ActionItem[]): ActionItem[] {
  return items.flatMap((item) => item.sub ? [item, ...flatten(item.sub).map((c) => ({ ...c, title: `${item.title} › ${c.title}` }))] : [item]);
}

/** A searchable list of actions with their shortcuts: type to narrow it down, Return runs the first match. */
export function ActionPanel({ anchor, sections, footer, start, onClose, align }: {
  anchor: Anchor; sections: ActionSection[]; footer?: string[]; start?: string; onClose: () => void; align?: "start" | "end";
}) {
  const [query, setQuery] = useState("");
  const [trail, setTrail] = useState<ActionItem[]>(() => {
    const s = start ? sections.flatMap((x) => x.items).find((i) => i.title === start) : undefined;
    return s ? [s] : [];
  });
  const [active, setActive] = useState(0);
  const [, force] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { input.current?.focus(); }, [trail.length]);
  const q = query.trim().toLowerCase();
  const open = trail[trail.length - 1];
  const found = q ? flatten(open ? open.sub ?? [] : sections.flatMap((s) => s.items)).filter((i) => i.title.toLowerCase().includes(q)) : [];
  const rows: ActionItem[] = q ? found : open ? open.sub ?? [] : sections.flatMap((s) => s.items);

  const run = (item: ActionItem) => {
    if (item.sub) { setQuery(""); setTrail([...trail, item]); setActive(0); return; }
    if (item.toggle) { item.toggle.set(!item.toggle.value); item.toggle.value = !item.toggle.value; force((n) => n + 1); return; }
    onClose();
    item.run?.();
  };
  const row = (item: ActionItem, i: number) => (
    <div key={item.title + i} role="menuitem" className={cx("ap-row", i === active && "active", item.danger && "danger")}
      onMouseEnter={() => setActive(i)} onMouseDown={(e) => e.preventDefault()} onClick={() => run(item)}>
      <span className="ap-icon">{item.swatch !== undefined ? <Swatch name={item.swatch} /> : item.icon}</span>
      <span className="ap-title">{item.title}</span>
      {item.checked && <Check size={14} className="ap-check" />}
      {item.detail && <span className="ap-detail">{item.detail}</span>}
      {item.keys && <span className="ap-keys">{item.keys}</span>}
      {item.sub && <ChevronRight size={13} className="ap-chev" />}
      {item.toggle && <span onClick={(e) => e.stopPropagation()}><Switch checked={item.toggle.value} onChange={() => run(item)} label={item.title} /></span>}
    </div>
  );
  let index = 0;
  return (
    <Popover anchor={anchor} onClose={onClose} align={align}>
      <div className="ap">
        <div className="ap-search">
          <Search size={14} />
          <input ref={input} value={query} placeholder={open ? `Search ${open.title.toLowerCase()}…` : "Search actions…"}
            onChange={(e) => { setQuery(e.target.value); setActive(0); }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(a + 1, rows.length - 1)); }
              else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
              else if (e.key === "Enter") { e.preventDefault(); const it = rows[active]; if (it) run(it); }
              else if (e.key === "Escape" && trail.length > 0) { e.preventDefault(); e.stopPropagation(); setTrail(trail.slice(0, -1)); setActive(0); }
              else if (e.key === "Backspace" && query === "" && trail.length > 0) { setTrail(trail.slice(0, -1)); setActive(0); }
            }} />
        </div>
        <div className="ap-list">
          {q ? (
            <>{found.map((it) => row(it, index++))}{found.length === 0 && <div className="ap-empty">No matching actions</div>}</>
          ) : open ? (
            <>
              <div className="ap-back" onClick={() => { setTrail(trail.slice(0, -1)); setActive(0); }}><ChevronLeft size={14} />{open.title}</div>
              {(open.sub ?? []).map((it) => row(it, index++))}
            </>
          ) : sections.map((s, si) => (
            <div key={si}>
              {si > 0 && <div className="divider" />}
              {s.title && <div className="menu-label">{s.title}</div>}
              {s.items.map((it) => row(it, index++))}
            </div>
          ))}
        </div>
        {footer && footer.length > 0 && <><div className="divider" /><div className="ap-foot">{footer.map((f) => <div key={f}>{f}</div>)}</div></>}
      </div>
    </Popover>
  );
}

/** Colour choices as action items: Default, then text colours, then backgrounds. */
export function colorItems(current: string | null, pick: (name: string) => void): ActionItem[] {
  const names = ["", ...COLOR_NAMES, ...COLOR_NAMES.map((n) => n + "_bg")];
  return names.map((n) => ({ title: colorTitle(n), swatch: n, checked: current === n, run: () => pick(n) }));
}

// ---------------------------------------------------------------- the "/" menu

/** Kinds offered by "/" (all of them, in the Mac's order). */
export const SLASH_KINDS: BlockKind[] = BLOCK_KINDS;

export function slashList(query: string): BlockKind[] { return slashMatches(SLASH_KINDS, blockKindTitle, query); }

export function SlashMenu({ anchor, query, index, onPick, onHover, onClose }: {
  anchor: Anchor; query: string; index: number; onPick: (k: BlockKind) => void; onHover: (i: number) => void; onClose: () => void;
}) {
  const kinds = slashList(query);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => { list.current?.querySelector(".active")?.scrollIntoView({ block: "nearest" }); }, [index]);
  return (
    <Popover anchor={anchor} onClose={onClose}>
      <div className="slash" ref={list} onMouseDown={(e) => e.preventDefault()}>
        <div className="menu-label">{query ? `“${query}”` : "Basic blocks"}</div>
        {kinds.map((k, i) => (
          <div key={k} className={cx("slash-row", i === index && "active")} onMouseEnter={() => onHover(i)} onClick={() => onPick(k)}>
            <span className="slash-icon"><KindIcon kind={k} size={16} /></span>
            <span className="grow">{blockKindTitle(k)}</span>
            {SHORTCUT_HINT[k] && <span className="hint">{SHORTCUT_HINT[k]}</span>}
          </div>
        ))}
        {kinds.length === 0 && <div className="ap-empty">No matching block</div>}
      </div>
    </Popover>
  );
}

// ---------------------------------------------------------------- "[[" and "@"

interface Choice { id: string; icon: string; title: string; detail: string; label: string; url: string }

const fmt = (d: Date, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(undefined, o).format(d);
const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** A loose match score (letters in order), higher is better; null when the letters aren't all there. */
function fuzzy(text: string, q: string): number | null {
  const t = text.toLowerCase(), s = q.toLowerCase();
  if (t.includes(s)) return 100 - t.indexOf(s);
  let i = 0, score = 0;
  for (const ch of s) { const j = t.indexOf(ch, i); if (j < 0) return null; score += j === i ? 2 : 1; i = j + 1; }
  return score;
}

/** The menu behind "[[" and "@": pages to link (or a new one), and for "@" days and reminders too. */
export function MentionPicker({ anchor, current, dates, onPick, onClose, onNewPage }: {
  anchor: Anchor; current: UUID; dates: boolean; onPick: (label: string, url: string) => void; onClose: () => void;
  onNewPage: (title: string) => { id: UUID; title: string };
}) {
  const ws = useWorkspace((s) => s.ws);
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { input.current?.focus(); }, []);

  const list = useMemo(() => {
    const q = query.trim();
    const out: Choice[] = [];
    if (dates) {
      const lower = q.toLowerCase();
      const times: [string, Date][] = [];
      const typed = q ? parsePageReminder(q) : null;
      if (typed) times.push(["Remind me", typed]);
      if (q === "" || "remind".startsWith(lower) || (lower.startsWith("remind") && times.length === 0)) {
        const now = new Date();
        times.push(["Remind me in 1 hour", new Date(now.getTime() + 3600_000)]);
        const evening = new Date(now); evening.setHours(18, 0, 0, 0);
        if (evening > now) times.push(["Remind me this evening", evening]);
        const morning = addDays(new Date(now), 1); morning.setHours(9, 0, 0, 0);
        times.push(["Remind me tomorrow", morning]);
      }
      for (const [name, time] of times) {
        const label = pageReminderLabel(time);
        out.push({ id: `r-${name}-${time.getTime()}`, icon: "⏰", title: name === "Remind me" ? `Remind me ${label}` : name,
          detail: fmt(time, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }), label: "⏰ " + label, url: pageReminderUrl(time) });
      }
      const today = startOfDay(new Date());
      const days: [string, Date][] = [["Today", today], ["Tomorrow", addDays(today, 1)], ["Yesterday", addDays(today, -1)],
        ["Next Monday", nextWeekday(2, today, true)], ["In a week", addDays(today, 7)]];
      for (const [name, day] of days) {
        if (q && fuzzy(name, q) === null) continue;
        out.push({ id: "d-" + name, icon: "📅", title: name, detail: fmt(day, { weekday: "long", month: "long", day: "numeric" }),
          label: fmt(day, { weekday: "short", month: "short", day: "numeric" }), url: `plume://date/${isoDay(day)}` });
      }
    }
    const notes = ws.notes.filter((n) => n.id !== current);
    let ranked = notes;
    if (q === "") {
      const recent = ws.recent.map((id) => notes.find((n) => n.id === id)).filter((n): n is (typeof notes)[number] => !!n);
      ranked = [...recent, ...notes.filter((n) => !recent.includes(n))];
    } else {
      ranked = notes.map((n) => [n, fuzzy(n.title || "Untitled", q) ?? (localizedContains(n.title, q) ? 1 : null)] as const)
        .filter((x): x is readonly [typeof notes[number], number] => x[1] !== null).sort((a, b) => b[1] - a[1]).map((x) => x[0]);
    }
    for (const n of ranked.slice(0, 8)) {
      const title = n.title || "Untitled";
      out.push({ id: n.id, icon: n.icon, title, detail: ancestorsOf(ws, n.id).map((a) => a.title || "Untitled").join(" / "), label: title, url: `plume://note/${n.id}` });
    }
    if (q) out.push({ id: "new", icon: "➕", title: `New page “${q}”`, detail: "inside this page", label: q, url: "new" });
    return out;
  }, [ws, query, dates, current]);

  const choose = (i: number) => {
    const c = list[i];
    if (!c) return;
    if (c.url === "new") { const page = onNewPage(c.label); onPick(page.title, `plume://note/${page.id}`); }
    else onPick(c.label, c.url);
  };
  return (
    <Popover anchor={anchor} onClose={onClose}>
      <div className="mention">
        <input ref={input} className="mention-input" value={query}
          placeholder={dates ? "Link a page or a day, or “remind tomorrow 9am”…" : "Link to a page…"}
          onChange={(e) => { setQuery(e.target.value); setChosen(0); }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") { e.preventDefault(); setChosen((c) => Math.min(c + 1, Math.max(0, list.length - 1))); }
            else if (e.key === "ArrowUp") { e.preventDefault(); setChosen((c) => Math.max(c - 1, 0)); }
            else if (e.key === "Enter") { e.preventDefault(); choose(chosen); }
          }} />
        <div className="divider" />
        {list.length === 0 && <div className="ap-empty">No pages yet</div>}
        {list.map((c, i) => (
          <div key={c.id} className={cx("mention-row", i === chosen && "active")} onMouseEnter={() => setChosen(i)} onMouseDown={(e) => e.preventDefault()} onClick={() => choose(i)}>
            <span className="mention-icon">{c.icon}</span>
            <span className="mention-text"><span className="mention-title">{c.title}</span>{c.detail && <span className="mention-detail">{c.detail}</span>}</span>
          </div>
        ))}
      </div>
    </Popover>
  );
}

// ---------------------------------------------------------------- icons (emoji) picker

export const NOTE_ICONS = ["📝", "💡", "📌", "📚", "🗓️", "✅", "🎯", "🧠", "💼", "🏠", "✈️", "🛒", "🎨", "🎵", "❤️", "⭐️", "🔥", "🌱", "☕️", "🧪"];
export const MORE_ICONS = ["📄", "📒", "📓", "📔", "📕", "📗", "📘", "📙", "🗒️", "🗂️", "📁", "📊", "📈", "🧾", "🔖", "🏷️", "💬", "📣", "🔔", "⏰",
  "🚀", "⚡️", "🌟", "🌈", "☀️", "🌙", "🍀", "🌍", "🏔️", "🏖️", "🍎", "🍕", "🎁", "🎉", "🏆", "🎓", "💻", "📱", "🔧", "🧩",
  "🐶", "🐱", "🦊", "🐼", "🦄", "🐝", "👋", "🙌", "👀", "🤝", "💪", "🧘", "🏃", "🚲", "🎮", "📷", "🎬", "✏️", "🖋️", "🔒"];
export const CALLOUT_ICONS = ["💡", "📌", "⚠️", "✅", "❗️", "ℹ️", "🔥", "🎯", "🧠", "📣", "🚧", "💬", "⭐️", "🗓️", "🔒"];

export function EmojiPicker({ anchor, icons, onPick, onClose, onRemove }: { anchor: Anchor; icons: string[]; onPick: (e: string) => void; onClose: () => void; onRemove?: () => void }) {
  const [custom, setCustom] = useState("");
  return (
    <Popover anchor={anchor} onClose={onClose}>
      <div className="emoji">
        <div className="emoji-grid">
          {icons.map((e) => <button key={e} type="button" className="emoji-btn" onClick={() => { onPick(e); onClose(); }}>{e}</button>)}
        </div>
        <div className="emoji-foot">
          <input className="input" style={{ width: 120 }} placeholder="Type or paste…" value={custom} onChange={(e) => setCustom(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && custom.trim()) { onPick([...custom.trim()].slice(0, 2).join("")); onClose(); } }} />
          <span className="faint" style={{ fontSize: 12 }}>Win + . for all emoji</span>
          {onRemove && <button type="button" className="btn quiet sm" onClick={() => { onRemove(); onClose(); }}>Remove</button>}
        </div>
      </div>
    </Popover>
  );
}
