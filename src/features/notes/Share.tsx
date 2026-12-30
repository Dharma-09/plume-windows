// Sharing without a server (Share.swift): copy as markdown, copy a plume:// link, send a copy by email or save it as a
// file; public pages can be published as one self-contained web page file. Also Markdown and PDF export (PageExtras.swift):
// PDF is made by WebView2 from a print-only copy of the page and saved to a file you choose (the print dialog is the fallback).
import { useEffect, useState } from "react";
import { Globe, Lock, Copy, Link2, Mail, Download, FileDown, MessageSquare } from "lucide-react";
import type { Note } from "@/core/types";
import { shell, inTauri } from "@/platform";
import { useWorkspace } from "@/store/workspace";
import { Button, Popover, Segmented, anchorOf, type Anchor } from "@/ui";
import { fileName, noteBodyHtml, noteMarkdown, webPageHtml, escapeHtml } from "./model";
import { imageSrc } from "./images";
import { commitNote } from "./state";
import { CONNECTORS, connectedChats, postToChat, refreshConnections, useConnections, type ChatKind } from "@/features/ai/connections";

/** Sends the page as Markdown to a connected chat app's channel (Share.swift "Send to Slack / Discord"). */
export async function sendToChat(note: Note, kind: ChatKind, say: (s: string) => void) {
  const name = CONNECTORS.find((c) => c.kind === kind)?.name ?? kind;
  try { await postToChat(kind, noteMarkdown(note)); say(`Sent to ${name}`); }
  catch (e) { useWorkspace.getState().setNotice(e instanceof Error ? e.message : String(e)); }
}

/** Every image of the page as a data URL, so an exported file carries its pictures. */
async function inlineImages(note: Note): Promise<(ref: string | null | undefined) => string | null> {
  const map = new Map<string, string | null>();
  for (const b of note.blocks) if (b.kind === "image" && b.ref && !map.has(b.ref)) map.set(b.ref, await imageSrc(b.ref));
  return (ref) => (ref ? map.get(ref) ?? null : null);
}

export async function exportMarkdownFile(note: Note, say: (s: string) => void) {
  try {
    const path = await shell.saveFile({ name: fileName(note, "md"), content: noteMarkdown(note), filters: [{ name: "Markdown", extensions: ["md"] }] });
    if (path) say(`Exported to ${path.split(/[\\/]/).pop()}`);
  } catch (e) { useWorkspace.getState().setNotice("Couldn’t export the page. " + String(e)); }
}

/**
 * Exports the page as a PDF. In the app it is written straight to a file you choose, as on the Mac; if that can't be done,
 * and in a browser, the page is printed on its own (choose “Microsoft Print to PDF”).
 */
export async function exportPdf(note: Note, say?: (s: string) => void) {
  const image = await inlineImages(note);
  const box = document.createElement("div");
  box.id = "plume-print";
  box.className = note.font === "serif" ? "serif" : note.font === "mono" ? "mono" : "";
  box.innerHTML = `<h1>${escapeHtml(note.icon)} ${escapeHtml(note.title || "Untitled")}</h1>` + noteBodyHtml(note, image);
  document.body.appendChild(box);
  document.documentElement.classList.add("printing-note");
  const clear = () => { document.documentElement.classList.remove("printing-note"); box.remove(); };
  if (inTauri) {
    try {
      const pdf = await shell.printToPdf();
      clear();
      const path = await shell.saveFile({ name: fileName(note, "pdf"), content: pdf, base64: true, filters: [{ name: "PDF", extensions: ["pdf"] }] });
      if (path) say?.(`Exported to ${path.split(/[\\/]/).pop()}`);
      return;
    } catch { /* fall back to the print dialog below */ }
  }
  const done = () => { clear(); window.removeEventListener("afterprint", done); };
  window.addEventListener("afterprint", done);
  try { await shell.print(); } finally { setTimeout(done, 1500); }
}

export async function publishWebPage(note: Note, say: (s: string) => void) {
  try {
    const html = webPageHtml(note, await inlineImages(note));
    const path = await shell.saveFile({ name: fileName(note, "html"), content: html, filters: [{ name: "Web page", extensions: ["html"] }] });
    if (path) { say(`Published to ${path.split(/[\\/]/).pop()}`); void shell.reveal(path).catch(() => {}); }
  } catch (e) { useWorkspace.getState().setNotice("Couldn’t save the web page. " + String(e)); }
}

