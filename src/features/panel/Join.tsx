// The Join bar (Join.swift's menu bar item): a small always-on-top pill above the taskbar clock before a call,
// with a countdown and Join. The main window decides what it shows (`join://state`); clicks go back to it through
// localStorage (the two windows share one origin), except Join, which opens the link right here.
import { useEffect, useState } from "react";
import { CalendarClock, FileText, Video, X } from "lucide-react";
import { on, shell, windows } from "@/platform";
import { formatTime } from "@/core/format";
import { cx } from "@/ui";
import { JOIN_ACTION_KEY, countdown, serviceName, type JoinAction } from "../meetings/logic";
import "./join.css";

export interface JoinState { title: string; url: string; startsAt: number; color: string }

function send(action: JoinAction) {
  try { localStorage.setItem(JOIN_ACTION_KEY, JSON.stringify({ action, at: Date.now() })); } catch { /* ignore */ }
}

export function JoinBar() {
  const [state, setState] = useState<JoinState | null>(null);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const un = on<JoinState | null>("join://state", (s) => setState(s && s.title !== undefined ? s : null));
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => { clearInterval(t); void un.then((f) => f()); };
  }, []);
  if (!state) return <div className="jb" />;
  const seconds = (state.startsAt - now) / 1000;
  const when = countdown(seconds);
  const urgent = seconds <= 60;
  const meeting = !!state.url;
  const tip = `${state.title} at ${formatTime(new Date(state.startsAt))}${meeting ? `\nClick to join on ${serviceName(state.url)}` : ""}`;
  const join = () => { if (meeting) void shell.open(state.url); send(meeting ? "join" : "show"); };
  // right-click: the Mac item's menu (Join.swift clicked()), as a native menu; if it cannot open, it goes straight to the event
  const menu = (e: { preventDefault(): void }) => {
    e.preventDefault();
    void windows.popupMenu([
      { text: `${state.title} · ${formatTime(new Date(state.startsAt))}`, disabled: true },
      ...(meeting ? [{ text: `Join ${serviceName(state.url)}`, action: join }, { text: "Copy Link", action: () => send("copy") }] : []),
      { text: "Meeting Notes", action: () => send("notes") },
      { text: "Show in Plume", action: () => send("show") },
      "separator" as const,
      { text: "Hide Until Next Time", action: () => send("dismiss") },
      { text: "Meeting Settings…", action: () => send("settings") },
    ]).catch(() => send("show"));
  };
  return (
    <div className="jb">
      <div className={cx("jb-pill", urgent && "urgent")} title={tip} onContextMenu={menu}>
        <span className="jb-dot" style={{ background: state.color }} />
        <button className="jb-main" onClick={join}>
          {meeting ? <Video size={13} /> : <CalendarClock size={13} />}
          <span className="jb-title">{state.title}</span>
          <span className="jb-when">· {when}</span>
        </button>
        {meeting && <button className="jb-join" style={{ background: urgent ? "#ff3b30" : state.color }} onClick={join}>Join</button>}
        <button className="jb-icon" title="Meeting Notes" onClick={() => send("notes")}><FileText size={13} /></button>
        <button className="jb-icon" title="Hide Until Next Time" onClick={() => send("dismiss")}><X size={13} /></button>
      </div>
    </div>
  );
}
