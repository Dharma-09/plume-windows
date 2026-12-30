// Pure helpers of the notes editor (no React, no Tauri): markdown and HTML export, paste conversion, inline styling runs,
// list numbering and the key-handling decisions of BlockText/BlockRow. Ports of Markdown/WebPage (NoteEditor.swift,
// Share.swift), BlockColor (NoteBlocks.swift) and the keyboard rules of BlockText.swift. Tested in notes.test.ts.
import {
  blockShortcut, codeTokens, findInNote, inlineSpans, isWriting, linkPreviewFromText, makeBlock, numberAt, pageReminderDate,
  parseBlock, TableGrid, withoutColor, codeLanguage, isUUID, headingLevel,
} from "@/core";
import type { Block, BlockKind, Note } from "@/core/types";
import type { NSRange } from "@/core/text";

// ---------------------------------------------------------------- block colours (NoteBlocks.swift BlockColor)

export const COLOR_NAMES = ["gray", "brown", "orange", "yellow", "green", "blue", "purple", "pink", "red"] as const;
/** "" (default), then the text colours, then the backgrounds. */
export const COLOR_MENU: string[] = ["", ...COLOR_NAMES, ...COLOR_NAMES.map((n) => n + "_bg")];

export function colorTitle(name: string): string {
  if (name === "") return "Default";
  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
  return name.endsWith("_bg") ? cap(name.slice(0, -3)) + " background" : cap(name);
}
const known = (n: string) => (COLOR_NAMES as readonly string[]).includes(n);
/** The CSS colour of a block's text, or null. */
export function colorText(name: string): string | null { return !name.endsWith("_bg") && known(name) ? `var(--c-${name})` : null; }
/** The CSS background of a block, or null. */
export function colorBackground(name: string): string | null {
  if (!name.endsWith("_bg")) return null;
  const base = name.slice(0, -3);
  return known(base) ? `var(--c-${base}-bg)` : null;
}

// ---------------------------------------------------------------- numbering

/** The number of every numbered item, in one pass (same rule as core `numberAt`; 0 for blocks that aren't numbered). */
export function listNumbers(blocks: readonly Block[]): number[] {
  const counters: number[] = [];
  return blocks.map((b) => {
    const d = b.indent;
    counters.length = Math.min(counters.length, d + 1);
    if (b.kind === "numbered") { counters[d] = (counters[d] ?? 0) + 1; return counters[d]; }
    counters[d] = 0;
    return 0;
  });
}

// ---------------------------------------------------------------- markdown out (NoteEditor.swift Markdown)

/** Blocks as markdown lines, nested blocks indented two spaces a level. */
export function blocksMarkdown(list: readonly Block[]): string {
  const lines: string[] = [];
  const page = { blocks: list as Block[] } as Note;
  list.forEach((original, i) => {
    const b = { ...original };
    if (b.kind !== "code") b.text = withoutColor(b.text);
    const n = numberAt(page, i);
    const pad = "  ".repeat(b.indent);
    const before = lines.length;
    switch (b.kind) {
      case "heading1": lines.push(`# ${b.text}`); break;
      case "heading2": lines.push(`## ${b.text}`); break;
      case "heading3": lines.push(`### ${b.text}`); break;
      case "bullet": lines.push(`- ${b.text}`); break;
      case "numbered": lines.push(`${n}. ${b.text}`); break;
      case "todo": case "task": lines.push(`- [${b.checked ? "x" : " "}] ${b.text}`); break;
      case "quote": lines.push(`> ${b.text}`); break;
      case "code": lines.push("```" + codeLanguage(b).toLowerCase() + "\n" + b.text + "\n```"); break;
      case "divider": lines.push("---"); break;
      case "image":
        { const ref: string = b.ref ?? "";
          if ((isUUID as (s: string) => boolean)(ref)) lines.push(`![${b.text}](Attachments/${ref.toUpperCase()}.png)`);
          else if (ref) lines.push(`![${b.text}](${ref.startsWith("data:") ? "image" : ref})`); }
        break;
      case "database": lines.push("[Linked database]"); break;
      case "page": lines.push(`📄 ${b.text}`); break;
      case "toc": break;
      case "toggle": lines.push(`- ${b.text}`); break;
      case "table": lines.push(TableGrid.fromText(b.text).markdown); break;
      case "bookmark": lines.push(`[${linkPreviewFromText(b.text).title}](${b.ref ?? ""})`); break;
      case "callout": lines.push(`> ${b.ref ?? "💡"} ${b.text}`); break;
      default: lines.push(b.text);
    }
    if (lines.length > before) lines[before] = pad + lines[before];
  });
  return lines.join("\n");
}