/** A copy by email: the page's markdown in a new message of the default mail app. */
export function emailCopy(note: Note) {
  const body = noteMarkdown(note);
  const cut = body.length > 1800 ? body.slice(0, 1800) + "\n…" : body;
  void shell.open(`mailto:?subject=${encodeURIComponent(note.title || "Untitled")}&body=${encodeURIComponent(cut)}`);
}

export function ShareButton({ note, say }: { note: Note; say: (s: string) => void }) {
  const [anchor, setAnchor] = useState<Anchor | null>(null);
  return (
    <>
      <button type="button" className="ne-tool" title={note.published ? "Public: can be published as a web page" : "Private: only on this PC"}
        onClick={(e) => setAnchor(anchorOf(e.currentTarget))}>
        {note.published ? <Globe size={14} /> : <Lock size={14} />}{note.published ? "Public" : "Private"}
      </button>
      {anchor && <SharePanel anchor={anchor} note={note} say={say} onClose={() => setAnchor(null)} />}
    </>
  );
}

function SharePanel({ anchor, note, say, onClose }: { anchor: Anchor; note: Note; say: (s: string) => void; onClose: () => void }) {
  const [tab, setTab] = useState<0 | 1>(0);
  const setPublic = (on: boolean) => commitNote(note.id, (n) => { n.published = on; });
  useEffect(() => { void refreshConnections(); }, []);
  const chats = useConnections((s) => s.webhooks);
  const connected = connectedChats().filter((k) => chats[k]);
  return (
    <Popover anchor={anchor} onClose={onClose} align="end">
      <div className="share">
        <Segmented value={tab} onChange={setTab} options={[{ value: 0, label: "Share" }, { value: 1, label: "Publish" }]} />
        {tab === 0 ? (
          <>
            <div className="share-label">General access</div>
            <div className="share-access">
              <button type="button" className={note.published ? "" : "on"} onClick={() => setPublic(false)}>
                <span className="share-ico"><Lock size={15} /></span>
                <span><b>Private</b><small>Only on this PC</small></span>
              </button>
              <button type="button" className={note.published ? "on" : ""} onClick={() => setPublic(true)}>
                <span className="share-ico"><Globe size={15} /></span>
                <span><b>Public</b><small>You can publish it as a web page</small></span>
              </button>
            </div>
            <div className="divider" />
            <div className="share-row">
              <Button icon={<Mail size={14} />} onClick={() => { emailCopy(note); onClose(); }}>Send a Copy</Button>
              <Button icon={<Download size={14} />} onClick={() => { onClose(); void exportMarkdownFile(note, say); }}>Save…</Button>
              <span className="grow" />
              <Button icon={<Copy size={14} />} onClick={() => { void shell.copyText(noteMarkdown(note)); say("Copied the page as Markdown"); onClose(); }}>Copy text</Button>
              <Button icon={<Link2 size={14} />} onClick={() => { void shell.copyText(`plume://note/${note.id}`); say("Copied link to page"); onClose(); }}>Copy link</Button>
            </div>
            <p className="share-note">The link opens this page in Plume on this PC. To give someone the page, send a copy.</p>
            {connected.length > 0 && (
              <>
                <div className="divider" />
                <div className="share-row">
                  {connected.map((k) => (
                    <Button key={k} icon={<MessageSquare size={14} />} onClick={() => { onClose(); void sendToChat(note, k, say); }}>Send to {CONNECTORS.find((c) => c.kind === k)?.name ?? k}</Button>
                  ))}
                </div>
              </>
            )}
          </>
        ) : (
          <>
            <div className="share-pub"><Globe size={16} /><b>Publish to the web</b></div>
            <p className="share-note">Saves the page as a single web page file, pictures included, that you can upload to any site or send to someone. Plume doesn't upload it anywhere.</p>
            {note.published ? (
              <Button variant="primary" icon={<FileDown size={14} />} onClick={() => { onClose(); void publishWebPage(note, say); }}>Save Web Page…</Button>
            ) : (
              <div className="share-row"><span className="muted">This page is private.</span><span className="grow" /><Button onClick={() => setPublic(true)}>Make Public</Button></div>
            )}
          </>
        )}
      </div>
    </Popover>
  );
}
