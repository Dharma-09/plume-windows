import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowUp, ArrowUpLeft, CircleCheck, Clock, Sparkles, TriangleAlert, X } from "lucide-react";
import { formatTime, formatWeekdayDayMonthShort, makeDraft, whenText, type CalEvent, type Draft } from "@/core";
import { shell } from "@/platform";
import { useNav } from "@/store/nav";
import { usePrefs } from "@/store/prefs";
import { Button, IconButton, Spinner, cx } from "@/ui";
import { modelStatus, useProviderConfig } from "./ai";
import { brainAsk, type Answer } from "./ask";
import { addDraft, undoLastAdd } from "./calendar";
import { AskBadge } from "./icons";
import "./ai.css";

const EXAMPLES = ["What's on tomorrow?", "When am I free Friday for an hour?", "Next call", "How busy is this week?",
  "When is my dentist?", "I have a meeting tomorrow with Jam at 3", "Remind me to call mum Sunday 6pm"];

/** Ask Plume (Ctrl+K): questions about your days, answered by rules or the chosen model; plans are added with Undo. */
export function AskSheet({ onClose, initial }: { onClose?: () => void; initial?: string }) {
  const close = onClose ?? (() => useNav.getState().patch({ showAsk: false }));
  useProviderConfig();
  const [question, setQuestion] = useState(initial ?? "");
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [thinking, setThinking] = useState(false);
  const [note, setNote] = useState<{ text: string; failed: boolean } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const alive = useRef(true);
  useEffect(() => { input.current?.focus(); return () => { alive.current = false; }; }, []);
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); close(); } };
    window.addEventListener("keydown", h, true);
    return () => window.removeEventListener("keydown", h, true);
  }, [close]);
  useEffect(() => { if (initial) ask(initial); /* eslint-disable-line react-hooks/exhaustive-deps */ }, []);

  function ask(text?: string) {
    if (text !== undefined) setQuestion(text);
    const q = (text ?? question).trim();
    if (!q || thinking) return;
    setThinking(true);
    setNote(null);
    void brainAsk(q).then((a) => { if (alive.current) { setAnswer(a); setThinking(false); } },
      (e) => { if (alive.current) { setAnswer({ text: String(e instanceof Error ? e.message : e), items: [], slots: [] }); setThinking(false); } });
  }

  async function add(draft: Draft) {
    const r = await addDraft(draft);
    if (!alive.current) return;
    if (r.ok) { setNote({ text: r.note, failed: false }); setAnswer((a) => (a ? { ...a, draft: undefined } : a)); }
    else setNote({ text: r.error, failed: true });
  }

  function book([from, to]: [Date, Date]) {
    const minutes = usePrefs.getState().defaultMinutes;
    const end = new Date(Math.min(to.getTime(), from.getTime() + minutes * 60_000));
    void add(makeDraft("Focus time", { start: from, end, whenSaid: true }));
  }

  return createPortal(
    <div className="scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className="sheet ai-ask" role="dialog" aria-modal="true" aria-label="Ask Plume">
        <div className="ai-ask-head">
          <AskBadge />
          <h2>Ask Plume</h2>
          <span className="grow" />
          <IconButton title="Close" onClick={close}><X size={16} /></IconButton>
        </div>
        <div className="ai-ask-field">
          <input ref={input} className="ai-ask-input" placeholder="Ask about your days, or say “add …”" value={question}
            onChange={(e) => setQuestion(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); ask(); } }} />
          {thinking && <Spinner />}
          <button type="button" className="ai-round" aria-label="Ask Plume" disabled={!question.trim() || thinking} onClick={() => ask()}>
            <ArrowUp size={14} strokeWidth={2.6} />
          </button>
        </div>
        <div className="ai-ask-scroll">
          {answer ? <AnswerCard answer={answer} onUndo={() => { void undoLastAdd(); setAnswer({ text: "Removed.", items: [], slots: [] }); }} onAdd={add} onBook={book} />
            : (
              <div className="ai-examples">
                <div className="ai-caption">Try</div>
                <div className="ai-wrap">
                  {EXAMPLES.map((t) => (
                    <button key={t} type="button" className="ai-example" disabled={thinking} onClick={() => ask(t)}>
                      <ArrowUpLeft size={13} />{t}
                    </button>
                  ))}
                </div>
              </div>
            )}
        </div>
        {note && (
          <div className={cx("ai-note", note.failed ? "bad" : "good")}>
            {note.failed ? <TriangleAlert size={14} /> : <CircleCheck size={14} />}{note.text}
          </div>
        )}
        <div className="ai-status">{modelStatus()}</div>
      </div>
    </div>, document.body);
}

function AnswerCard({ answer, onUndo, onAdd, onBook }: { answer: Answer; onUndo: () => void; onAdd: (d: Draft) => void; onBook: (s: [Date, Date]) => void }) {
  return (
    <div className="ai-card">
      <div className="ai-card-text"><Sparkles size={14} className="faint" /><span className="selectable">{answer.text}</span></div>
      {answer.added && (
        <div className="ai-card-row">
          <span className="ai-ok"><CircleCheck size={14} />Saved to your calendar</span>
          <span className="grow" />
          <Button size="sm" onClick={onUndo}>Undo</Button>
        </div>
      )}
      {answer.draft && (
        <div className="ai-card-row">
          <b>{answer.draft.title}</b><span className="muted">{whenText(answer.draft)}</span>
          <span className="grow" />
          <Button variant="primary" size="sm" onClick={() => onAdd(answer.draft!)}>Add</Button>
        </div>
      )}
      {answer.slots.length > 0 && (
        <div className="ai-list">
          {answer.slots.map((s, i) => (
            <div key={i} className="ai-card-row">
              <Clock size={14} className="ai-green" /><span className="ai-mono">{formatTime(s[0])} – {formatTime(s[1])}</span>
              <span className="grow" />
              <Button size="sm" onClick={() => onBook(s)}>Book</Button>
            </div>
          ))}
        </div>
      )}
      {answer.items.length > 0 && (
        <div className="ai-list">
          {answer.items.map((e) => <EventRow key={e.id + e.start} e={e} />)}
        </div>
      )}
    </div>
  );
}

function EventRow({ e }: { e: CalEvent }) {
  const start = new Date(e.start);
  return (
    <div className="ai-event">
      <span className="ai-event-bar" style={{ background: e.color || "var(--accent)" }} />
      <div className="ai-event-body">
        <div className="ai-event-title">{e.title}</div>
        <div className="ai-event-when">{formatWeekdayDayMonthShort(start)} · {e.allDay ? "All day" : formatTime(start)}</div>
      </div>
      {e.callLink && <Button variant="primary" size="sm" onClick={() => void shell.open(e.callLink!)}>Join</Button>}
    </div>
  );
}
