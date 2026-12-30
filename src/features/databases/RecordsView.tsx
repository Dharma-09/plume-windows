// RecordsView (DatabaseViews.swift): one database's records in the chosen view, with the search, filter, sort and group
// controls above them. Used by the database page and by the linked database block inside notes.
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  ArrowUpDown, CalendarDays, ChartNoAxesGantt, ChartPie, ChevronDown, ChevronLeft, ChevronRight, CircleX, Columns3, Group,
  LayoutGrid, ListFilter, Maximize2, Plus, Search, Table2,
} from "lucide-react";
import {
  DATABASE_VIEWS, TASK_STATUSES, databaseGroups, databaseRows, getDatabase, isSameDay, makeQueryFilter, makeRecord,
  makeRecordQuery, parseDouble, recordValue, setRecordValue, statusTitle, tryParseDate,
} from "@/core";
import type { Database, DatabaseViewKind, DbRecord, Field, QueryOp, RecordQuery, RecordQueryFilter, TaskStatus, UUID } from "@/core";
import { useWorkspace } from "@/store/workspace";
import { Button, Menu, Popover, anchorOf, cx, type Anchor, type MenuEntry } from "@/ui";
import {
  dateFieldString, dateFieldValue, dayInput, defaultOp, filterKind, filterOps, formatShort, monthCells, parseDayInput, placeRecord,
  properties, propertyName, queryToSave, recordDate, recordsOn, setRecordDate, sortTitle, statusCounts, timelineBars, upcomingRecords,
} from "./logic";
import { editRecord } from "./save";
import { RecordForm } from "./RecordForm";
import { FieldForm } from "./FieldForm";
import { deleteField as deleteFieldIn } from "./logic";
import { ConfirmSheet } from "./ConfirmSheet";

export const VIEW_ICONS: Record<DatabaseViewKind, typeof Table2> = {
  table: Table2, board: Columns3, calendar: CalendarDays, timeline: ChartNoAxesGantt, chart: ChartPie, dashboard: LayoutGrid,
};
export const viewTitle = (v: DatabaseViewKind): string => v.charAt(0).toUpperCase() + v.slice(1);

export function ViewIcon({ view, size = 15 }: { view: DatabaseViewKind; size?: number }) { const I = VIEW_ICONS[view]; return <I size={size} />; }

/** The view picker: the current view's icon and name, the others in a menu. */
function ViewPicker({ value, onChange }: { value: DatabaseViewKind; onChange: (v: DatabaseViewKind) => void }) {
  const [anchor, setAnchor] = useState<Anchor | null>(null);
  return (
    <>
      <Button className="db-viewbtn" aria-label="View" onClick={(e) => setAnchor(anchorOf(e.currentTarget))}>
        <ViewIcon view={value} /><span className="grow">{viewTitle(value)}</span><ChevronDown size={13} />
      </Button>
      {anchor && <Menu anchor={anchor} onClose={() => setAnchor(null)} entries={DATABASE_VIEWS.map((v) => ({
        label: viewTitle(v), icon: <ViewIcon view={v} />, checked: v === value, onSelect: () => onChange(v),
      }))} />}
    </>
  );
}

