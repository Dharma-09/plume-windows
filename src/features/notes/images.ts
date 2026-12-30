// Pictures in pages: covers, image blocks and pasted/dropped images. As on the Mac, a new picture is stored once as
// Attachments/<UUID>.png beside workspace.json and the block keeps only the UUID in `ref`; a cover picture is the path of
// the file. Older pages that hold a data URL are still shown. Everything is read through the platform layer.
import { useEffect, useState } from "react";
import { isUUID, newId } from "@/core";
import { shell, workspaceFile, inTauri } from "@/platform";
import { useWorkspace } from "@/store/workspace";

export const COVERS = ["sunset", "ocean", "forest", "lavender", "sand", "mono", "rose", "night"];
const GRADIENTS: Record<string, [string, string]> = {
  sunset: ["#ff9500", "#ff2d55"], ocean: ["#007aff", "#30b0c7"], forest: ["#34c759", "#00c7be"], lavender: ["#af52de", "rgba(255,45,85,.7)"],
  sand: ["rgba(255,204,0,.8)", "rgba(255,149,0,.8)"], rose: ["#ff2d55", "rgba(255,59,48,.8)"], night: ["#5856d6", "#000"], mono: ["#8e8e93", "rgba(0,0,0,.8)"],
};
export const coverGradient = (name: string) => { const [a, b] = GRADIENTS[name] ?? GRADIENTS.mono; return `linear-gradient(135deg, ${a}, ${b})`; };
export const coverIsImage = (cover: string) => cover !== "" && !(cover in GRADIENTS);

const cache = new Map<string, string>();

const mimeOf = (path: string) => {
  const ext = path.split(".").pop()?.toLowerCase() ?? "png";
  return ({ jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", bmp: "image/bmp", svg: "image/svg+xml", heic: "image/heic" } as Record<string, string>)[ext] ?? "image/png";
};

/** The file an image ref lives in (an attachment id's file beside the workspace, or the path itself); null for data URLs and web addresses. */
export async function imagePath(ref: string | null | undefined): Promise<string | null> {
  if (!ref || ref.startsWith("data:") || ref.startsWith("blob:") || /^https?:\/\//i.test(ref)) return null;
  if (isUUID(ref)) {
    if (!inTauri) return null;
    return `${(await workspaceFile.folder()).replace(/[\\/]+$/, "")}\\Attachments\\${ref.toUpperCase()}.png`;
  }
  return ref;
}

/** A src for an image ref (data URL, web address, attachment id or file path), or null when it can't be read. */
export async function imageSrc(ref: string | null | undefined): Promise<string | null> {
  if (!ref) return null;
  if (ref.startsWith("data:") || /^https?:\/\//i.test(ref) || ref.startsWith("blob:")) return ref;
  const hit = cache.get(ref);
  if (hit) return hit;
  if (!inTauri) return null;
  let path = ref;
  if (isUUID(ref)) {
    const dir = await workspaceFile.folder();
    path = `${dir.replace(/[\\/]+$/, "")}\\Attachments\\${ref.toUpperCase()}.png`;
  }
  try {
    const b64 = await shell.readFileBase64(path);
    const src = `data:${mimeOf(path)};base64,${b64}`;
    cache.set(ref, src);
    return src;
  } catch { return null; }
}

/** The src of an image ref, loaded once: undefined while loading, null when it failed. */
export function useImageSrc(ref: string | null | undefined, attempt = 0): string | null | undefined {
  const [src, setSrc] = useState<string | null | undefined>(() => (ref && (ref.startsWith("data:") || /^https?:/.test(ref)) ? ref : cache.get(ref ?? "")));
  useEffect(() => {
    let live = true;
    if (!ref) { setSrc(null); return; }
    if (cache.has(ref) || ref.startsWith("data:") || /^https?:/.test(ref)) { setSrc(cache.get(ref) ?? ref); return; }
    setSrc(undefined);
    void imageSrc(ref).then((s) => { if (live) setSrc(s); });
    return () => { live = false; };
  }, [ref, attempt]);
  return src;
}

const MAX_SIDE = 4096;

const readDataUrl = (blob: Blob) => new Promise<string>((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result));
  r.onerror = () => reject(r.error);
  r.readAsDataURL(blob);
});

/** A picture re-encoded as PNG (what the Mac keeps in Attachments), at most MAX_SIDE px on its long side. Null if it can't be drawn. */
export async function blobToPng(blob: Blob, max = MAX_SIDE): Promise<string | null> {
  try {
    const raw = await readDataUrl(blob);
    const img = await new Promise<HTMLImageElement>((resolve, reject) => { const i = new Image(); i.onload = () => resolve(i); i.onerror = reject; i.src = raw; });
    const w = img.naturalWidth || 1024, h = img.naturalHeight || 1024;
    const scale = Math.min(1, max / Math.max(w, h));
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(w * scale));
    c.height = Math.max(1, Math.round(h * scale));
    c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
    const png = c.toDataURL("image/png");
    return png.startsWith("data:image/png") ? png : null;
  } catch { return null; }
}

/** A picture as a data URL to keep inside the page (used outside the app, where there is no folder to put it in). */
export async function blobToDataUrl(blob: Blob, max = 1600): Promise<string> {
  const raw = await readDataUrl(blob);
  if (blob.type === "image/gif" || blob.type === "image/svg+xml") return raw;
  const png = await blobToPng(blob, max);
  if (!png) return raw;
  if (Math.max(png.length, 0) > 1_500_000) {
    // large photographs stay small as JPEG
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => { const i = new Image(); i.onload = () => resolve(i); i.onerror = reject; i.src = png; });
      const c = document.createElement("canvas"); c.width = img.naturalWidth; c.height = img.naturalHeight;
      c.getContext("2d")!.drawImage(img, 0, 0);
      return c.toDataURL("image/jpeg", 0.86);
    } catch { return png; }
  }
  return png;
}

