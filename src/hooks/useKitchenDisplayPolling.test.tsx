import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useKitchenDisplayPolling } from "./useKitchenDisplayPolling";

vi.mock("../config/api", () => ({
  getApiBaseUrl: () => "https://positive-server.herokuapp.com",
  buildApiUrl: (baseUrl: string, path: string) =>
    `${baseUrl.replace(/\/+$/, "")}/${path.replace(/^\/+/, "")}`,
}));

const sampleApiBoard = {
  source: "diary",
  warnings: [],
  freshness: { bookingsLastSuccessAt: "2026-07-18T09:30:00Z" },
  boardRows: [],
  activeOrders: { inHouse: [], takeaway: [] },
};

describe("useKitchenDisplayPolling", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("retains only the configured layout when the FOH diary drops out", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-07-18T14:00:00Z"));
    const tables = [
      { tableRef: "5", floor: "Ground", seats: 2, enabled: true },
    ];
    const load = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({
          ...sampleApiBoard,
          tables,
          boardRows: [
            {
              tableRef: "5",
              reservationName: "Taylor",
              bookingTime: "2026-07-18T14:30:00Z",
              departureTime: "2026-07-18T15:30:00Z",
            },
          ],
        }),
      )
      .mockResolvedValueOnce(
        Response.json({
          ...sampleApiBoard,
          freshness: { bookingsLastSuccessAt: null },
        }),
      );
    vi.stubGlobal("fetch", load);
    const { result } = renderHook(() =>
      useKitchenDisplayPolling(
        { accessToken: "abc", refreshToken: "def" },
        { frontOfHouse: true },
      ),
    );
    await act(async () => vi.advanceTimersByTimeAsync(0));
    expect(result.current.data?.tables[0].bookings[0].reservationName).toBe(
      "Taylor",
    );
    await act(async () => vi.advanceTimersByTimeAsync(5000));
    expect(result.current.data?.tableInventory).toEqual(tables);
    expect(result.current.data?.bookingsStatus).toBe("unavailable");
    expect(JSON.stringify(result.current.data)).not.toContain("Taylor");
  });

  it("passes bearer and refresh headers to the board request", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-07-18T10:30:00+01:00"));

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      headers: new Headers(),
      json: async () => sampleApiBoard,
    });

    vi.stubGlobal("fetch", fetchMock);

    renderHook(() =>
      useKitchenDisplayPolling({
        accessToken: "access_123",
        refreshToken: "refresh_456",
      }),
    );

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(fetchMock).toHaveBeenCalledWith(
      "https://positive-server.herokuapp.com/api/kd/board/diary",
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: "Bearer access_123",
          "x-refresh-token": "refresh_456",
        }),
      }),
    );
  });

  it("notifies auth failure on terminal unauthorized requests", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-07-18T10:30:00+01:00"));

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        status: 401,
        headers: new Headers(),
      }),
    );

    const onAuthFailure = vi.fn();

    renderHook(() =>
      useKitchenDisplayPolling(
        {
          accessToken: "access_123",
          refreshToken: "refresh_456",
        },
        {
          onAuthFailure,
          onSessionRefresh: () => {},
        },
      ),
    );

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(onAuthFailure).toHaveBeenCalled();
  });

  it("does not immediately refetch when session tokens are refreshed", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-07-18T10:30:00+01:00"));

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      headers: new Headers({
        authorization: "Bearer access_456",
        "x-refresh-token": "refresh_789",
      }),
      json: async () => sampleApiBoard,
    });

    vi.stubGlobal("fetch", fetchMock);

    const onSessionRefresh = vi.fn();

    const { rerender } = renderHook(
      ({ session }) =>
        useKitchenDisplayPolling(session, {
          onAuthFailure: () => {},
          onSessionRefresh,
        }),
      {
        initialProps: {
          session: {
            accessToken: "access_123",
            refreshToken: "refresh_456",
          },
        },
      },
    );

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    const initialCallCount = fetchMock.mock.calls.length;

    expect(initialCallCount).toBeGreaterThan(0);
    expect(onSessionRefresh).toHaveBeenCalledWith({
      accessToken: "access_456",
      refreshToken: "refresh_789",
    });

    rerender({
      session: {
        accessToken: "access_456",
        refreshToken: "refresh_789",
      },
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(4900);
    });

    expect(fetchMock).toHaveBeenCalledTimes(initialCallCount);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(fetchMock).toHaveBeenCalledTimes(initialCallCount + 1);
  });

  it("checks for late service on startup then slows polling when empty", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-07-18T23:30:00+01:00"));

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      headers: new Headers(),
      json: async () => sampleApiBoard,
    });

    vi.stubGlobal("fetch", fetchMock);

    const { result } = renderHook(() =>
      useKitchenDisplayPolling({
        accessToken: "access_123",
        refreshToken: "refresh_456",
      }),
    );

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await vi.advanceTimersByTimeAsync(15_000);
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.current.isLoading).toBe(false);
  });

  it("polls normally during service hours", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-07-18T10:30:00+01:00"));

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      headers: new Headers(),
      json: async () => sampleApiBoard,
    });

    vi.stubGlobal("fetch", fetchMock);

    renderHook(() =>
      useKitchenDisplayPolling({
        accessToken: "access_123",
        refreshToken: "refresh_456",
      }),
    );

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

