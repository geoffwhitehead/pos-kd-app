import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fetchKitchenDisplay } from "./fetchKitchenDisplay";
import {
  loadStoredAuthSession,
  saveStoredAuthSession,
} from "../lib/authStorage";

vi.mock("../config/api", () => ({
  getApiBaseUrl: () => "",
  buildApiUrl: (_base: string, path: string) => path,
}));
const session = { accessToken: "expired", refreshToken: "pos2.board.old" };
const next = { accessToken: "fresh", refreshToken: "pos2.board.new" };
const board = {
  source: "diary",
  warnings: [],
  freshness: { bookingsLastSuccessAt: "2026-10-27T12:00:00Z" },
  boardRows: [],
  activeOrders: { inHouse: [], takeaway: [] },
};

function tokenWithLifetime(seconds: number) {
  const exp = Math.floor(Date.now() / 1000) + seconds;
  const payload = btoa(JSON.stringify({ exp })).replace(/=+$/, "");
  return `header.${payload}.signature`;
}

describe("board session recovery", () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.unstubAllGlobals());
  it.each([10, -60])(
    "renews before polling with %i seconds left on the token",
    async (seconds) => {
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(Response.json(next))
        .mockResolvedValueOnce(Response.json(board));
      vi.stubGlobal("fetch", fetchMock);
      const result = await fetchKitchenDisplay({
        ...session,
        accessToken: tokenWithLifetime(seconds),
      });
      expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
        "/api/auth/refresh-tokens",
        "/api/kd/board/diary",
      ]);
      expect(fetchMock.mock.calls[1][1].headers).toMatchObject({
        Authorization: "Bearer fresh",
        "x-refresh-token": next.refreshToken,
      });
      expect(result.nextSession).toEqual(next);
      expect(loadStoredAuthSession()).toEqual(next);
    },
  );

  it("uses a valid token already rotated by another tab without renewing again", async () => {
    const stored = { ...next, accessToken: tokenWithLifetime(250) };
    saveStoredAuthSession(stored);
    const fetchMock = vi.fn().mockResolvedValueOnce(Response.json(board));
    vi.stubGlobal("fetch", fetchMock);
    const result = await fetchKitchenDisplay({
      ...session,
      accessToken: tokenWithLifetime(-10),
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe("/api/kd/board/diary");
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe(
      `Bearer ${stored.accessToken}`,
    );
    expect(result.nextSession).toEqual(stored);
  });

  it("surfaces a rejected board request after proactive renewal without rotating twice", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(Response.json(next))
      .mockResolvedValueOnce(new Response(null, { status: 401 }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(
      fetchKitchenDisplay({
        ...session,
        accessToken: tokenWithLifetime(5),
      }),
    ).rejects.toThrow("401");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(loadStoredAuthSession()).toEqual(next);
  });

  it("renews an expired session then retries the board with the new credentials", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 401 }))
      .mockResolvedValueOnce(Response.json(next))
      .mockResolvedValueOnce(Response.json(board));
    vi.stubGlobal("fetch", fetchMock);
    const result = await fetchKitchenDisplay(session);
    expect(result.nextSession).toEqual(next);
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      "/api/kd/board/diary",
      "/api/auth/refresh-tokens",
      "/api/kd/board/diary",
    ]);
    expect(fetchMock.mock.calls[2][1].headers.Authorization).toBe(
      "Bearer fresh",
    );
  });
  it("retains renewed credentials even when the subsequent board request fails", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 401 }))
      .mockResolvedValueOnce(Response.json(next))
      .mockResolvedValueOnce(new Response(null, { status: 503 }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(fetchKitchenDisplay(session)).rejects.toThrow("503");
    expect(loadStoredAuthSession()).toEqual(next);
  });
});
