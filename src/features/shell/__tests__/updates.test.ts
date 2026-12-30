import { beforeEach, describe, expect, it, vi } from "vitest";

const { check, ask, install } = vi.hoisted(() => ({ check: vi.fn(), ask: vi.fn(), install: vi.fn() }));
vi.mock("@/platform", async (orig) => ({ ...(await orig<typeof import("@/platform")>()), updates: { check, ask, install } }));
vi.mock("@/store/workspace", () => ({ flushWorkspace: vi.fn(async () => {}) }));

import { checkForUpdates } from "../updates";

const newer = { version: "0.2.0", notes: "Better.", date: null };

beforeEach(() => {
  vi.useRealTimers();
  localStorage.clear();
  check.mockReset(); ask.mockReset(); install.mockReset();
  check.mockResolvedValue(newer);
  ask.mockResolvedValue(false);
});

describe("update prompt", () => {
  it("asks once a day, however often it checks", async () => {
    await checkForUpdates(true);
    await checkForUpdates(true);
    await checkForUpdates(true);
    expect(ask).toHaveBeenCalledTimes(1);
  });
  it("asks again the next day if it was left for later", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2027, 0, 5, 10));
    await checkForUpdates(true);
    vi.setSystemTime(new Date(2027, 0, 5, 22));
    await checkForUpdates(true);
    expect(ask).toHaveBeenCalledTimes(1);
    vi.setSystemTime(new Date(2027, 0, 6, 9));
    await checkForUpdates(true);
    expect(ask).toHaveBeenCalledTimes(2);
  });
  it("the Settings button always asks", async () => {
    await checkForUpdates(true);
    await checkForUpdates(false);
    expect(ask).toHaveBeenCalledTimes(2);
  });
  it("installs when the person says yes, and says nothing when up to date", async () => {
    ask.mockResolvedValue(true);
    await checkForUpdates(true);
    await vi.waitFor(() => expect(install).toHaveBeenCalledTimes(1));
    check.mockResolvedValue(null);
    ask.mockClear();
    await checkForUpdates(true);
    expect(ask).not.toHaveBeenCalled();
  });
});
