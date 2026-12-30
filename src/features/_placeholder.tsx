import type { ReactNode } from "react";
/** A stand-in component until the owner of a feature area replaces it. */
export const Placeholder = (name: string) => function Stub(_props: Record<string, any>): ReactNode { return <div style={{ padding: 24, color: "var(--text-3)" }}>{name} is not built yet.</div>; };
