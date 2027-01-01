import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { adminHeaders, clearSession, getAdminToken, getPat, loadSession, peekSession, saveSession, SESSION_TTL_MS, setPat, signOut } from "./tokens";

// The browser's localStorage, as far as these functions use it.
beforeEach(() => {
  const store = new Map<string, string>();
  vi.stubGlobal("window", {});
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
  });
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe("admin session", () => {
  it("keeps a saved token until it expires", () => {
    vi.useFakeTimers({ now: 1_000 });
    saveSession("tok");
    expect(peekSession()).toBe("tok");
    expect(getAdminToken()).toBe("tok");
    expect(adminHeaders()).toEqual({ "Content-Type": "application/json", Authorization: "Bearer tok" });
    vi.setSystemTime(1_000 + SESSION_TTL_MS + 1);
    expect(peekSession()).toBeNull();
    expect(getAdminToken()).toBe("tok");
    expect(loadSession()).toBeNull();
    expect(getAdminToken()).toBe("");
  });

  it("expiring the session keeps the GitHub token", () => {
    saveSession("tok");
    setPat("ghp_x");
    clearSession();
    expect(getAdminToken()).toBe("");
    expect(getPat()).toBe("ghp_x");
  });

  it("signing out forgets the session and the GitHub token", () => {
    saveSession("tok");
    setPat("ghp_x");
    signOut();
    expect(peekSession()).toBeNull();
    expect(getAdminToken()).toBe("");
    expect(getPat()).toBe("");
  });
});
