import { useEffect, useEffectEvent, useRef, useState } from "react";
import { fetchKitchenDisplay } from "../api/fetchKitchenDisplay";
import { AuthenticationError } from "../api/AuthenticationError";
import { serviceActive, inWindow, defaults } from "../foh/displaySettings";
import type { AuthSession } from "../types/auth";
import type { KitchenDisplayResponse } from "../types/kitchenDisplay";

const POLL_INTERVAL_MS = 5000;

type BoardUpdate =
  { data: KitchenDisplayResponse; at: string } | { error: string };

type Options = {
  frontOfHouse?: boolean;
  pass?: boolean;
  settings?: typeof defaults;
  onSessionRefresh?: (session: AuthSession) => void;
  onAuthFailure?: () => void;
};

export function useKitchenDisplayPolling(
  session: AuthSession | null,
  options: Options = {},
) {
  const { start, end } = options.settings ?? defaults;
  const hasSession = session != null;
  const pass = options.pass === true;
  const frontOfHouse = !pass && options.frontOfHouse === true;
  const pairing = session?.refreshToken.match(/^pos2\.([^.]+)\./)?.[1];
  const [data, setData] = useState<KitchenDisplayResponse | null>(null);
  const [isLoading, setIsLoading] = useState(hasSession);
  const [error, setError] = useState<string | null>(null);
  const [lastSuccessfulFetchAt, setLastSuccessfulFetchAt] = useState<
    string | null
  >(null);
  const sessionRef = useRef<AuthSession | null>(session);

  useEffect(() => {
    sessionRef.current = session;
  }, [session]);

  const notifySessionRefresh = useEffectEvent((nextSession: AuthSession) => {
    options.onSessionRefresh?.(nextSession);
  });

  const notifyAuthFailure = useEffectEvent(() => {
    options.onAuthFailure?.();
  });

  useEffect(() => {
    setData(null);
    setLastSuccessfulFetchAt(null);
    setError(null);
    setIsLoading(hasSession);
    if (!hasSession) {
      return;
    }
    let cancelled = false;
    let inFlight = false;

    // Only share FOH boards within a pairing. Never send credentials to other windows.
    const channelName =
      frontOfHouse && pairing ? "foh-board-v2-" + pairing : null;
    const channel =
      channelName && navigator.locks && typeof BroadcastChannel !== "undefined"
        ? new BroadcastChannel(channelName)
        : null;
    let receivedAt = 0;
    let failed = false;
    let active = false;

    function apply(update: BoardUpdate) {
      receivedAt = Date.now();
      failed = "error" in update;
      if ("error" in update) {
        setError(update.error);
      } else {
        active = serviceActive(update.data, Date.now());
        // Keep table positions through a diary outage, never cache names or party data separately.
        setData((previous) =>
          frontOfHouse &&
          update.data.bookingsStatus !== "ok" &&
          previous?.tableInventory
            ? { ...update.data, tableInventory: previous.tableInventory }
            : update.data,
        );
        setLastSuccessfulFetchAt(update.at);
        setError(null);
      }
      setIsLoading(false);
    }

    if (channel) {
      channel.onmessage = (event: MessageEvent<BoardUpdate>) =>
        apply(event.data);
    }

    function publish(update: BoardUpdate) {
      apply(update);
      channel?.postMessage(update);
    }

    async function load() {
      const currentSession = sessionRef.current;

      if (inFlight) {
        return;
      }
      if (
        currentSession == null ||
        (!inWindow(new Date(), start, end) &&
          !active &&
          Date.now() - receivedAt < 60000)
      ) {
        setIsLoading(false);
        return;
      }

      inFlight = true;
      try {
        const response = await fetchKitchenDisplay(
          currentSession,
          frontOfHouse,
          pass,
        );

        if (cancelled) {
          return;
        }

        if (response.nextSession != null) {
          sessionRef.current = response.nextSession;
          notifySessionRefresh(response.nextSession);
        }

        publish({ data: response.data, at: new Date().toISOString() });
      } catch (caught) {
        if (cancelled) {
          return;
        }

        const message =
          caught instanceof Error ? caught.message : "Unknown error";

        publish({ error: message });

        if (caught instanceof AuthenticationError) {
          notifyAuthFailure();
        }
      } finally {
        inFlight = false;
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    }

    // Elect per request so closing, suspending or reloading a window releases leadership.
    function resume() {
      if (!channel) {
        void load();
        return;
      }
      void navigator.locks.request(
        channel.name,
        { ifAvailable: true },
        async (lock) => {
          if (
            lock &&
            !cancelled &&
            Date.now() - receivedAt >= POLL_INTERVAL_MS - 250
          ) {
            await load();
          }
        },
      );
    }
    resume();
    function recover() {
      if (failed) {
        receivedAt = 0;
      }
      resume();
    }
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        recover();
      }
    };
    window.addEventListener("online", recover);
    window.addEventListener("pageshow", recover);
    document.addEventListener("visibilitychange", onVisibilityChange);
    const timer = window.setInterval(resume, channel ? 1000 : POLL_INTERVAL_MS);

    return () => {
      cancelled = true;
      channel?.close();
      window.clearInterval(timer);
      window.removeEventListener("online", recover);
      window.removeEventListener("pageshow", recover);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [hasSession, frontOfHouse, pass, pairing, start, end]);

  return { data, isLoading, error, lastSuccessfulFetchAt };
}