/** Plain markdown of a note, for copying out. */
export function noteMarkdown(note: Note): string { return `# ${note.title}\n\n` + blocksMarkdown(note.blocks); }

/** A title usable as a file name. */
export function fileName(note: Pick<Note, "title">, ext: string): string {
  return (note.title === "" ? "Untitled" : note.title).replace(/[\\/:*?"<>|]/g, "-").trim().slice(0, 120) + "." + ext;
}

// ---------------------------------------------------------------- HTML out (Share.swift WebPage)

export function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** **bold**, *italic*, `code`, ~~struck~~ and [words](https://…) links; anything else stays plain text. */
export function inlineHtml(raw: string): string {
  let s = escapeHtml(raw);
  const rules: [RegExp, string][] = [
    [/`([^`]+)`/g, "<code>$1</code>"],
    [/\*\*([^*]+)\*\*/g, "<strong>$1</strong>"],
    [/(?<![*\w])\*([^*]+)\*(?![*\w])/g, "<em>$1</em>"],
    [/~~([^~]+)~~/g, "<del>$1</del>"],
    [/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2">$1</a>'],
    [/\[([^\]]+)\]\([a-z]+:\/\/[^)\s]*\)/g, "$1"],
  ];
  for (const [re, t] of rules) s = s.replace(re, t);
  return s;
}

const WEB_STYLE = `:root { color-scheme: light dark; }
body { font: 17px/1.6 "Segoe UI", system-ui, -apple-system, sans-serif; max-width: 720px; margin: 56px auto; padding: 0 24px; }
h1, h2, h3 { line-height: 1.25; } img { max-width: 100%; border-radius: 8px; }
blockquote { border-left: 3px solid currentColor; margin: 0; padding-left: 16px; opacity: .85; }
.callout { background: rgba(127,127,127,.12); border-radius: 8px; padding: 12px 16px; }
pre { background: rgba(127,127,127,.12); padding: 12px; border-radius: 8px; overflow-x: auto; }
ul.todo { list-style: none; padding-left: 4px; } table { border-collapse: collapse; }
td { border: 1px solid rgba(127,127,127,.35); padding: 6px 10px; } figcaption { font-size: 14px; opacity: .7; }`;

/** The body of a page as HTML (no <html> wrapper). `image` turns an image ref into a src (data URL), or null to leave it out. */
export function noteBodyHtml(note: Note, image: (ref: string | null | undefined) => string | null): string {
  let body = "";
  let list: string | null = null;
  const closeList = () => { if (list) { body += `</${list.split(" ")[0]}>\n`; list = null; } };
  const open = (tag: string) => { if (list !== tag) { closeList(); body += `<${tag}>\n`; list = tag; } };
  for (const b of note.blocks) {
    const text = b.kind === "code" ? escapeHtml(b.text) : inlineHtml(withoutColor(b.text));
    switch (b.kind) {
      case "bullet": case "toggle": open("ul"); body += `<li>${text}</li>\n`; continue;
      case "numbered": open("ol"); body += `<li>${text}</li>\n`; continue;
      case "todo": case "task": open('ul class="todo"'); body += `<li><input type="checkbox" disabled${b.checked ? " checked" : ""}> ${text}</li>\n`; continue;
    }
    closeList();
    switch (b.kind) {
      case "heading1": body += `<h1>${text}</h1>\n`; break;
      case "heading2": body += `<h2>${text}</h2>\n`; break;
      case "heading3": body += `<h3>${text}</h3>\n`; break;
      case "quote": body += `<blockquote>${text}</blockquote>\n`; break;
      case "callout": body += `<div class="callout">${text}</div>\n`; break;
      case "code": body += `<pre><code>${text}</code></pre>\n`; break;
      case "divider": body += "<hr>\n"; break;
      case "image": {
        const src = image(b.ref);
        if (src) body += `<figure><img src="${escapeHtml(src)}" alt="${escapeHtml(b.text)}">` + (b.text === "" ? "" : `<figcaption>${escapeHtml(b.text)}</figcaption>`) + "</figure>\n";
        break;
      }
      case "table":
        body += "<table>" + b.text.split("\n").filter((r) => r !== "").map((row) => "<tr>" + row.split("\t").map((c) => `<td>${inlineHtml(c)}</td>`).join("") + "</tr>").join("") + "</table>\n";
        break;
      case "database": case "toc": case "event": case "note": case "page": case "bookmark": break;
      default: if (b.text !== "") body += `<p>${text}</p>\n`;
    }
  }
  closeList();
  return body;
}

/** A page as one self-contained HTML file: plain styling, pictures inlined, nothing loaded from elsewhere. */
export function webPageHtml(note: Note, image: (ref: string | null | undefined) => string | null): string {
  const title = escapeHtml(note.title === "" ? "Untitled" : note.title);
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>
${WEB_STYLE}
</style></head>
<body><h1>${escapeHtml(note.icon)} ${title}</h1>
${noteBodyHtml(note, image)}</body></html>
`;
}

// ---------------------------------------------------------------- paste in

/** Lines of pasted plain text (Windows line ends too). */
export function textLines(value: string): string[] { return value.replace(/\r\n?/g, "\n").split("\n"); }

/**
 * Pasted HTML (from a browser, Word, Google Docs…) as markdown lines that `splitBlock`/`parseBlock` turn into blocks:
 * headings, lists (nested by two spaces), to-dos, quotes, code, bold/italic/strike/code/links inline. Needs a DOM (DOMParser).
 */
export function htmlToMarkdownLines(html: string): string[] {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const lines: string[] = [];
  let current = "";
  const flush = () => { const t = current.replace(/[ \t ]+/g, " ").trim(); if (t !== "") lines.push(t); current = ""; };
  const push = (line: string) => { flush(); lines.push(line); };

  const inline = (node: Node): string => {
    if (node.nodeType === 3) return (node.textContent ?? "").replace(/\s+/g, " ");
    if (node.nodeType !== 1) return "";
    const el = node as HTMLElement;
    const tag = el.tagName.toLowerCase();
    if (tag === "br") return "\n";
    if (tag === "img" || tag === "style" || tag === "script") return "";
    const inner = Array.from(el.childNodes).map(inline).join("");
    const style = el.getAttribute("style") ?? "";
    const wrap = (m: string) => { const t = inner.trim(); if (t === "") return inner; const lead = inner.match(/^\s*/)![0], tail = inner.match(/\s*$/)![0]; return lead + m + t + m + tail; };
    if (tag === "b" || tag === "strong" || /font-weight:\s*(bold|[6-9]00)/.test(style)) { if (tag === "b" && /font-weight:\s*normal/.test(style)) return inner; return wrap("**"); }
    if (tag === "i" || tag === "em" || /font-style:\s*italic/.test(style)) return wrap("*");
    if (tag === "s" || tag === "del" || tag === "strike" || /line-through/.test(style)) return wrap("~~");
    if (tag === "code" || tag === "kbd") return inner.trim() === "" ? inner : "`" + inner + "`";
    if (tag === "a") {
      const href = el.getAttribute("href") ?? "";
      const t = inner.trim();
      return /^(https?:|mailto:|plume:)/i.test(href) && t !== "" ? `[${t.replace(/[[\]]/g, "")}](${href})` : inner;
    }
    return inner;
  };

  const block = (node: Node, depth: number) => {
    if (node.nodeType === 3) { current += (node.textContent ?? "").replace(/\s+/g, " "); return; }
    if (node.nodeType !== 1) return;
    const el = node as HTMLElement;
    const tag = el.tagName.toLowerCase();
    const pad = "  ".repeat(depth);
    const text = () => Array.from(el.childNodes).map(inline).join("").replace(/[ \t ]+/g, " ").trim();
    switch (tag) {
      case "style": case "script": case "head": case "title": case "meta": return;
      case "h1": push("# " + text()); return;
      case "h2": push("## " + text()); return;
      case "h3": case "h4": case "h5": case "h6": push("### " + text()); return;
      case "hr": push("---"); return;
      case "pre": flush(); for (const l of textLines(el.textContent ?? "")) lines.push(l === "" ? "" : l); return;
      case "blockquote": push("> " + text().replace(/\n+/g, " ")); return;
      case "ul": case "ol": {
        flush();
        let n = 0;
        for (const child of Array.from(el.children)) {
          if (child.tagName.toLowerCase() !== "li") { block(child, depth + 1); continue; }
          n++;
          const nested = Array.from(child.childNodes).filter((c) => c.nodeType === 1 && ["ul", "ol"].includes((c as HTMLElement).tagName.toLowerCase()));
          const own = Array.from(child.childNodes).filter((c) => !nested.includes(c));
          const box = (child as HTMLElement).querySelector("input[type=checkbox]") as HTMLInputElement | null;
          const words = own.map(inline).join("").replace(/\s+/g, " ").trim();
          const marker = box ? (box.checked || box.hasAttribute("checked") ? "- [x] " : "- [ ] ") : tag === "ol" ? `${n}. ` : "- ";
          lines.push(pad + marker + words);
          for (const sub of nested) block(sub, depth + 1);
        }
        return;
      }
      case "table": {
        flush();
        const rows = Array.from(el.querySelectorAll("tr")).map((tr) => Array.from(tr.children).map((c) => inline(c).replace(/[\t\n]+/g, " ").trim()));
        for (const r of rows) lines.push("| " + r.join(" | ") + " |");
        return;
      }
      case "p": case "div": case "section": case "article": case "li": case "header": case "footer": case "main": case "figure": case "figcaption": {
        flush();
        const hasBlocks = Array.from(el.children).some((c) => /^(p|div|ul|ol|h[1-6]|table|pre|blockquote|hr|section|article)$/i.test(c.tagName));
        if (hasBlocks) { for (const c of Array.from(el.childNodes)) block(c, depth); flush(); }
        else { const t = text(); for (const l of t.split("\n")) { const x = l.trim(); if (x !== "") lines.push(x); } }
        return;
      }
      case "br": flush(); return;
      default:
        if (["span", "b", "strong", "i", "em", "a", "code", "s", "del", "u", "font", "sup", "sub", "mark", "small"].includes(tag)) { current += inline(el); return; }
        for (const c of Array.from(el.childNodes)) block(c, depth);
    }
  };
  for (const c of Array.from(doc.body.childNodes)) block(c, 0);
  flush();
  // markdown tables pasted from HTML become a table block's tab-separated text later; keep them as lines here
  return lines;
}

/** Whether pasted HTML carries structure worth converting (else the plain text is used). */
export function htmlHasStructure(html: string): boolean {
  if (/data-plume|<meta[^>]+plume/i.test(html)) return false;
  return /<(h[1-6]|li|strong|b|em|i|a\s|table|blockquote|pre|del|s)\b/i.test(html);
}

/** Markdown table lines ("| a | b |", "| --- | --- |") as one table block's text, or null when the lines aren't a table. */
export function markdownTableText(lines: string[]): string | null {
  if (lines.length < 1 || !lines.every((l) => /^\s*\|.*\|\s*$/.test(l))) return null;
  const rows = lines.filter((l) => !/^\s*\|(\s*:?-{3,}:?\s*\|)+\s*$/.test(l))
    .map((l) => l.trim().slice(1, -1).split("|").map((c) => c.trim().replace(/\t/g, " ")));
  if (rows.length === 0) return null;
  return new TableGrid(rows).text === "" ? null : TableGrid.fromText(rows.map((r) => r.join("\t")).join("\n")).text;
}

/** Blocks made from pasted lines (when whole blocks are chosen, or AI output): markdown lines become their blocks. */
export function linesToBlocks(lines: string[]): Block[] {
  const out: Block[] = [];
  let code: string[] | null = null, lang = "";
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (code) {
      if (line.trim().startsWith("```")) { const b = makeBlock("code", code.join("\n")); if (lang) b.ref = lang; out.push(b); code = null; continue; }
      code.push(line); continue;
    }
    const fence = /^\s*```(\w*)\s*$/.exec(line);
    if (fence) { code = []; lang = fence[1] ? fence[1][0].toUpperCase() + fence[1].slice(1) : ""; continue; }
    // a run of "| a | b |" lines is one table
    if (/^\s*\|.*\|\s*$/.test(line)) {
      let j = i; while (j < lines.length && /^\s*\|.*\|\s*$/.test(lines[j])) j++;
      const t = markdownTableText(lines.slice(i, j));
      if (t) { out.push(makeBlock("table", t)); i = j - 1; continue; }
    }
    out.push(parseBlock(line));
  }
  if (code) out.push(makeBlock("code", code.join("\n")));
  return out;
}

// ---------------------------------------------------------------- inline editing (BlockText.swift wrap/link/colour)

export interface Edit { text: string; sel: NSRange }

/** Puts a marker either side of the selection, or takes it away when it is already there. */
export function wrapMarker(text: string, sel: NSRange, marker: string): Edit {
  const m = marker.length, lo = sel.location, hi = sel.location + sel.length;
  if (lo >= m && hi + m <= text.length && text.slice(lo - m, lo) === marker && text.slice(hi, hi + m) === marker) {
    return { text: text.slice(0, lo - m) + text.slice(lo, hi) + text.slice(hi + m), sel: { location: lo - m, length: sel.length } };
  }
  return { text: text.slice(0, lo) + marker + text.slice(lo, hi) + marker + text.slice(hi), sel: { location: lo + m, length: sel.length } };
}

/** Ctrl+K: makes the selection a link, with the address selected to type over. A copied web address is used. */
export function makeLink(text: string, sel: NSRange, clipboard?: string | null): Edit {
  const lo = sel.location, hi = sel.location + sel.length;
  const words = text.slice(lo, hi);
  const label = words === "" ? "link" : words;
  const url = clipboard && clipboard.startsWith("http") && !/\s/.test(clipboard) ? clipboard : "https://";
  const link = `[${label}](${url})`;
  return { text: text.slice(0, lo) + link + text.slice(hi), sel: { location: lo + label.length + 3, length: url.length } };
}

/** Replaces a range and puts the caret after the inserted text. */
export function replaceRange(text: string, range: NSRange, insert: string): Edit {
  return { text: text.slice(0, range.location) + insert + text.slice(range.location + range.length), sel: { location: range.location + insert.length, length: 0 } };
}

/** Links to pages, days and reminders, whole: "[Title](plume://note/…)" — moved over and deleted in one go. */
export function mentionRanges(text: string): NSRange[] {
  if (!text.includes("plume://")) return [];
  return inlineSpans(text).flatMap((s) => {
    if (s.style.kind !== "link" || !s.style.url.startsWith("plume://") || s.markers.length === 0) return [];
    const first = s.markers[0], last = s.markers[s.markers.length - 1];
    return [{ location: first.location, length: last.location + last.length - first.location }];
  });
}
export const mentionBefore = (text: string, caret: number) => mentionRanges(text).find((r) => caret > r.location && caret <= r.location + r.length) ?? null;
export const mentionAfter = (text: string, caret: number) => mentionRanges(text).find((r) => caret >= r.location && caret < r.location + r.length) ?? null;

/** A link inserted where "[[" or "@" was typed: "[Title](url) ". */
export function mentionText(label: string, url: string): string {
  const clean = label.replace(/\[/g, "(").replace(/\]/g, ")");
  return `[${clean === "" ? "Untitled" : clean}](${url}) `;
}

// ---------------------------------------------------------------- styled runs (BlockText.swift styled)

export interface Run { text: string; cls: string; href?: string }

/** The text cut into runs of the same look. The runs' texts join back to exactly `text`, so caret offsets stay plain. */
export function styleRuns(text: string, o: { kind: BlockKind; language?: string; find?: string; findCurrent?: NSRange | null; now?: Date }): Run[] {
  const n = text.length;
  if (n === 0) return [];
  const cls: Set<string>[] = Array.from({ length: n }, () => new Set<string>());
  const href: (string | undefined)[] = new Array(n);
  const add = (r: NSRange, c: string) => { for (let i = r.location; i < Math.min(n, r.location + r.length); i++) for (const x of c.split(" ")) cls[i].add(x); };
  if (o.kind === "code") {
    for (const t of codeTokens(text, o.language ?? "")) add(t.range, "tk-" + t.token);
  } else {
    for (const span of inlineSpans(text)) {
      const s = span.style;
      switch (s.kind) {
        case "bold": add(span.content, "b"); break;
        case "italic": add(span.content, "i"); break;
        case "strike": add(span.content, "s"); break;
        case "code": add(span.content, "ic"); break;
        case "color":
          add(span.content, s.name.endsWith("_bg") ? "bg-" + s.name.slice(0, -3) : "fg-" + s.name);
          for (const m of span.markers) add(m, "mkh");
          continue;
        case "link": {
          const plume = s.url.startsWith("plume://");
          const due = plume ? (pageReminderDate(s.url)?.getTime() ?? Infinity) <= (o.now ?? new Date()).getTime() : false;
          add(span.content, plume ? (due ? "mention due" : "mention") : "lnk");
          for (let i = span.content.location; i < Math.min(n, span.content.location + span.content.length); i++) href[i] = s.url;
          for (const m of span.markers) add(m, plume ? "mkh" : "mk");
          continue;
        }
      }
      for (const m of span.markers) add(m, "mk");
    }
  }
  if (o.find) {
    const fake = { blocks: [{ ...makeBlock("text", text) }] } as Note;
    for (const m of findInNote(fake, o.find)) {
      const cur = o.findCurrent && o.findCurrent.location === m.range.location && o.findCurrent.length === m.range.length;
      add(m.range, cur ? "found cur" : "found");
    }
  }
  const runs: Run[] = [];
  const key = (i: number) => [...cls[i]].sort().join(" ") + "\u0000" + (href[i] ?? "");
  let start = 0;
  for (let i = 1; i <= n; i++) {
    if (i === n || key(i) !== key(start)) {
      const run: Run = { text: text.slice(start, i), cls: [...cls[start]].sort().join(" ") };
      if (href[start]) run.href = href[start];
      runs.push(run);
      start = i;
    }
  }
  return runs;
}

const escText = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/ /g, "&nbsp;");
const escAttr = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/ /g, "&nbsp;");

/** The runs as the HTML a contenteditable holds — written the way the browser serialises innerHTML, so the two compare equal. */
export function runsHtml(runs: Run[], text: string): string {
  let html = runs.map((r) => (r.cls === "" && !r.href ? escText(r.text) : `<span${r.cls ? ` class="${r.cls}"` : ""}${r.href ? ` data-href="${escAttr(r.href)}"` : ""}>${escText(r.text)}</span>`)).join("");
  // a trailing line break needs something after it to show as an empty line
  if (text.endsWith("\n")) html += "<br>";
  return html;
}

// ---------------------------------------------------------------- key decisions (BlockText/BlockRow, Notion's rules)

/** What Backspace at the very start of a block does. */
export type BackspaceAction = "none" | "turnText" | "outdent" | "merge" | "pickPrevious" | "removeAndPickPrevious";

/**
 * Notion's Backspace at the start of a block: a list item, heading, quote… becomes plain text first; nested text comes
 * out a level; plain text joins the block above (or, when that is an image/divider/…, chooses it so Delete removes it).
 */
export function backspaceAtStart(block: Block, previous: Block | null): BackspaceAction {
  if (block.kind !== "text" && isWriting(block.kind)) return "turnText";
  if (block.indent > 0) return "outdent";
  if (!previous) return "none";
  if (isWriting(previous.kind)) return "merge";
  return block.text === "" ? "removeAndPickPrevious" : "pickPrevious";
}

/** Joins a block into the writing block before it. Returns where the caret goes (in the previous block), or null. */
export function mergeIntoPrevious(note: Note, id: string, hidden: Set<string> = new Set()): { id: string; caret: number } | null {
  const i = note.blocks.findIndex((b) => b.id === id);
  if (i <= 0) return null;
  let j = i - 1;
  while (j >= 0 && hidden.has(note.blocks[j].id)) j--;
  if (j < 0 || !isWriting(note.blocks[j].kind)) return null;
  const prev = note.blocks[j];
  const caret = prev.text.length;
  prev.text += note.blocks[i].text;
  note.blocks.splice(i, 1);
  return { id: prev.id, caret };
}

/** Delete at the end of a block pulls the next writing block's text up into it. Returns the caret, or null. */
export function mergeNext(note: Note, id: string): number | null {
  const i = note.blocks.findIndex((b) => b.id === id);
  if (i < 0 || i + 1 >= note.blocks.length) return null;
  const next = note.blocks[i + 1];
  if (!isWriting(next.kind)) return null;
  const caret = note.blocks[i].text.length;
  note.blocks[i].text += next.text;
  note.blocks.splice(i + 1, 1);
  return caret;
}

/** Ctrl+Alt+0…8: text, heading 1–3, to-do, bullet, numbered, toggle, code. */
export const DIGIT_KINDS: BlockKind[] = ["text", "heading1", "heading2", "heading3", "todo", "bullet", "numbered", "toggle", "code"];

/** The kind a typed markdown shortcut turns a plain text block into, with its remaining text (only from plain text, as the Mac does). */
export function typedShortcut(kind: BlockKind, text: string): [BlockKind, string] | null {
  if (kind !== "text") return null;
  return blockShortcut(text);
}

/** Where the slash menu was opened: the "/" just typed at `caret - 1`, at the start or after a space. */
export function slashOpensAt(text: string, caret: number): number | null {
  if (caret < 1 || text[caret - 1] !== "/") return null;
  if (caret === 1 || /\s/.test(text[caret - 2])) return caret - 1;
  return null;
}

/** "[[" just typed: the range of the two brackets. "@" at the start of a word: its range. */
export function mentionTrigger(text: string, caret: number): { range: NSRange; dates: boolean } | null {
  if (caret >= 2 && text.slice(caret - 2, caret) === "[[") return { range: { location: caret - 2, length: 2 }, dates: false };
  if (caret >= 1 && text[caret - 1] === "@") {
    const before = caret >= 2 ? text[caret - 2] : " ";
    if (/\s/.test(before) || before === "(") return { range: { location: caret - 1, length: 1 }, dates: true };
  }
  return null;
}

/** Block kinds in the slash menu, filtered by what was typed after "/" (title or raw name). */
export function slashMatches(kinds: BlockKind[], title: (k: BlockKind) => string, query: string): BlockKind[] {
  const q = query.trim().toLowerCase();
  if (q === "") return kinds;
  return kinds.filter((k) => title(k).toLowerCase().includes(q) || k.toLowerCase().includes(q));
}

/** Blocks a page shows (those under folded headings and toggles left out). */
export function visibleIds(note: Note, hidden: Set<string>): string[] { return note.blocks.filter((b) => !hidden.has(b.id)).map((b) => b.id); }

/** Whether a page is still blank (one empty text block): it offers templates. */
export const isBlank = (n: Note) => n.blocks.length === 1 && n.blocks[0].kind === "text" && n.blocks[0].text === "";

export const isHeading = (k: BlockKind) => headingLevel(k) !== null;