export function RecordsView({ dbId, layout, setLayout }: { dbId: UUID; layout: DatabaseViewKind; setLayout: (v: DatabaseViewKind) => void }) {
  const db = useWorkspace((s) => getDatabase(s.ws, dbId));
  const update = useWorkspace((s) => s.update);
  const [editing, setEditing] = useState<{ row: DbRecord; form: boolean } | null>(null);
  if (!db) return null;

  const query: RecordQuery = db.query ?? makeRecordQuery();
  const setQuery = (fn: (q: RecordQuery) => void) => update((w) => {
    const d = getDatabase(w, dbId); if (!d) return;
    const q: RecordQuery = d.query ? d.query : makeRecordQuery();
    fn(q);
    d.query = queryToSave(q);
  });
  const rows = databaseRows(db, db.query);
  const open = (row: DbRecord) => setEditing({ row, form: false });

  let body: ReactNode;
  switch (layout) {
    case "table": body = <TableView db={db} rows={rows} open={open} />; break;
    case "board": body = <BoardView db={db} rows={rows} open={open} />; break;
    case "calendar": body = <CalendarView rows={rows} open={open} />; break;
    case "timeline": body = <TimelineView rows={rows} open={open} />; break;
    case "chart": body = <ChartView rows={rows} />; break;
    case "dashboard": body = <DashboardView rows={rows} open={open} />; break;
  }

  return (
    <div className="db-records">
      <div className="db-toolbar">
        <ViewPicker value={layout} onChange={setLayout} />
        <span className="spacer" />
        {db.records.length > 0 && <QueryMenus db={db} query={query} setQuery={setQuery} board={layout === "board"} />}
        <Button title="Collect a response in this database" onClick={() => setEditing({ row: makeRecord(), form: true })}>Form</Button>
        <Button variant="primary" icon={<Plus size={14} />} onClick={() => setEditing({ row: makeRecord(), form: false })}>New</Button>
      </div>
      {db.records.length > 0 && query.filters.length > 0 && <FilterChips db={db} query={query} setQuery={setQuery} />}
      {db.records.length === 0 ? (
        <div className="db-empty">
          <span className="faint"><ViewIcon view={layout} size={26} /></span>
          <b>No records yet</b>
          <span>Add a record or open the form to collect a response.</span>
        </div>
      ) : body}
      {editing && <RecordForm key={editing.row.id} dbId={dbId} original={editing.row} response={editing.form} onClose={() => setEditing(null)} />}
    </div>
  );
}

// ---- search, filter, sort, group

function QueryMenus({ db, query, setQuery, board }: { db: Database; query: RecordQuery; setQuery: (fn: (q: RecordQuery) => void) => void; board: boolean }) {
  const [menu, setMenu] = useState<{ anchor: Anchor; entries: MenuEntry[] } | null>(null);
  const [search, setSearch] = useState(query.search);
  useEffect(() => { setSearch(query.search); }, [query.search]);
  const show = (el: Element, entries: MenuEntry[]) => setMenu({ anchor: anchorOf(el), entries });

  const filterEntries = (): MenuEntry[] => [
    ...properties(db).map((p) => ({ label: p.name, onSelect: () => setQuery((q) => { q.filters.push(makeQueryFilter(p.key, defaultOp(db, p.key))); }) })),
    ...(query.filters.length ? [{ separator: true }, { label: "Clear Filters", onSelect: () => setQuery((q) => { q.filters = []; }) }] : []),
  ];
  const sortEntries = (): MenuEntry[] => [
    ...properties(db).map((p) => ({ label: p.name, checked: query.sort === p.key, onSelect: () => setQuery((q) => { q.sort = p.key; }) })),
    { separator: true }, { header: "Order" },
    { label: "Ascending", checked: !query.descending, disabled: !query.sort, onSelect: () => setQuery((q) => { q.descending = false; }) },
    { label: "Descending", checked: query.descending, disabled: !query.sort, onSelect: () => setQuery((q) => { q.descending = true; }) },
    ...(query.sort ? [{ separator: true }, { label: "Remove Sort", onSelect: () => setQuery((q) => { q.sort = null; q.descending = false; }) }] : []),
  ];
  const groupEntries = (): MenuEntry[] => [
    { label: "Status", checked: query.group == null, onSelect: () => setQuery((q) => { q.group = null; }) },
    ...db.fields.filter((f) => f.kind === "text" || f.kind === "checkbox").map((f) => ({
      label: f.name, checked: query.group === f.id, onSelect: () => setQuery((q) => { q.group = f.id; }),
    })),
  ];

  return (
    <div className="db-query">
      <label className="db-search"><Search size={13} />
        <input placeholder="Search" aria-label="Search records" value={search}
          onChange={(e) => { const v = e.target.value; setSearch(v); setQuery((q) => { q.search = v; }); }} />
      </label>
      <button type="button" className={cx("db-qbtn", query.filters.length > 0 && "on")} onClick={(e) => show(e.currentTarget, filterEntries())}>
        <ListFilter size={14} />{query.filters.length ? `Filter · ${query.filters.length}` : "Filter"}
      </button>
      <button type="button" className={cx("db-qbtn", !!query.sort && "on")} onClick={(e) => show(e.currentTarget, sortEntries())}>
        <ArrowUpDown size={14} />{sortTitle(db, query)}
      </button>
      {board && (
        <button type="button" className="db-qbtn" title="What the board's columns are" onClick={(e) => show(e.currentTarget, groupEntries())}>
          <Group size={14} />Group
        </button>
      )}
      {menu && <Menu anchor={menu.anchor} entries={menu.entries} onClose={() => setMenu(null)} />}
    </div>
  );
}