/**
 * Keeps a picture the way the Mac does (NoteImage.insert): as `Attachments/<UUID>.png` beside workspace.json, and returns
 * the UUID to put in the block's ref. Outside the app, or when the file can't be written, the picture stays inside the
 * page as a data URL (still shown, never lost). Never throws.
 */
export async function storeImage(blob: Blob): Promise<string> {
  if (inTauri) {
    const png = await blobToPng(blob);
    if (png) {
      const id = newId().toUpperCase();
      try {
        await workspaceFile.storeImage(id, png.slice(png.indexOf(",") + 1));
        cache.set(id, png);
        return id;
      } catch (e) {
        useWorkspace.getState().setNotice("Couldn’t save this image to the workspace folder, so it stays inside the page. " + String(e));
      }
    } else {
      useWorkspace.getState().setNotice("Plume couldn’t read this image.");
    }
  }
  return blobToDataUrl(blob);
}

/** The first picture on a clipboard or in a drop, if any. */
export function imageFrom(data: DataTransfer | null): File | null {
  if (!data) return null;
  for (const item of Array.from(data.items ?? [])) {
    if (item.kind === "file" && item.type.startsWith("image/")) { const f = item.getAsFile(); if (f) return f; }
  }
  for (const f of Array.from(data.files ?? [])) if (f.type.startsWith("image/")) return f;
  return null;
}

async function pickedBlob(path: string): Promise<Blob> {
  const b64 = await shell.readFileBase64(path);
  return (await fetch(`data:${mimeOf(path)};base64,${b64}`)).blob();
}

const IMAGE_FILTER = [{ name: "Images", extensions: ["png", "jpg", "jpeg", "gif", "webp", "bmp"] }];

/**
 * Pages made by earlier Windows builds hold pictures as data URLs, which the Mac can't show. In the app, moves each one of
 * a page into Attachments and leaves its id in the block (quietly: no "updated", no history). Returns how many moved.
 */
export async function migrateDataImages(noteId: string): Promise<number> {
  if (!inTauri) return 0;
  const note = useWorkspace.getState().ws.notes.find((n) => n.id === noteId);
  const old = (note?.blocks ?? []).filter((b) => b.kind === "image" && typeof b.ref === "string" && b.ref.startsWith("data:image/"));
  const moved: [string, string, string][] = [];
  for (const b of old) {
    try {
      const ref = await storeImage(await (await fetch(b.ref!)).blob());
      if (isUUID(ref)) moved.push([b.id, b.ref!, ref]);
    } catch { /* it stays inside the page */ }
  }
  if (moved.length === 0) return 0;
  useWorkspace.getState().update((w) => {
    const n = w.notes.find((x) => x.id === noteId);
    for (const [block, was, ref] of moved) { const b = n?.blocks.find((x) => x.id === block); if (b && b.ref === was) b.ref = ref; }
  });
  return moved.length;
}

/** Asks for a picture file and keeps it as a page picture (an attachment id); null when cancelled. */
export async function pickImage(): Promise<string | null> {
  if (inTauri) {
    const path = (await shell.pickFile({ filters: IMAGE_FILTER }))?.[0];
    return path ? storeImage(await pickedBlob(path)) : null;
  }
  const f = await pickBrowserFile();
  return f ? storeImage(f) : null;
}

/** Asks for a cover picture. As on the Mac, the cover is the picture file's path (kept where it is); outside the app a data URL. */
export async function pickCoverImage(): Promise<string | null> {
  if (inTauri) return (await shell.pickFile({ filters: IMAGE_FILTER }))?.[0] ?? null;
  const f = await pickBrowserFile();
  return f ? blobToDataUrl(f) : null;
}

function pickBrowserFile(): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file"; input.accept = "image/*";
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.click();
  });
}
