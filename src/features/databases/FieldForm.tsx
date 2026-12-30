// "New field" (DatabasePage.fieldForm in DatabaseViews.swift), also used to rename a field.
import { useState } from "react";
import { FIELD_KINDS, getDatabase } from "@/core";
import type { Database, Field, FieldKind } from "@/core";
import { useWorkspace } from "@/store/workspace";
import { Button } from "@/ui";
import { addField, fieldNameError, renameField } from "./logic";

const kindTitle = (k: FieldKind) => k.charAt(0).toUpperCase() + k.slice(1);

export function FieldForm({ db, field, onDone }: { db: Database; field?: Field; onDone: () => void }) {
  const update = useWorkspace((s) => s.update);
  const [name, setName] = useState(field?.name ?? "");
  const [kind, setKind] = useState<FieldKind>(field?.kind ?? "text");
  const error = fieldNameError(db, name, field?.id);
  const unchanged = field && name.trim() === field.name;
  const submit = () => {
    if (error || unchanged) { if (unchanged) onDone(); return; }
    update((w) => {
      const d = getDatabase(w, db.id); if (!d) return;
      if (field) renameField(d, field.id, name); else addField(d, name, kind);
    });
    setName("");
    onDone();
  };
  return (
    <form className="db-fieldform" onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <h4>{field ? "Rename field" : "New field"}</h4>
      <input className="input" autoFocus placeholder="Name" aria-label="Name" value={name} onChange={(e) => setName(e.target.value)} />
      {!field && (
        <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>Type
          <select className="select" value={kind} onChange={(e) => setKind(e.target.value as FieldKind)}>
            {FIELD_KINDS.map((k) => <option key={k} value={k}>{kindTitle(k)}</option>)}
          </select>
        </label>
      )}
      {error && name.trim() !== "" && <span className="err">{error}</span>}
      <div className="actions">
        <Button type="submit" variant="primary" disabled={!!error}>{field ? "Rename" : "Add Field"}</Button>
      </div>
    </form>
  );
}
