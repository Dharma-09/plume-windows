// Settings › Profile (People.swift ProfilePane): sign in with your email (one way, no passwords) and set up how others see you.
// The Settings frame draws the pane's title ("Profile") above this.
import { useEffect, useMemo, useState } from "react";
import { Button, Spinner, tagColor } from "@/ui";
import { inTauri, shell } from "@/platform";
import { account, useAccount } from "./account";
import { DoneLine, PersonAvatar, ProblemLine, Section, SignInForm, avatarURL, AVATARS, useWork } from "./pieces";
import { PERSON_COLORS, PROFILE_ROWS, shown, type Person } from "./model";

export function ProfilePane() {
  const signedIn = useAccount((s) => s.signedIn);
  const me = useAccount((s) => s.me);
  if (signedIn && me) return <Profile p={me.profile} />;
  return (
    <div className="pp-pane">
      <Section title="Sign in" caption="Sign in with your email to share workspaces, invite people and set up meetings with them. studio nine emails you a 6-digit code: there's no password. Your notes stay on your PC.">
        <div className="pp-pad"><SignInForm /></div>
      </Section>
    </div>
  );
}

const TIME_ZONES: string[] = (() => { try { return Intl.supportedValuesOf("timeZone"); } catch { return []; } })();

function Profile({ p }: { p: Person }) {
  const work = useWork();
  const problem = useAccount((s) => s.problem);
  const [fields, setFields] = useState<Record<string, string>>({});
  useEffect(() => { void account.refresh(); }, []);

  const current = (key: string) => String((p as unknown as Record<string, unknown>)[key] ?? "");
  const value = (key: string) => fields[key] ?? current(key);
  const change = (key: string, v: string) => setFields((f) => { const n = { ...f }; if (v === current(key)) delete n[key]; else n[key] = v; return n; });
  const preview = useMemo(() => ({ ...p, name: fields.name ?? p.name, color: fields.color ?? p.color }), [p, fields.name, fields.color]);
  const dirty = Object.keys(fields).length > 0;
  const zones = useMemo(() => { const z = value("timezone"); return z && !TIME_ZONES.includes(z) ? [z, ...TIME_ZONES] : TIME_ZONES; }, [fields.timezone, p.timezone]);

  const usePicture = (src: string) => work.run("Picture updated.", () => account.setPhoto(src));
  const choosePhoto = async () => {
    if (inTauri) {
      const files = await shell.pickFile({ filters: [{ name: "Pictures", extensions: ["png", "jpg", "jpeg", "webp", "gif", "bmp"] }] });
      const path = files?.[0]; if (!path) return;
      work.run("Picture updated.", async () => {
        const ext = path.split(".").pop()?.toLowerCase() ?? "jpeg";
        const b64 = await shell.readFileBase64(path);
        await account.setPhoto(`data:image/${ext === "jpg" ? "jpeg" : ext};base64,${b64}`);
      });
    } else {
      const input = document.createElement("input");
      input.type = "file"; input.accept = "image/png,image/jpeg,image/webp,image/gif";
      input.onchange = () => { const f = input.files?.[0]; if (f) usePicture(URL.createObjectURL(f)); };
      input.click();
    }
  };
  const save = () => { const changes = fields; work.run("Saved.", async () => { await account.saveProfile(changes); setFields({}); }); };

  return (
    <div className="pp-pane" onKeyDown={(e) => { if (e.key === "Enter" && (e.target as HTMLElement).tagName === "INPUT" && dirty && !work.busy) save(); }}>
      <Section title="Profile" caption="People in your workspaces see this. Plume uses your name and email when it sends meeting invitations.">
        <div className="pp-pad pp-vstack" style={{ gap: 14 }}>
          <div className="pp-hstack" style={{ gap: 14, alignItems: "flex-start" }}>
            <PersonAvatar person={preview} size={64} />
            <div className="pp-vstack" style={{ gap: 6 }}>
              <div className="pp-headline">{shown(preview)}</div>
              <div className="muted selectable">{p.email}</div>
              <div className="pp-hstack" style={{ gap: 6 }}>
                {AVATARS.map((n) => { const url = avatarURL(n); return url && (
                  <button key={n} type="button" className="pp-pick" title="Use this picture" aria-label={`Use picture ${n}`} disabled={work.busy} onClick={() => usePicture(url)}>
                    <img src={url} alt="" draggable={false} />
                  </button>); })}
              </div>
              <div className="pp-hstack">
                <Button onClick={() => void choosePhoto()} disabled={work.busy}>Choose picture…</Button>
                {p.photo && <Button onClick={() => work.run(null, () => account.removePhoto())} disabled={work.busy}>Remove picture</Button>}
              </div>
            </div>
          </div>
          <hr className="pp-rule" />
          {PROFILE_ROWS.map(([key, title, hint]) => (
            <label key={key} className="pp-field">
              <span>{title}</span>
              <input className="input" placeholder={hint} value={value(key)} onChange={(e) => change(key, e.target.value)} />
            </label>
          ))}
          <div className="pp-field">
            <span>Time zone</span>
            <div className="pp-hstack">
              <select className="select" value={value("timezone")} onChange={(e) => change("timezone", e.target.value)} aria-label="Time zone">
                <option value="">Not shown</option>
                {zones.map((z) => <option key={z} value={z}>{z.replace(/_/g, " ")}</option>)}
              </select>
              <button type="button" className="pp-link" onClick={() => change("timezone", Intl.DateTimeFormat().resolvedOptions().timeZone)}>Use this PC's</button>
            </div>
          </div>
          <label className="pp-field" style={{ alignItems: "flex-start" }}>
            <span>About you</span>
            <textarea className="input" rows={3} placeholder="A line or two" value={value("bio")} onChange={(e) => change("bio", e.target.value)} />
          </label>
          <div className="pp-field">
            <span>Colour</span>
            <div className="pp-hstack" style={{ gap: 6 }}>
              {PERSON_COLORS.map((name) => (
                <button key={name} type="button" className={"pp-swatch" + ((fields.color ?? p.color) === name ? " on" : "")} style={{ background: tagColor(name) }}
                  title={name[0]!.toUpperCase() + name.slice(1)} aria-label={`${name} colour`} onClick={() => change("color", name)} />
              ))}
            </div>
          </div>
          <div className="pp-hstack">
            <Button variant="primary" onClick={save} disabled={!dirty || work.busy}>Save profile</Button>
            {dirty && <button type="button" className="pp-link" onClick={() => setFields({})}>Discard changes</button>}
            {work.busy && <Spinner />}
            {!dirty && <DoneLine text={work.done} />}
          </div>
          <ProblemLine problem={work.problem ?? problem} />
        </div>
      </Section>
      <Section title="Signed in" caption="Signing out here doesn't sign the studio nine launcher out.">
        <div className="pp-pad pp-hstack">
          <span className="grow selectable">{p.email}</span>
          <Button onClick={() => void account.signOut()}>Sign out</Button>
        </div>
      </Section>
    </div>
  );
}