/** One line per filter: property, condition and value, each changeable, with "and" or "or". */
function FilterChips({ db, query, setQuery }: { db: Database; query: RecordQuery; setQuery: (fn: (q: RecordQuery) => void) => void }) {
  const change = (id: UUID, fn: (f: RecordQueryFilter) => void) => setQuery((q) => { const f = q.filters.find((x) => x.id === id); if (f) fn(f); });
  return (
    <div className="db-filters">
      {query.filters.map((filter, i) => (
        <div className="db-filter" key={filter.id}>
          {i === 0 ? <span className="where">Where</span> : (
            <select className="select" style={{ width: 52 }} value={query.matchAll ? "and" : "or"} onChange={(e) => { const all = e.target.value === "and"; setQuery((q) => { q.matchAll = all; }); }}>
              <option value="and">and</option><option value="or">or</option>
            </select>
          )}
          <span className="prop">{propertyName(db, filter.property)}</span>
          <Condition db={db} filter={filter} change={(fn) => change(filter.id, fn)} />
          <button type="button" className="rm" title="Remove this filter" aria-label="Remove this filter"
            onClick={() => setQuery((q) => { q.filters = q.filters.filter((f) => f.id !== filter.id); })}><CircleX size={15} /></button>
        </div>
      ))}
    </div>
  );
}

function Condition({ db, filter, change }: { db: Database; filter: RecordQueryFilter; change: (fn: (f: RecordQueryFilter) => void) => void }) {
  const kind = filterKind(db, filter.property);
  const ops = filterOps(kind);
  const needsValue = filter.op !== "isEmpty" && filter.op !== "notEmpty";
  // the Mac fills in a starting value when the picker appears
  useEffect(() => {
    if (kind === "status" && filter.value === "") change((f) => { f.value = "todo"; });
    if (kind === "date" && needsValue && filter.value === "") {
      const t = new Date(); t.setHours(0, 0, 0, 0);
      change((f) => { f.value = dateFieldString(t); });
    }
  }, [kind, needsValue, filter.value]); // eslint-disable-line react-hooks/exhaustive-deps
  const opSelect = (
    <select className="select" value={ops.some((o) => o.op === filter.op) ? filter.op : ops[0].op} onChange={(e) => { const op = e.target.value as QueryOp; change((f) => { f.op = op; }); }}>
      {ops.map((o) => <option key={o.op} value={o.op}>{o.title}</option>)}
    </select>
  );
  if (kind === "checkbox") return opSelect;
  if (kind === "status") return <>{opSelect}
    <select className="select" value={filter.value || "todo"} onChange={(e) => { const v = e.target.value; change((f) => { f.value = v; }); }}>
      {TASK_STATUSES.map((s) => <option key={s} value={s}>{statusTitle(s)}</option>)}
    </select></>;
  if (kind === "date") {
    const d = dateFieldValue(filter.value) ?? new Date();
    return <>{opSelect}{needsValue && <input type="date" className="input" value={dayInput(d)}
      onChange={(e) => { const x = parseDayInput(e.target.value); if (x) change((f) => { f.value = dateFieldString(x); }); }} />}</>;
  }
  return <>{opSelect}{needsValue && <TextValue value={filter.value} onChange={(v) => change((f) => { f.value = v; })} />}</>;
}

