import { setCoreLocale } from "../dates";

/** Tests read dates in words, so pin the locale. */
export function pinLocale(): void { setCoreLocale("en-US"); }

/** "MM-DD HH:mm" in local time, like the Swift tests' `parts`. */
export function parts(d: Date | undefined | null): string {
  if (!d) return "nil";
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
