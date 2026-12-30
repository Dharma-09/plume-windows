// The first name Home and the sidebar footer greet you with (HomeView.firstName / SidebarFooter.name). The Mac reads
// NSFullUserName(); Windows gives the web page only the account name (`shell.locale().userName`), so that stands in
// until you are signed in to Plume and your profile name takes over.
import { useEffect, useState } from "react";
import { shell } from "@/platform";
import { useAccount } from "@/features/people/account";

/** "Sam Patel" -> "Sam"; an all-lowercase Windows account name ("sam") gets its first letter capitalised. */
export function firstNameOf(full: string | null | undefined): string {
  const word = (full ?? "").trim().split(/[\s._]+/).filter(Boolean)[0] ?? "";
  if (!word) return "";
  return word === word.toLowerCase() ? word.charAt(0).toUpperCase() + word.slice(1) : word;
}

/** The profile name when signed in and set, else the Windows account name. */
export function pickName(profileName: string | null | undefined, osName: string | null | undefined): string {
  const p = (profileName ?? "").trim();
  return firstNameOf(p !== "" ? p : osName);
}

let osName: string | null = null;
let asked: Promise<void> | null = null;
function loadOsName(): Promise<void> {
  return asked ??= shell.locale().then((l) => { osName = l.userName ?? ""; }).catch(() => { osName = ""; });
}

/** Your first name: from your Plume profile when signed in, else the Windows account ("" until known or when unknown). */
export function useFirstName(): string {
  const profile = useAccount((s) => (s.signedIn ? s.me?.profile.name : ""));
  const [os, setOs] = useState(osName ?? "");
  useEffect(() => { void loadOsName().then(() => setOs(osName ?? "")); }, []);
  return pickName(profile, os);
}