function TextValue({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [v, setV] = useState(value);
  useEffect(() => { setV(value); }, [value]);
  return <input className="input" style={{ width: 140 }} placeholder="Value" value={v} onChange={(e) => { setV(e.target.value); onChange(e.target.value); }} />;
}

// ---- table: every cell edits in place

function TableView({ db, rows, open }: { db: Database; rows: DbRecord[]; open: (r: DbRecord) => void }) {
  const [fieldMenu, setFieldMenu] = useState<{ anchor: Anchor; field?: Field } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Field | null>(null);
  const update = useWorkspace((s) => s.update);
  const [fieldEntries, setFieldEntries] = useState<{ anchor: Anchor; field: Field } | null>(null);
  const commit = (row: DbRecord, fn: (r: DbRecord) => void) => editRecord(db.id, row, fn);
  return (
    <div className="db-table-wrap">
      <table className="db-table" style={{ width: 640 + db.fields.length * 150 }}>
        <colgroup>
          <col style={{ width: 200 }} /><col style={{ width: 120 }} />
          {db.fields.map((f) => <col key={f.id} style={{ width: 150 }} />)}
          <col style={{ width: 140 }} /><col style={{ width: 140 }} /><col style={{ width: 40 }} />
        </colgroup>
        <thead>
          <tr>
            <th><div className="th">Name</div></th>
            <th><div className="th">Status</div></th>
            {db.fields.map((f) => (
              <th key={f.id}><button type="button" className="th" title={`${f.name} · ${f.kind}`}
                onClick={(e) => setFieldEntries({ anchor: anchorOf(e.currentTarget), field: f })}
                onContextMenu={(e) => { e.preventDefault(); setFieldEntries({ anchor: { x: e.clientX, y: e.clientY }, field: f }); }}>{f.name}</button></th>
            ))}
            <th><div className="th">Start</div></th>
            <th><div className="th">End</div></th>
            <th><button type="button" className="th" title="Add a field" aria-label="Add a field" onClick={(e) => setFieldMenu({ anchor: anchorOf(e.currentTarget) })}><Plus size={14} /></button></th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && <tr className="muted-row"><td colSpan={db.fields.length + 5}>No records match these filters</td></tr>}
          {rows.map((row) => (
            <tr key={row.id}>
              <td>
                <div className="db-titlecell">
                  <TextCell value={row.title} label="Name" onCommit={(v) => commit(row, (r) => { r.title = v; })} />
                  <button type="button" className="open" title="Open this record" onClick={() => open(row)}><Maximize2 size={11} />Open</button>
                </div>
              </td>
              <td>
                <select className="db-cell" aria-label="Status" value={row.status} onChange={(e) => { const v = e.target.value as TaskStatus; commit(row, (r) => { r.status = v; }); }}>
                  {TASK_STATUSES.map((s) => <option key={s} value={s}>{statusTitle(s)}</option>)}
                </select>
              </td>
              {db.fields.map((f) => <td key={f.id}><FieldCell field={f} row={row} commit={commit} /></td>)}
              <td><DateCell label="Start" value={tryParseDate(row.start)} onCommit={(d) => commit(row, (r) => setRecordDate(r, "start", d))} /></td>
              <td><DateCell label="End" value={tryParseDate(row.end)} disabled={!row.start} onCommit={(d) => commit(row, (r) => setRecordDate(r, "end", d))} /></td>
              <td />
            </tr>
          ))}
        </tbody>
      </table>
      <button type="button" className="db-addrow" onClick={() => open(makeRecord())}><Plus size={14} />New</button>
      {fieldMenu && (
        <Popover anchor={fieldMenu.anchor} onClose={() => setFieldMenu(null)}>
          <FieldForm db={db} field={fieldMenu.field} onDone={() => setFieldMenu(null)} />
        </Popover>
      )}
      {fieldEntries && <Menu anchor={fieldEntries.anchor} onClose={() => setFieldEntries(null)} entries={[
        { header: `${fieldEntries.field.name} · ${fieldEntries.field.kind.charAt(0).toUpperCase() + fieldEntries.field.kind.slice(1)}` },
        { label: "Rename…", onSelect: () => setFieldMenu({ anchor: fieldEntries.anchor, field: fieldEntries.field }) },
        { label: "Delete Field…", danger: true, onSelect: () => setConfirmDelete(fieldEntries.field) },
      ]} />}
      {confirmDelete && (
        <ConfirmSheet title={`Delete the field “${confirmDelete.name}”?`} message="Its values in every record are deleted too." ok="Delete"
          onCancel={() => setConfirmDelete(null)}
          onOk={() => { const id = confirmDelete.id; setConfirmDelete(null); update((w) => { const d = getDatabase(w, db.id); if (d) deleteFieldIn(d, id); }); }} />
      )}
    </div>
  );
}

