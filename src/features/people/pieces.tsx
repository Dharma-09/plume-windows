// People.swift pieces: Plume's avatars, someone's picture or initials on their colour, the red problem line, the request
// runner, the settings group with a caption, and the sign-in form (email, then the 6-digit code).
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { AlertTriangle, CheckCircle2, Hammer } from "lucide-react";
import { Button, Spinner, tagColor } from "@/ui";
import { shell } from "@/platform";
import { account, photo, useAccount } from "./account";
import { AVATAR_COUNT, Problem, avatarKey, avatarNumber, initials, isLocalServer, shown, type Person } from "./model";
import "./people.css";

const AVATAR_URLS: string[] = Object.entries(import.meta.glob("../../assets/avatars/avatar-*.jpg", { eager: true, query: "?url", import: "default" }) as Record<string, string>)
  .sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }))
  .map(([, url]) => url);

/** Plume's own avatar n (1…8), as a URL. */
export const avatarURL = (n: number): string | undefined => AVATAR_URLS[n - 1];
export const AVATARS = Array.from({ length: AVATAR_COUNT }, (_, i) => i + 1);

/**
 * Someone's picture, else Plume's own avatar for them (each person always gets the same one), else their initials on their
 * colour. Pass a `person` (a studio nine Person, or anything with a name/email/id/color/photo) or just a `name`; `seed`
 * picks the avatar when there is no id or email (e.g. the Windows user name when signed out).
 */
export function PersonAvatar({ person, name, seed, size = 32, className }: {
  person?: Partial<Person> | null; name?: string; seed?: string; size?: number; className?: string;
}) {
  const p = { name: person?.name ?? name ?? "", email: person?.email ?? "", id: person?.id ?? "", color: person?.color ?? "", photo: person?.photo ?? null };
  const [image, setImage] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    setImage(null);
    if (p.photo) void photo(p.photo).then((u) => { if (live) setImage(u); });
    return () => { live = false; };
  }, [p.photo]);
  const key = avatarKey(p) || seed || p.name;
  const plume = !p.photo ? avatarURL(avatarNumber(key)) : undefined;
  const label = shown(p) || p.name;
  const text = initials(p);
  return (
    <span className={"pp-avatar" + (className ? " " + className : "")} role="img" aria-label={label || "Person"}
      style={{ width: size, height: size, fontSize: size * 0.4, background: `color-mix(in srgb, ${tagColor(p.color || "blue")} 85%, transparent)` }}>
      {image ? <img src={image} alt="" draggable={false} /> : plume ? <img src={plume} alt="" draggable={false} /> : <span>{text || "?"}</span>}
    </span>
  );
}

/** A red line under a feature that says what went wrong and why. */
export function ProblemLine({ problem }: { problem: string | null | undefined }) {
  if (!problem) return null;
  return <div className="pp-problem" role="alert" aria-label={`Problem: ${problem}`}><AlertTriangle size={14} /><span>{problem}</span></div>;
}
export function DoneLine({ text }: { text: string | null | undefined }) {
  if (!text) return null;
  return <span className="pp-done"><CheckCircle2 size={14} />{text}</span>;
}

/** Runs a request, showing its progress and any problem (People.swift `Work`). */
export function useWork() {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const running = useRef(false);
  const mounted = useRef(true);
  useEffect(() => () => { mounted.current = false; }, []);
  const run = useCallback((success: string | null, job: () => Promise<void>) => {
    if (running.current) return;
    running.current = true; setBusy(true); setProblem(null); setDone(null);
    void (async () => {
      try { await job(); if (mounted.current) setDone(success); }
      catch (e) { if (mounted.current) setProblem(Problem.from(e, account.base()).message); }
      running.current = false;
      if (mounted.current) setBusy(false);
    })();
  }, []);
  return { busy, problem, done, run, setProblem, setDone };
}

/** A group of rows under a heading with a thin rule, with an optional caption (SettingsFrame.swift Group). */
export function Section({ title, caption, children }: { title?: string; caption?: ReactNode; children: ReactNode }) {
  return (
    <section className={"pp-group" + (title ? "" : " untitled")}>
      {title && <><div className="pp-group-title">{title}</div><hr className="pp-rule" /></>}
      <div>{children}</div>
      {caption && <div className="pp-caption">{caption}</div>}
    </section>
  );
}

/** Email, then the 6-digit code: Plume's one way to sign in. Used in Settings › Profile, People and the Join sheet. */
export function SignInForm() {
  const work = useWork();
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [codeSent, setCodeSent] = useState(false);
  const base = account.base();
  const local = isLocalServer(base);
  const digits = code.replace(/\D/g, "").length;

  const send = () => { if (!email || work.busy) return; work.run(null, async () => { await account.sendCode(email); setCodeSent(true); }); };
  const verify = () => { if (digits !== 6 || work.busy) return; work.run(null, async () => { await account.verify(email, code); }); };

  return (
    <div className="pp-signin">
      <div className="pp-hstack">
        <input className="input" style={{ width: 260 }} placeholder="name@example.com" type="email" value={email} disabled={codeSent} autoFocus
          onChange={(e) => setEmail(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") send(); }} />
        {codeSent
          ? <button type="button" className="pp-link" onClick={() => { setCodeSent(false); setCode(""); work.setProblem(null); }}>Use a different email</button>
          : <Button variant="primary" onClick={send} disabled={work.busy || !email}>Email me a code</Button>}
      </div>
      {codeSent && <>
        <div className="pp-note">Enter the 6-digit code sent to {email}. It works for 10 minutes. Not there? Look in Spam or Promotions.</div>
        <div className="pp-hstack">
          <input className="input pp-mono" style={{ width: 120 }} placeholder="123456" value={code} autoFocus inputMode="numeric" autoComplete="one-time-code"
            onChange={(e) => setCode(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") verify(); }} />
          <Button variant="primary" onClick={verify} disabled={work.busy || digits !== 6}>Sign in</Button>
          <button type="button" className="pp-link" onClick={send} disabled={work.busy}>Send a new code</button>
        </div>
        {local && (
          <div className="pp-hstack pp-small">
            <Hammer size={13} color="var(--t-orange)" />
            <span className="muted">Plume is using a test server on this PC ({base}), which doesn't send real email. The code is in the local mail catcher.</span>
            <Button size="sm" onClick={() => void shell.open("http://localhost:8025")}>Open</Button>
          </div>
        )}
      </>}
      {work.busy && <Spinner />}
      <ProblemLine problem={work.problem} />
    </div>
  );
}

/** Signed in? Shorthand for the places that only care about that. */
export const useSignedIn = () => useAccount((s) => s.signedIn);
