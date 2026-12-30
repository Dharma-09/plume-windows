// Settings (Settings.swift, SettingsFrame.swift, StudioNineLicense.swift UI, StudioNineFeedback.swift).
export { SettingsPage, useSettingsNav, goToPane } from "./SettingsPage";
export { LockScreen, LicensePane, useLicense, isLocked } from "./license";
export { FeedbackPane, useFeedback, openFeedbackSite } from "./feedback";
export { PANES, SECTIONS, paneInfo, visiblePanes } from "./panes";

// "Suggest words as you type": listens on the document once this module is loaded in a window.
import { startSuggestions } from "./suggestDom";
startSuggestions();
