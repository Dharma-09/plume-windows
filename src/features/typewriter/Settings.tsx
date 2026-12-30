// The typewriter section of Settings › Notes & pages (the "Typewriter mode" group in Settings.swift's NotesPane).
import { useMemo } from "react";
import { usePrefs } from "@/store/prefs";
import { Group, Row, Select, Switch } from "@/ui";
import { FACES, GOALS, readPrefs, type TypewriterPrefs } from "./logic";
import "./typewriter.css";

const setPref = <K extends keyof TypewriterPrefs>(key: K, value: TypewriterPrefs[K]) => usePrefs.getState().setExtra("typewriter." + key, value);

export function TypewriterSettings() {
  const extra = usePrefs((s) => s.extra);
  const p = useMemo(() => readPrefs(extra), [extra]);
  return (
    <Group title="Typewriter mode">
      <p className="tw-settings-caption">Open it from a page with Ctrl+Alt+T. Press Ctrl+/ there for all its shortcuts.</p>
      <Row label="Paper">
        <Select<TypewriterPrefs["theme"]> value={p.theme} onChange={(v) => setPref("theme", v)}
          options={[{ value: "auto", label: "Match the PC" }, { value: "day", label: "Day" }, { value: "night", label: "Night" }]} />
      </Row>
      <Row label="Typeface">
        <Select value={p.face} onChange={(v) => setPref("face", v)} options={FACES.map(([value, label]) => ({ value, label }))} />
      </Row>
      <Row label="Word goal">
        <Select value={p.goal} onChange={(v) => setPref("goal", v)} options={GOALS.map((g) => ({ value: g, label: g === 0 ? "None" : `${g} words` }))} />
      </Row>
      <Row label="Key sounds">
        <Switch label="Key sounds" checked={p.sound} onChange={(v) => setPref("sound", v)} />
      </Row>
      <Row label="Focus on the line being typed" desc="Fade every other line.">
        <Switch label="Focus on the line being typed" checked={p.focus} onChange={(v) => setPref("focus", v)} />
      </Row>
      <Row label="Show the machine" desc="The bail, scale and type guide around the paper.">
        <Switch label="Show the machine" checked={p.machine} onChange={(v) => setPref("machine", v)} />
      </Row>
    </Group>
  );
}
