import { beforeEach, describe, expect, it, vi } from "vitest";

const { detect, run, fetch } = vi.hoisted(() => ({ detect: vi.fn(), run: vi.fn(), fetch: vi.fn() }));
vi.mock("@/platform", async (orig) => {
  const real = await orig<typeof import("@/platform")>();
  return { ...real, cli: { ...real.cli, detect, run }, http: { ...real.http, fetch }, secrets: { ...real.secrets, get: vi.fn(async () => null) } };
});

import { usePrefs } from "@/store/prefs";
import { autoConnect, currentProvider } from "../ai";

const choose = (p: string) => usePrefs.getState().setExtra("ai.provider", p);

beforeEach(() => {
  detect.mockReset(); run.mockReset(); fetch.mockReset();
  choose("basic");
});

describe("autoConnect", () => {
  it("uses a signed-in Claude Code when nothing is chosen", async () => {
    detect.mockResolvedValue([{ name: "claude", path: "C:\\x\\claude.exe" }]);
    run.mockResolvedValue({ code: 0, stdout: "{}", stderr: "" });
    expect(await autoConnect()).toBe("claudeCode");
    expect(currentProvider()).toBe("claudeCode");
  });
  it("falls to Codex when Claude Code is missing", async () => {
    detect.mockResolvedValue([{ name: "codex", path: "C:\\x\\codex.exe" }]);
    run.mockResolvedValue({ code: 0, stdout: "", stderr: "" });
    expect(await autoConnect()).toBe("codex");
  });
  it("leaves things alone when no assistant is signed in", async () => {
    detect.mockResolvedValue([{ name: "claude", path: "C:\\x\\claude.exe" }]);
    run.mockResolvedValue({ code: 1, stdout: "", stderr: "not logged in" });
    expect(await autoConnect()).toBe("basic");
  });
  it("switches off an Ollama that is not running, keeps one that answers", async () => {
    choose("ollama");
    fetch.mockResolvedValue({ status: 200, headers: {}, body: "{}" });
    expect(await autoConnect()).toBe("ollama");
    fetch.mockRejectedValue(new Error("refused"));
    detect.mockResolvedValue([{ name: "claude", path: "C:\\x\\claude.exe" }]);
    run.mockResolvedValue({ code: 0, stdout: "{}", stderr: "" });
    expect(await autoConnect()).toBe("claudeCode");
  });
});
