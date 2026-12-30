// SettingsFrame.swift's pieces on top of the shared ones in @/ui: a group with a caption, a switch row bound to a
// setting, a row that greys out when it does not apply, and a card.
import type { CSSProperties, ReactNode } from "react";
import { Group as UIGroup, Row, Switch, PaneHeader as UIPaneHeader, cx } from "@/ui";
import { usePrefs, type PrefsState } from "@/store/prefs";
import type { SettingsPaneId } from "@/store/nav";
import { paneInfo } from "./panes";

/** The top of a pane: its title and what it is for (SettingsPane.title / subtitle). */
export function PaneHeader({ pane }: { pane: SettingsPaneId }) {
  const p = paneInfo(pane);
  return <UIPaneHeader title={p.title} subtitle={p.subtitle} />;
}

/** A group of rows under a heading, with an optional grey caption below. */
export function Group({ title, caption, children }: { title?: string; caption?: ReactNode; children?: ReactNode }) {
  return <UIGroup title={title}>{children}{caption && <p className="set-caption">{caption}</p>}</UIGroup>;
}

/** A row that is shown but does nothing while `disabled` (SwiftUI's .disabled). */
export function Dim({ disabled, children }: { disabled?: boolean; children: ReactNode }) {
  return <div className={cx(disabled && "set-dim")} aria-disabled={disabled || undefined}>{children}</div>;
}

type BoolKey = { [K in keyof PrefsState]: PrefsState[K] extends boolean ? K : never }[keyof PrefsState];

/** A row with a switch bound to a Prefs setting. */
export function PrefSwitch({ title, detail, k }: { title: string; detail?: ReactNode; k: BoolKey }) {
  const on = usePrefs((s) => s[k]);
  const set = usePrefs((s) => s.set);
  return <Row label={title} desc={detail}><Switch label={title} checked={on} onChange={(v) => set({ [k]: v } as Partial<PrefsState>)} /></Row>;
}

/** A row with a switch bound to an `extra` setting. */
export function ExtraSwitch({ title, detail, k, fallback }: { title: string; detail?: ReactNode; k: string; fallback: boolean }) {
  const v = usePrefs((s) => s.extra[k]);
  const setExtra = usePrefs((s) => s.setExtra);
  const on = typeof v === "boolean" ? v : fallback;
  return <Row label={title} desc={detail}><Switch label={title} checked={on} onChange={(x) => setExtra(k, x)} /></Row>;
}

/** Reads and writes one `extra` setting. */
export function useExtra<T>(key: string, fallback: T): [T, (v: T) => void] {
  const v = usePrefs((s) => s.extra[key]);
  const setExtra = usePrefs((s) => s.setExtra);
  return [(v === undefined ? fallback : v) as T, (x: T) => setExtra(key, x)];
}

/** CardShape: a soft rounded card. */
export function Card({ children, style, className }: { children: ReactNode; style?: CSSProperties; className?: string }) {
  return <div className={cx("set-card", className)} style={style}>{children}</div>;
}
