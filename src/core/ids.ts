// Ids are UUIDs written in UPPERCASE, exactly as Swift's `UUID().uuidString`, so a workspace file made on a Mac and one
// made here use the same spelling and ids can be compared with ===.

function fallbackUUID(): string {
  const hex = (n: number) => Array.from({ length: n }, () => Math.floor(Math.random() * 16).toString(16)).join("");
  const variant = (8 + Math.floor(Math.random() * 4)).toString(16);
  return `${hex(8)}-${hex(4)}-4${hex(3)}-${variant}${hex(3)}-${hex(12)}`;
}

/** A fresh UPPERCASE uuid. */
export function newId(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  return (c?.randomUUID ? c.randomUUID() : fallbackUUID()).toUpperCase();
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Whether the text is spelled like a UUID (any case). */
export function isUUID(s: string | null | undefined): s is string {
  return typeof s === "string" && UUID_RE.test(s);
}

/** UPPERCASE a UUID-looking string; anything else is returned as it is. */
export function normalizeId<T extends string | null | undefined>(s: T): T {
  return (isUUID(s) ? s.toUpperCase() : s) as T;
}