/** A text cell: edits locally, saves on Enter or when it loses focus, Escape puts it back. */
function TextCell({ value, label, numeric, onCommit }: { value: string; label: string; numeric?: boolean; onCommit: (v: string) => boolean }) {
  const [v, setV] = useState(value);
  const focused = useRef(false);
  useEffect(() => { if (!focused.current) setV(value); }, [value]);
  const bad = numeric && v.trim() !== "" && parseDouble(v) === null;
  const done = () => { focused.current = false; if (v !== value && !onCommit(v)) setV(value); };
  return (
    <input className={cx("db-cell", bad && "bad")} aria-label={label} value={v} inputMode={numeric ? "decimal" : undefined}
      onFocus={() => { focused.current = true; }} onBlur={done} onChange={(e) => setV(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        if (e.key === "Escape") { e.stopPropagation(); setV(value); focused.current = false; requestAnimationFrame(() => (e.target as HTMLInputElement).blur()); }
      }} />
  );
}

function DateCell({ value, label, disabled, onCommit }: { value: Date | null; label: string; disabled?: boolean; onCommit: (d: Date | null) => void }) {
  return <input type="date" className={cx("db-cell", !value && "blank")} aria-label={label} disabled={disabled} value={value ? dayInput(value) : ""}
    onChange={(e) => onCommit(e.target.value === "" ? null : parseDayInput(e.target.value))} />;
}

function FieldCell({ field, row, commit }: { field: Field; row: DbRecord; commit: (row: DbRecord, fn: (r: DbRecord) => void) => boolean }) {
  const value = recordValue(row, field);
  switch (field.kind) {
    case "checkbox":
      return <label className="db-check"><input type="checkbox" aria-label={field.name} checked={value === "1"}
        onChange={(e) => { const on = e.target.checked; commit(row, (r) => setRecordValue(r, field, on ? "1" : "0")); }} /></label>;
    case "date":
      return <DateCell label={field.name} value={dateFieldValue(value)} onCommit={(d) => commit(row, (r) => setRecordValue(r, field, d ? dateFieldString(d) : ""))} />;
    default:
      return <TextCell value={value} label={field.name} numeric={field.kind === "number"} onCommit={(v) => commit(row, (r) => setRecordValue(r, field, v))} />;
  }
}

// ---- board: drag cards between columns

const DRAG_TYPE = "application/x-plume-record";

function BoardView({ db, rows, open }: { db: Database; rows: DbRecord[]; open: (r: DbRecord) => void }) {
  const [over, setOver] = useState<string | null>(null);
  const [dragging, setDragging] = useState<UUID | null>(null);
  const groups = databaseGroups(db, rows, db.query?.group);
  const newIn = (key: string) => { const r = makeRecord(); placeRecord(db, r, key); open(r); };
  const drop = (key: string, id: string) => {
    const row = db.records.find((r) => r.id === id);
    if (row) editRecord(db.id, row, (r) => placeRecord(db, r, key));
  };
  return (
    <div className="db-board">
      {groups.map((g) => (
        <div key={g.key || "none"} className={cx("db-col", over === g.key && "drop")}
          onDragOver={(e) => { if (e.dataTransfer.types.includes(DRAG_TYPE)) { e.preventDefault(); e.dataTransfer.dropEffect = "move"; setOver(g.key); } }}
          onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(null); }}
          onDrop={(e) => { e.preventDefault(); setOver(null); const id = e.dataTransfer.getData(DRAG_TYPE); if (id) drop(g.key, id); }}>
          <div className="db-col-title" title={g.title}>{g.title} · {g.rows.length}</div>
          {g.rows.map((row) => {
            const start = tryParseDate(row.start);
            return (
              <button key={row.id} type="button" draggable className={cx("db-card", dragging === row.id && "dragging")} onClick={() => open(row)}
                onDragStart={(e) => { e.dataTransfer.setData(DRAG_TYPE, row.id); e.dataTransfer.setData("text/plain", row.title); e.dataTransfer.effectAllowed = "move"; setDragging(row.id); }}
                onDragEnd={() => { setDragging(null); setOver(null); }}>
                <span>{row.title}</span>
                {start && <span className="date">{formatShort(start)}</span>}
              </button>
            );
          })}
          <button type="button" className="db-plain" onClick={() => newIn(g.key)}>＋ Add</button>
        </div>
      ))}
    </div>
  );
}

