// Keeps both sides when two copies of the workspace (this PC and a Mac or phone, or two PCs) change it at the same time.
//
// A three-way merge by id against the workspace as last read: for each task, page, folder, tag, database, template
// and trashed page, our edit wins if we changed it since the last read, else theirs. Items added on either side are
// kept; items deleted on one side stay deleted unless the other side edited them. (Sources/PlumeCore/Merge.swift)

import type { Workspace } from "./types";
import { deepEqual } from "./text";

/**
 * Merges `mine` and `theirs` against `base` (the workspace as last read). Returns a new workspace; its items are
 * shared with the inputs, so treat the inputs as read-only afterwards.
 */
export function mergeWorkspace(base: Workspace, mine: Workspace, theirs: Workspace): Workspace {
  const out: Workspace = { ...theirs };
  out.tasks = mergeItems(base.tasks, mine.tasks, theirs.tasks);
  out.notes = mergeItems(base.notes, mine.notes, theirs.notes);
  out.folders = mergeItems(base.folders, mine.folders, theirs.folders);
  out.tags = mergeItems(base.tags, mine.tags, theirs.tags);
  out.databases = mergeItems(base.databases, mine.databases, theirs.databases);
  out.templates = mergeItems(base.templates, mine.templates, theirs.templates);
  out.trash = mergeItems(base.trash, mine.trash, theirs.trash, (t) => t.note.id);
  // a page restored on one side leaves the trash there; deleted on the other, it is back in the trash: the
  // live page wins, so nothing shows twice
  const live = new Set(out.notes.map((n) => n.id));
  out.trash = out.trash.filter((t) => !live.has(t.note.id));
  // recently opened: ours first, then theirs, once each
  if (!deepEqual(mine.recent, base.recent)) {
    const seen = new Set<string>();
    out.recent = [...mine.recent, ...theirs.recent].filter((id) => (seen.has(id) ? false : (seen.add(id), true)));
  }
  return out;
}

/** The three-way merge of one list of items that have ids (`idOf`, default `item.id`). */
export function mergeItems<T>(base: T[], mine: T[], theirs: T[], idOf: (item: T) => string = (x) => (x as unknown as { id: string }).id): T[] {
  const index = (list: T[]): Map<string, T> => {
    const m = new Map<string, T>();
    for (const item of list) { const id = idOf(item); if (!m.has(id)) m.set(id, item); }
    return m;
  };
  const b = index(base), m = index(mine);
  const out: T[] = [];
  const seen = new Set<string>();
  for (const t of theirs) {
    const id = idOf(t);
    seen.add(id);
    const mineItem = m.get(id);
    const baseItem = b.get(id);
    if (mineItem !== undefined) {
      out.push(!deepEqual(mineItem, baseItem) ? mineItem : t);
    } else if (baseItem === undefined || !deepEqual(baseItem, t)) {
      out.push(t); // new there, or deleted here but edited there: keep it
    } // else deleted here: leave it out
  }
  for (const item of mine) {
    const id = idOf(item);
    if (seen.has(id)) continue;
    const baseItem = b.get(id);
    if (baseItem === undefined || !deepEqual(baseItem, item)) out.push(item); // new here, or edited here after they deleted it
  }
  return out;
}
