// Settings › Meetings (Settings.swift MeetingsPane + Meetings.swift MeetingLinkSettings): where calls happen, when the
// alert comes, the Join bar, meeting notes, alerts and the morning briefing.
import { Button, Group, PaneHeader, Row, Select, Switch } from "@/ui";
import { usePrefs } from "@/store/prefs";
import { formatTime } from "@/core/format";
import { sendBriefing } from "../panel/services";
import { KEYS, useMeetingPref } from "./settings";
import { LINK_KINDS, linkKindPrefix, linkKindTitle, type LinkKind } from "./logic";
import { rereadCalls } from "./join";

const LEADS = [1, 2, 5, 10, 15, 20, 30, 45, 60];
const ALERTS = [5, 10, 15, 30, 60];

export function MeetingsPane() {
  const [kind, setKind] = useMeetingPref<LinkKind>(KEYS.kind, "jitsi");
  const [room, setRoom] = useMeetingPref<string>(KEYS.room, "");
  const [lead, setLead] = useMeetingPref<number>(KEYS.lead, 30);
  const [autoSend, setAutoSend] = useMeetingPref<boolean>(KEYS.autoSend, true);
  const [notesAuto, setNotesAuto] = useMeetingPref<boolean>(KEYS.notesAuto, true);
  const p = usePrefs();
  const prefix = linkKindPrefix(kind);
  const times = Array.from({ length: 13 }, (_, i) => 5 * 60 + i * 30);
  const timeLabel = (m: number) => { const d = new Date(); d.setHours(Math.floor(m / 60), m % 60, 0, 0); return formatTime(d); };
  const dim = (on: boolean) => (on ? undefined : { opacity: 0.45, pointerEvents: "none" as const });

  return (
    <div className="meetings-pane">
      <PaneHeader title="Meetings" subtitle="A Join button above the taskbar before each call." />

      <Group title="Scheduling">
        <p className="desc muted" style={{ margin: "6px 0 4px", fontSize: 12 }}>
          Ask Plume AI “set up a meeting with sam@example.com about the launch page tomorrow at 3”. You can also say it: click the microphone in Plume AI.
          It adds the event with the call link and an alert, and opens the invitation in your mail app with an .ics file to attach. Names are looked up in
          people you have met with. Join appears above the taskbar before it starts.
        </p>
        <Row label="Call link" desc="Added to every meeting Plume sets up">
          <Select value={kind} onChange={setKind} options={LINK_KINDS.map((k) => ({ value: k, label: linkKindTitle(k) }))} />
        </Row>
        {prefix && (
          <Row label={`Your ${linkKindTitle(kind)} room`} desc="Google, Microsoft, Zoom and Webex make new links only in their own apps; paste your personal room link here">
            <input className="input" style={{ width: 260 }} placeholder={prefix + "…"} value={room} onChange={(e) => setRoom(e.target.value)} spellCheck={false} />
          </Row>
        )}
        <Row label="Send invitations" desc={autoSend ? "Opened in your mail app as soon as the meeting is set up" : "Kept with the meeting for you to send when you choose"}>
          <Switch checked={autoSend} onChange={setAutoSend} label="Send invitations" />
        </Row>
        <Row label="Alert before" desc="A notification and Join above the taskbar">
          <Select value={lead} onChange={setLead} options={ALERTS.map((m) => ({ value: m, label: `${m} minutes` }))} />
        </Row>
      </Group>

      <Group title="Join from the taskbar">
        <p className="desc muted" style={{ margin: "6px 0 4px", fontSize: 12 }}>
          Before a call, a Join button with a countdown appears above the taskbar clock. Click it to open Zoom, Meet, Teams, Webex or FaceTime. It stays until the call is 10 minutes in.
        </p>
        <Row label="Show Join before calls"><Switch checked={p.joinBar} onChange={(v) => { p.set({ joinBar: v }); rereadCalls(); }} label="Show Join before calls" /></Row>
        <div style={dim(p.joinBar)}>
          <Row label="Show it">
            <Select value={p.joinLead} onChange={(v) => p.set({ joinLead: v })} options={LEADS.map((m) => ({ value: m, label: `${m} min before` }))} />
          </Row>
          <Row label="Also for events with no call link" desc="Shows a countdown to any timed event.">
            <Switch checked={p.joinAll} onChange={(v) => p.set({ joinAll: v })} label="Also for events with no call link" />
          </Row>
        </div>
      </Group>

      <Group title="Meeting notes">
        <p className="desc muted" style={{ margin: "6px 0 4px", fontSize: 12 }}>
          A notes page with the time, call link, attendees and agenda, and room for notes, decisions and action items. Every meeting's notes are kept in the Meeting notes folder and under Library › Meeting notes.
        </p>
        <Row label="Open meeting notes when a meeting starts" desc="Also when you click Join.">
          <Switch checked={notesAuto} onChange={setNotesAuto} label="Open meeting notes when a meeting starts" />
        </Row>
      </Group>

      <Group title="Alerts">
        <p className="desc muted" style={{ margin: "6px 0 4px", fontSize: 12 }}>A notice one minute before a call, with Join.</p>
        <Row label="Alert me when a call starts"><Switch checked={p.meetingAlert} onChange={(v) => p.set({ meetingAlert: v })} label="Alert me when a call starts" /></Row>
      </Group>

      <Group title="Morning briefing">
        <p className="desc muted" style={{ margin: "6px 0 4px", fontSize: 12 }}>Once a day: how many events, the first one, all-day events and the tasks due.</p>
        <Row label="Send me a briefing"><Switch checked={p.briefing} onChange={(v) => p.set({ briefing: v })} label="Send me a briefing" /></Row>
        <div style={dim(p.briefing)}>
          <Row label="At"><Select value={p.briefingTime} onChange={(v) => p.set({ briefingTime: v })} options={times.map((m) => ({ value: m, label: timeLabel(m) }))} /></Row>
        </div>
        <Row label="Try it now"><Button onClick={() => void sendBriefing()}>Send a Briefing</Button></Row>
      </Group>
    </div>
  );
}