it("shares one FOH request, excludes tokens and takes over if the first display closes", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-07-18T10:30:00+01:00"));
  const messages: unknown[] = [];
  const listeners = new Set<Channel>();
  class Channel {
    onmessage?: (event: { data: unknown }) => void;
    constructor(public name: string) {
      listeners.add(this);
    }
    postMessage(data: unknown) {
      messages.push(data);
      for (const listener of listeners) {
        if (listener !== this && listener.name === this.name) {
          listener.onmessage?.({ data });
        }
      }
    }
    close() {
      listeners.delete(this);
    }
  }
  let busy = false;
  const locks = {
    async request(
      _name: string,
      _options: unknown,
      run: (lock: object | null) => Promise<void>,
    ) {
      if (busy) {
        return run(null);
      }
      busy = true;
      await run({});
      busy = false;
    },
  };
  const fetchMock = vi.fn(async () => Response.json(sampleApiBoard));
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("BroadcastChannel", Channel);
  vi.stubGlobal("navigator", { locks });
  const display = () =>
    useKitchenDisplayPolling(
      { accessToken: "secret", refreshToken: "pos2.venue.secret" },
      { frontOfHouse: true },
    );
  try {
    const first = renderHook(display);
    const second = renderHook(display);
    const third = renderHook(display);
    await act(async () => vi.advanceTimersByTimeAsync(0));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(second.result.current.data).toEqual(first.result.current.data);
    expect(second.result.current.data).not.toBeNull();
    expect(JSON.stringify(messages)).not.toContain("secret");
    first.unmount();
    await act(async () => vi.advanceTimersByTimeAsync(5000));
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(third.result.current.data).toEqual(second.result.current.data);
    fetchMock.mockRejectedValueOnce(new Error("Network offline"));
    await act(async () => vi.advanceTimersByTimeAsync(5000));
    expect(third.result.current.error).toBe("Network offline");
    expect(second.result.current.data).not.toBeNull();
    await act(async () => {
      window.dispatchEvent(new Event("online"));
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(third.result.current.error).toBeNull();
    expect(second.result.current.error).toBeNull();
    second.unmount();
    await act(async () => {
      vi.setSystemTime(Date.now() + 60000);
      window.dispatchEvent(new Event("pageshow"));
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(fetchMock).toHaveBeenCalledTimes(5);
    third.unmount();
    expect(listeners.size).toBe(0);
  } finally {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  }
});
