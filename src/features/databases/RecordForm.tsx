// RecordForm (DatabaseViews.swift): add, edit or delete one record, or collect a response ("Form").
import { useEffect, useState } from "react";
import { TASK_STATUSES, deepClone, deepEqual, getDatabase, recordValue, setRecordValue, startOfDay, statusTitle, tryParseDate, validationError } from "@/core";
import type { DbRecord, Field, TaskStatus, UUID } from "@/core";
import { useWorkspace } from "@/store/workspace";
import { useNav } from "@/store/nav";
import { Button, Sheet, Switch } from "@/ui";
import { dateFieldString, dateFieldValue, dayInput, parseDayInput, recordIsStale, setRecordDate } from "./logic";
import { saveRecord } from "./save";

export function RecordForm({ dbId, original, response, onClose }: { dbId: UUID; original: DbRecord; response: boolean; onClose: () => void }) {
  const ws = useWorkspace((s) => s.ws);
  const db = getDatabase(ws, dbId);
  const [existing] = useState(() => !!db?.records.some((r) => r.id === original.id));
  const [row, setRow] = useState<DbRecord>(() => deepClone(original));
  const [confirm, setConfirm] = useState(false);
  const edit = (fn: (r: DbRecord) => void) => setRow((r) => { const n = deepClone(r); fn(n); return n; });

  const stale = recordIsStale(ws, dbId, original, existing);
  const error = stale ? "This record changed elsewhere. Reopen it before editing." : db ? validationError(db, row) : null;
  const save = () => { if (error || !db) return; saveRecord(dbId, row); onClose(); };

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Enter" && !e.shiftKey && !(e.target instanceof HTMLTextAreaElement) && !(e.target instanceof HTMLSelectElement) && !(e.target instanceof HTMLButtonElement)) { e.preventDefault(); save(); }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });

  if (!db) return null;
  const note = row.note ? ws.notes.find((n) => n.id === row.note) : undefined;
  const task = row.task ? ws.tasks.find((t) => t.id === row.task) : undefined;
  const unchanged = deepEqual(row, original);

  const foot = (
    <div className="db-form-foot">
      {existing && <Button variant="danger" disabled={stale} onClick={() => setConfirm(true)}>Delete</Button>}
      {existing && note && <Button disabled={!unchanged} onClick={() => { onClose(); useNav.getState().openNoteById(note.id); }}>Open Note</Button>}
      {existing && task && <Button disabled={!unchanged} onClick={() => { onClose(); useNav.getState().patch({ openTask: task.id }); }}>Open Task</Button>}
      <span className="grow" />
      <Button onClick={onClose}>Cancel</Button>
      <Button variant="primary" disabled={error !== null} onClick={save}>{response ? "Submit" : "Save"}</Button>
    </div>
  );

  return (
    <Sheet onClose={onClose} width={540} footer={foot}>
      <div className="db-form">
        <h2>{response ? `${db.name} · Response` : db.name}</h2>
        <div className="db-form-grid">
          <div className="db-form-row">
            <label htmlFor="db-f-title">Title</label>
            <input id="db-f-title" className="input" autoFocus value={row.title} onChange={(e) => { const v = e.target.value; edit((r) => { r.title = v; }); }} />
          </div>
          {!response && (
            <div className="db-form-row">
              <label>Status</label>
              <select className="select" value={row.status} onChange={(e) => { const v = e.target.value as TaskStatus; edit((r) => { r.status = v; }); }}>
                {TASK_STATUSES.map((s) => <option key={s} value={s}>{statusTitle(s)}</option>)}
              </select>
            </div>
          )}
          {db.fields.map((field) => <FieldRow key={field.id} field={field} row={row} edit={edit} />)}
          <DateRow name="Start" value={tryParseDate(row.start)} fallback={tryParseDate(row.start)}
            onChange={(d) => edit((r) => setRecordDate(r, "start", d))} />
          {row.start && <DateRow name="End" value={tryParseDate(row.end)} fallback={tryParseDate(row.start)}
            onChange={(d) => edit((r) => setRecordDate(r, "end", d))} />}
          {!response && (
            <>
              <div className="db-form-row">
                <label>Note</label>
                <select className="select" value={row.note ?? ""} onChange={(e) => { const v = e.target.value; edit((r) => { if (v) r.note = v; else delete r.note; }); }}>
                  <option value="">None</option>
                  {ws.notes.map((n) => <option key={n.id} value={n.id}>{n.title === "" ? "Untitled" : n.title}</option>)}
                </select>
              </div>
              <div className="db-form-row">
                <label>Task</label>
                <select className="select" value={row.task ?? ""} onChange={(e) => { const v = e.target.value; edit((r) => { if (v) r.task = v; else delete r.task; }); }}>
                  <option value="">None</option>
                  {ws.tasks.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
                </select>
              </div>
            </>
          )}
        </div>
        {error && <div className="err">{error}</div>}
      </div>
      {confirm && (
        <Sheet width={380} onClose={() => setConfirm(false)}
          footer={<><Button onClick={() => setConfirm(false)}>Cancel</Button><Button variant="danger" onClick={() => { setConfirm(false); saveRecord(dbId, original, true); onClose(); }}>Delete</Button></>}>
          <p style={{ margin: "14px 0 4px", fontWeight: 600 }}>Delete this record?</p>
        </Sheet>
      )}
    </Sheet>
  );
}

function FieldRow({ field, row, edit }: { field: Field; row: DbRecord; edit: (fn: (r: DbRecord) => void) => void }) {
  const value = recordValue(row, field);
  switch (field.kind) {
    case "text": case "number":
      return (
        <div className="db-form-row">
          <label>{field.name}</label>
          <input className="input" inputMode={field.kind === "number" ? "decimal" : undefined} placeholder={field.name} value={value}
            onChange={(e) => { const v = e.target.value; edit((r) => setRecordValue(r, field, v)); }} />
        </div>
      );
    case "checkbox":
      return (
        <div className="db-form-row">
          <label>{field.name}</label>
          <Switch label={field.name} checked={value === "1"} onChange={(on) => edit((r) => setRecordValue(r, field, on ? "1" : "0"))} />
        </div>
      );
    case "date":
      return <DateRow name={field.name} value={dateFieldValue(value)} fallback={tryParseDate(row.start)}
        onChange={(d) => edit((r) => setRecordValue(r, field, d ? dateFieldString(d) : ""))} />;
  }
}

/** A toggle that turns the date on (today, or the record's start) and a date picker while it's on. */
function DateRow({ name, value, fallback, onChange }: { name: string; value: Date | null; fallback: Date | null; onChange: (d: Date | null) => void }) {
  return (
    <div className="db-form-row">
      <label><input type="checkbox" checked={value !== null} onChange={(e) => onChange(e.target.checked ? startOfDay(fallback ?? new Date()) : null)} />{name}</label>
      {value && <input type="date" className="input" style={{ width: 160 }} aria-label={name} value={dayInput(value)}
        onChange={(e) => { const d = parseDayInput(e.target.value); if (d) onChange(d); }} />}
    </div>
  );
}
