import { Code, Globe, Hexagon, Laptop, Monitor, Sparkles, Sun, Terminal } from "lucide-react";
import type { ProviderId } from "./providers";

/** Stand-ins for the Mac's SF Symbols per provider. */
export function ProviderIcon({ id, size = 16 }: { id: ProviderId; size?: number }) {
  switch (id) {
    case "codex": return <Terminal size={size} />;
    case "claudeCode": return <Code size={size} />;
    case "claude": return <Sun size={size} />;
    case "openAI": return <Hexagon size={size} />;
    case "gemini": return <Sparkles size={size} />;
    case "grok": return <Globe size={size} />;
    case "basic": return <Laptop size={size} />;
    case "ollama": return <Monitor size={size} />;
  }
}

/** The round Ask Plume badge. */
export function AskBadge({ size = 30 }: { size?: number }) {
  return <span className="ai-badge" style={{ width: size, height: size }}><Sparkles size={size * 0.47} /></span>;
}
