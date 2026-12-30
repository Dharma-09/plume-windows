// Writing records through the workspace store, with the change notification (WorkspaceModel.writeRecord in
// DatabaseViews.swift) and the notify switch (setNotifications).
import { deepClone, getDatabase, validationError } from "@/core";
import type { DbRecord, UUID } from "@/core";
import { useWorkspace } from "@/store/workspace";
import { inTauri, notify } from "@/platform";
import { toast } from "@/ui";
import { changeText, writeRecord, type RecordChange } from "./logic";

/** Saves (or deletes) a record and, when the database has notifications on, says so. */
export function saveRecord(dbId: UUID, row: DbRecord, del = false): RecordChange | null {
  let change = null as RecordChange | null;
  useWorkspace.getState().update((w) => { change = writeRecord(w, dbId, row, del); });
  const db = getDatabase(useWorkspace.getState().ws, dbId);
  if (change && db?.notify) {
    notify.show({ title: db.name, body: changeText(change, row.title), tag: `record-${row.id}` })
      .catch((e) => useWorkspace.getState().setNotice("Couldn’t send a notification. " + String(e)));
  }
  return change;
}

/** Changes one record in place (an inline cell edit). Says what's wrong instead of saving a record that doesn't validate. */
export function editRecord(dbId: UUID, row: DbRecord, fn: (r: DbRecord) => void): boolean {
  const db = getDatabase(useWorkspace.getState().ws, dbId);
  if (!db) return false;
  const next = deepClone(row);
  fn(next);
  const error = validationError(db, next);
  if (error) { toast(error); return false; }
  saveRecord(dbId, next);
  return true;
}

/** "Notify me of changes" / "Stop change notifications". */
export async function toggleNotifications(dbId: UUID): Promise<void> {
  const { ws, update, setNotice } = useWorkspace.getState();
  const db = getDatabase(ws, dbId);
  if (!db) return;
  if (db.notify) { update((w) => { const d = getDatabase(w, dbId); if (d) d.notify = false; }); return; }
  if (!inTauri && typeof Notification !== "undefined" && Notification.permission !== "granted") {
    try {
      if ((await Notification.requestPermission()) !== "granted") { setNotice("Allow Plume notifications in Windows Settings → System → Notifications."); return; }
    } catch (e) { setNotice(String(e)); return; }
  }
  update((w) => { const d = getDatabase(w, dbId); if (d) d.notify = true; });
}
