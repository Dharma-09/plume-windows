// The notes editor's door to Plume AI (features/ai/ai.ts, owned by the AI area). Loaded lazily and optional: when the
// module isn't there (or no provider is set up) the AI buttons explain how to set it up instead of failing.
// Expected contract of features/ai/ai.ts (any of these may be missing):
//   askModel(o: { system?: string; prompt: string; signal?: AbortSignal }): Promise<string | { text: string }>
//   aiReady(): boolean                       — a provider is configured
//   providerConfig(): { title?: string; name?: string } | null
type AIModule = {
  askModel?: (o: { system?: string; prompt: string; signal?: AbortSignal }) => Promise<unknown>;
  aiReady?: () => boolean;
  providerConfig?: () => unknown;
};

const loaders = import.meta.glob<AIModule>("../ai/ai.ts");
let mod: AIModule | null = null;
let loading: Promise<AIModule | null> | null = null;

export function loadAI(): Promise<AIModule | null> {
  if (mod) return Promise.resolve(mod);
  const load = Object.values(loaders)[0];
  if (!load) return Promise.resolve(null);
  loading ??= load().then((m) => (mod = m), () => null);
  return loading;
}
void loadAI();

/** Whether a provider is set up (known only once the AI module loaded). */
export function aiReady(): boolean {
  try { return !!mod?.askModel && (typeof mod.aiReady === "function" ? mod.aiReady() : false); } catch { return false; }
}

/** The provider's name for "Uses …". */
export function providerTitle(): string {
  try {
    const c = mod?.providerConfig?.() as { title?: string; name?: string } | null | undefined;
    return c?.title ?? c?.name ?? "your AI provider";
  } catch { return "your AI provider"; }
}

export async function complete(system: string, prompt: string, signal?: AbortSignal): Promise<string> {
  const m = await loadAI();
  if (!m?.askModel) throw new Error("Plume AI isn’t set up yet. Choose a provider in Settings › Plume AI.");
  const r = await m.askModel({ system, prompt, signal });
  if (typeof r === "string") return r;
  const t = (r as { text?: unknown } | null)?.text;
  return typeof t === "string" ? t : String(r ?? "");
}
