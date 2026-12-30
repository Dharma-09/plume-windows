// WorkspaceViews.swift `PageHeader`: a page's big title and an optional grey line under it.
import type { ReactNode } from "react";

export function PageHeader({ title, detail = "", children }: { title: string; detail?: string; /** extra controls at the right */ children?: ReactNode }) {
  return (
    <header className="page-header" style={children ? { display: "flex", alignItems: "flex-end", gap: 12 } : undefined}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <h1>{title}</h1>
        {detail && <div className="detail">{detail}</div>}
      </div>
      {children}
    </header>
  );
}