// ---- calendar

function Unscheduled({ rows, open }: { rows: DbRecord[]; open: (r: DbRecord) => void }) {
  const list = rows.filter((r) => !r.start);
  if (list.length === 0) return null;
  return (
    <div className="db-nodate">
      <span className="muted">No date</span>
      {list.map((r) => <button key={r.id} type="button" className="db-link" onClick={() => open(r)}>{r.title}</button>)}
    </div>
  );
}

function CalendarView({ rows, open }: { rows: DbRecord[]; open: (r: DbRecord) => void }) {
  const [month, setMonth] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); });
  const { offset, days, weekdays } = monthCells(month);
  const names = Array.from({ length: 7 }, (_, i) => new Intl.DateTimeFormat(undefined, { weekday: "short" }).format(new Date(2023, 0, 1 + i)));
  const step = (n: number) => setMonth((m) => new Date(m.getFullYear(), m.getMonth() + n, 1));
  const today = new Date();
  return (
    <div>
      <div className="db-cal-head">
        <span className="grow">{new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric" }).format(month)}</span>
        <button type="button" className="iconbtn" aria-label="Previous month" title="Previous month" onClick={() => step(-1)}><ChevronLeft size={16} /></button>
        <button type="button" className="iconbtn" aria-label="Next month" title="Next month" onClick={() => step(1)}><ChevronRight size={16} /></button>
      </div>
      <div className="db-cal" style={{ marginTop: 8 }}>
        {weekdays.map((w) => <div key={w} className="wd">{names[w]}</div>)}
        {Array.from({ length: offset }, (_, i) => <div key={"b" + i} />)}
        {days.map((day) => (
          <div key={day.getDate()} className="db-day">
            <button type="button" className={cx("num", isSameDay(day, today) && "today")}
              onClick={() => { const r = makeRecord(); setRecordDate(r, "start", day); open(r); }}>{day.getDate()}</button>
            {recordsOn(rows, day).map((r) => <button key={r.id} type="button" className="db-link" title={r.title} onClick={() => open(r)}>{r.title}</button>)}
          </div>
        ))}
      </div>
      <Unscheduled rows={rows} open={open} />
    </div>
  );
}

// ---- timeline, chart, dashboard

function TimelineView({ rows, open }: { rows: DbRecord[]; open: (r: DbRecord) => void }) {
  return (
    <div className="db-timeline">
      {timelineBars(rows).map(({ row, left, width }) => (
        <button key={row.id} type="button" className="db-tl-row" onClick={() => open(row)}>
          <span className="t">{row.title}</span>
          <span className="d">{recordDate(row.start)}{row.end ? " – " + recordDate(row.end) : ""}</span>
          <span className="db-tl-track"><span className="db-tl-bar" style={{ left: `${left * 100}%`, width: `${width * 100}%` }} /></span>
        </button>
      ))}
      <Unscheduled rows={rows} open={open} />
    </div>
  );
}

function ChartView({ rows }: { rows: DbRecord[] }) {
  const total = Math.max(1, rows.length);
  return (
    <div className="db-chart">
      <h3>Records by status</h3>
      {statusCounts(rows).map(({ status, count }) => (
        <div key={status} className="db-bar-row">
          <span className="lbl">{statusTitle(status)}</span>
          <span className="bar" role="progressbar" aria-valuenow={count} aria-valuemax={total}><span style={{ width: `${(count / total) * 100}%` }} /></span>
          <span className="n">{count}</span>
        </div>
      ))}
    </div>
  );
}

function DashboardView({ rows, open }: { rows: DbRecord[]; open: (r: DbRecord) => void }) {
  const done = rows.filter((r) => r.status === "done").length;
  const upcoming = upcomingRecords(rows);
  return (
    <div className="db-dash">
      <div className="big">{rows.length - done} open · {done} complete</div>
      <ChartView rows={rows} />
      <h3>Coming up</h3>
      {upcoming.length === 0 && <span className="muted">No upcoming records</span>}
      {upcoming.map((r) => <button key={r.id} type="button" className="db-link" onClick={() => open(r)}>{r.title}</button>)}
    </div>
  );
}
