import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { resolve } from "node:path";

// Two windows: the big one (index.html) and the quick panel that drops from the tray (panel.html).
export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  resolve: { alias: { "@": resolve(__dirname, "src") } },
  server: { port: 1420, strictPort: true },
  build: {
    target: "chrome110",
    rollupOptions: { input: { main: resolve(__dirname, "index.html"), panel: resolve(__dirname, "panel.html"), join: resolve(__dirname, "join.html") } },
  },
  test: { environment: "jsdom", include: ["src/**/*.test.ts", "src/**/*.test.tsx"] },
});
