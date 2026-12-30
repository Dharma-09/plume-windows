// A fake Tauri bridge for the browser build: attachments and files in memory, events you can emit from the test.
export async function installMock(page) {
  await page.addInitScript(() => {
    const files = JSON.parse(localStorage.getItem('files') || '{}'); window.__files = files; window.__calls = []; window.__handlers = {};
    let cb = 1;
    window.__emit = (event, payload) => { for (const h of window.__handlers[event] ?? []) window["_" + h.cb]?.({ event, id: h.id, payload }); };
    window.__TAURI_INTERNALS__ = {
      transformCallback: (fn, once) => { const id = cb++; window["_" + id] = fn; return id; },
      unregisterCallback: () => {},
      convertFileSrc: (p) => p,
      metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main", windowLabel: "main" } },
      invoke: async (cmd, args) => {
        window.__calls.push([cmd, args && Object.keys(args).length ? JSON.stringify(args).slice(0, 80) : ""]);
        switch (cmd) {
          case "workspace_read": return { json: localStorage.getItem("ws"), modified: null, path: "C:\\Plume\\workspace.json" };
          case "workspace_write": case "workspace_write_force": localStorage.setItem("ws", args.json); return Date.now();
          case "workspace_folder": return "C:\\Plume";
          case "attachment_write": files["C:\\Plume\\Attachments\\" + args.id + ".png"] = args.base64; localStorage.setItem("files", JSON.stringify(files)); return "ok";
          case "read_file_base64": if (files[args.path]) return files[args.path]; throw new Error("nofile " + args.path);
          case "history_versions": return "[]";
          case "secret_get": return (window.__secrets || {})[args.key] ?? null;
          case "http_fetch": window.__posts = (window.__posts || []).concat([args.req]); return { status: 200, headers: {}, body: "ok" };
          case "speech_start": return null;
          case "speech_stop": return null;
          case "plugin:event|listen": { const id = Math.floor(Math.random() * 1e9); (window.__handlers[args.event] ??= []).push({ cb: args.handler, id }); return id; }
          case "plugin:event|unlisten": return null;
          default: return null;
        }
      },
    };
  });
}
