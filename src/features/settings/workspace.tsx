// Settings › Workspace (WorkspacePane in Settings.swift): where workspace.json is kept (This PC, OneDrive or a folder
// the person picks), the file in File Explorer, a backup, importing a Mac workspace.json, folders and tags, the Trash.
import { useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { useWorkspace } from "@/store/workspace";
import { useNav } from "@/store/nav";
import { pc, shell, workspaceFile } from "@/platform";
import { decodeWorkspace, encodeWorkspace, deleteFolder, deleteTag, makeFolder, makeTag, TRASH_DAYS, type Workspace } from "@/core";
import { Button, IconButton, Row, Select, Spinner, TAG_COLORS, tagColor, toast, useConfirm } from "@/ui";
import { Group, PaneHeader } from "./pieces";
import { backupName, placeOf, placeOptions, plumeIn, type DriveInfo } from "./panes";

const sep = (folder: string) => (folder.includes("/") && !folder.includes("\\") ? "/" : "\\");
const fileIn = (folder: string) => folder.replace(/[\\/]+$/, "") + sep(folder) + "workspace.json";

function SyncGroup() {
  const saving = useWorkspace((s) => s.saving);
  const [folder, setFolder] = useState<string>("");
  const [drives, setDrives] = useState<DriveInfo[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const load = () => workspaceFile.folder().then(setFolder, (e) => setError(String(e)));
  useEffect(() => { void load(); void pc.oneDrive().then(setDrives, () => setDrives([])); }, []);
  const found = drives ?? [];
  const place = folder ? placeOf(folder, found) : "pc";
  const onedrive = place.startsWith("onedrive");

  /** Moves Plume to another folder: saves first, then opens what is there, or keeps this workspace there if it is empty. */
  const moveTo = async (path: string | null) => {
    setBusy(true); setError(null);
    try {
      const store = useWorkspace.getState();
      await store.saveNow();
      const current = store.ws;
      await workspaceFile.setFolder(path);
      const there = await workspaceFile.read();
      if (!there.json) await workspaceFile.writeForce(encodeWorkspace(current));
      await useWorkspace.getState().reload();
      await load();
      store.setNotice(there.json ? "Opened the workspace in the new folder." : "Your workspace is now kept in the new folder.");
    } catch (e) {
      setError("Couldn’t use that folder. " + String(e));
    }
    setBusy(false);
  };

  const pick = async () => {
    const picked = await shell.pickFolder().catch(() => null);
    if (picked) await moveTo(picked);
  };

  const choose = async (value: string) => {
    if (value === "pc") return moveTo(null);
    if (value.startsWith("onedrive")) {
      // The real OneDrive folder, from the registry; failing that, whatever OneDrive is on this PC right now.
      const root = value.startsWith("onedrive:") ? value.slice("onedrive:".length) : (await pc.oneDrive().catch(() => []))[0]?.path;
      if (root) return moveTo(plumeIn(root));
      setError("Couldn’t find your OneDrive folder. Choose the OneDrive folder yourself.");
    }
    await pick();
  };

  return (
    <Group title="Sync" caption="Keep workspace.json and its Attachments folder together. Switching to an existing workspace opens its contents.">
      <Row label="Keep in" desc={error ?? (onedrive ? "OneDrive keeps it the same on every PC you sign in to." : undefined)}>
        {busy && <Spinner />}
        <Select className="w200" value={place} options={placeOptions(found)} onChange={(p) => void choose(p)} />
        {place === "custom" && <Button disabled={busy || saving} onClick={() => void pick()}>Change…</Button>}
      </Row>
      <Row label="Kept in"><span className="muted set-path" title={folder}>{folder || "…"}</span></Row>
      <Row label="The file">
        <Button disabled={!folder} onClick={() => void shell.reveal(fileIn(folder))}>Show in File Explorer</Button>
      </Row>
    </Group>
  );
}

function BackupGroup() {
  const [confirm, ask] = useConfirm();
  const exportCopy = async () => {
    try {
      const path = await shell.saveFile({ name: backupName(new Date()), content: encodeWorkspace(useWorkspace.getState().ws), filters: [{ name: "Plume workspace", extensions: ["json"] }] });
      if (path) toast("Saved a copy of your workspace.");
    } catch (e) { toast("Couldn’t save the copy. " + String(e)); }
  };
  const importFile = async () => {
    let picked: string[] | null = null;
    try { picked = await shell.pickFile({ filters: [{ name: "Plume workspace", extensions: ["json"] }] }); } catch { /* cancelled */ }
    const path = picked?.[0];
    if (!path) return;
    let ws: Workspace;
    try { ws = decodeWorkspace(await shell.readFileText(path)); } catch (e) { toast("That file isn’t a Plume workspace. " + String(e)); return; }
    const pages = ws.notes.length, tasks = ws.tasks.length;
    ask(`Replace this workspace with the one in the file (${tasks} ${tasks === 1 ? "task" : "tasks"}, ${pages} ${pages === 1 ? "page" : "pages"})? Save a copy first if you may want this one back.`, "Replace", () => {
      useWorkspace.getState().update((draft) => { Object.assign(draft, ws); });
      toast("Workspace imported.");
    });
  };
  return (
    <Group title="Backup" caption="A workspace.json from Plume on a Mac opens here as it is: the file is the same on both.">
      {confirm}
      <Row label="Save a copy" desc="Everything in one workspace.json: tasks, pages, folders, tags, databases and the Trash.">
        <Button onClick={() => void exportCopy()}>Save a Copy…</Button>
      </Row>
      <Row label="Import a workspace" desc="Open a workspace.json, from a backup or from a Mac. It replaces what is here.">
        <Button onClick={() => void importFile()}>Import…</Button>
      </Row>
    </Group>
  );
}

function FoldersGroup() {
  const folders = useWorkspace((s) => s.ws.folders);
  const tasks = useWorkspace((s) => s.ws.tasks);
  const notes = useWorkspace((s) => s.ws.notes);
  const update = useWorkspace((s) => s.update);
  const [confirm, ask] = useConfirm();
  const count = (id: string) => tasks.filter((t) => t.folder === id).length + notes.filter((n) => n.folder === id).length;
  const top = folders.filter((f) => !f.parent || !folders.some((x) => x.id === f.parent));
  const ordered = top.flatMap((f) => [f, ...folders.filter((c) => c.parent === f.id)]);
  return (
    <Group title="Folders" caption="Deleting a folder keeps its tasks and pages: they move out of it.">
      {confirm}
      {ordered.length === 0 && <p className="muted set-empty">No folders yet.</p>}
      {ordered.map((f) => (
        <div key={f.id} className="set-item" style={{ paddingLeft: f.parent ? 24 : 0 }}>
          <input className="input set-emoji" aria-label="Icon" value={f.icon} onChange={(e) => update((w) => { const x = w.folders.find((y) => y.id === f.id); if (x) x.icon = e.target.value; })} />
          <input className="input set-name" aria-label="Name" value={f.name} onChange={(e) => update((w) => { const x = w.folders.find((y) => y.id === f.id); if (x) x.name = e.target.value; })} />
          <span className="faint set-count">{count(f.id) || ""}</span>
          <IconButton title={`Delete ${f.name}`} onClick={() => ask(`Delete the folder “${f.name}”${folders.some((c) => c.parent === f.id) ? " and the folders inside it" : ""}? Its tasks and pages are kept.`, "Delete", () => update((w) => deleteFolder(w, f.id)))}><Trash2 size={14} /></IconButton>
        </div>
      ))}
      <Button variant="quiet" icon={<Plus size={14} />} onClick={() => update((w) => { w.folders.push(makeFolder("New folder")); })}>Add a folder</Button>
    </Group>
  );
}

function TagsGroup() {
  const tags = useWorkspace((s) => s.ws.tags);
  const update = useWorkspace((s) => s.update);
  const [confirm, ask] = useConfirm();
  const colours = TAG_COLORS.map((c) => ({ value: c as string, label: c[0]!.toUpperCase() + c.slice(1) }));
  return (
    <Group title="Tags" caption="Deleting a tag takes it off every task and page.">
      {confirm}
      {tags.length === 0 && <p className="muted set-empty">No tags yet.</p>}
      {tags.map((t) => (
        <div key={t.id} className="set-item">
          <span className="set-dot" style={{ background: tagColor(t.color) }} />
          <input className="input set-name" aria-label="Name" value={t.name} onChange={(e) => update((w) => { const x = w.tags.find((y) => y.id === t.id); if (x) x.name = e.target.value; })} />
          <Select className="w100" value={t.color} options={colours} onChange={(color) => update((w) => { const x = w.tags.find((y) => y.id === t.id); if (x) x.color = color; })} />
          <IconButton title={`Delete ${t.name}`} onClick={() => ask(`Delete the tag “${t.name}”? It comes off every task and page.`, "Delete", () => update((w) => deleteTag(w, t.id)))}><Trash2 size={14} /></IconButton>
        </div>
      ))}
      <Button variant="quiet" icon={<Plus size={14} />} onClick={() => update((w) => { w.tags.push(makeTag("New tag", TAG_COLORS[w.tags.length % TAG_COLORS.length])); })}>Add a tag</Button>
    </Group>
  );
}

export function WorkspacePane() {
  const notice = useWorkspace((s) => s.notice ?? s.saveError);
  const trash = useWorkspace((s) => s.ws.trash.length);
  const go = useNav((s) => s.go);
  const openSettings = useNav((s) => s.openSettings);
  return (
    <>
      <PaneHeader pane="workspace" />
      {notice && <p className="muted">{notice}</p>}
      <SyncGroup />
      <BackupGroup />
      <FoldersGroup />
      <TagsGroup />
      <Group title="Trash">
        <Row label="Deleted pages" desc={`Pages stay in the Trash for ${TRASH_DAYS} days, then go for good.${trash ? ` ${trash} in the Trash now.` : ""}`}>
          <Button onClick={() => go({ kind: "trash" })}>Open Trash</Button>
        </Row>
      </Group>
      <Group title="External assistants">
        <Row label="Share workspace access" desc="Set up Codex, Claude Desktop, Claude Code or another MCP client.">
          <Button onClick={() => openSettings("ask")}>Plume AI…</Button>
        </Row>
      </Group>
    </>
  );
}
