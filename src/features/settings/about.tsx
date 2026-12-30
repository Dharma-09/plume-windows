// Settings › About (AboutPane in Settings.swift).
import { useEffect, useState } from "react";
import { Calendar, CloudOff, type LucideIcon } from "lucide-react";
import { Group } from "./pieces";
import { Card } from "./pieces";
import { appVersion, openFeedbackSite } from "./feedback";
import appIcon from "./appicon.png";
import { checkForUpdates } from "@/features/shell/updates";

const FACTS: [LucideIcon, string][] = [
  [Calendar, "Plume reads your calendars through Windows, on this PC. They are never sent anywhere."],
  [CloudOff, "Plume sends nothing anywhere beyond checking your studio nine licence and looking for updates on GitHub, unless you turn on an AI provider, the weather or a connection."],
];

export function AboutPane() {
  const [version, setVersion] = useState("–");
  const [checking, setChecking] = useState(false);
  useEffect(() => { void appVersion().then(setVersion); }, []);
  return (
    <>
      <Card className="about-card">
        <img src={appIcon} width={96} height={96} alt="" />
        <div className="about-name">Plume</div>
        <div className="muted">Version {version}</div>
        <button type="button" className="set-link" disabled={checking} onClick={() => { setChecking(true); void checkForUpdates(false).finally(() => setChecking(false)); }}>{checking ? "Checking…" : "Check for updates"}</button>
      </Card>
      <Group title="Private by design">
        {FACTS.map(([Icon, text], i) => (
          <div key={i} className="about-fact"><Icon size={16} color="var(--accent)" /><span>{text}</span></div>
        ))}
      </Group>
      <div className="about-center"><button type="button" className="set-link" onClick={() => void openFeedbackSite()}>Report a bug or request a feature</button></div>
      <div className="about-center muted about-copy">© 2026 studio nine</div>
    </>
  );
}
