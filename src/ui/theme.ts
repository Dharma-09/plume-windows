import { useEffect } from "react";
import { usePrefs } from "@/store/prefs";

/** Applies the theme setting to <html data-theme>. Call once per window root. */
export function useApplyTheme() {
  const theme = usePrefs((s) => s.theme);
  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);
}
