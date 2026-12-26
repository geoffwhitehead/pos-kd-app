import { getServiceHour, tradingDay, getServiceDateString } from "../lib/time";
import { buildApiUrl, getApiBaseUrl } from "../config/api";
import { refreshSession } from "./refreshSession";
import { getLatestAuthSession } from "../lib/authStorage";
import {
  getFirstBillCallTime,
  getFirstKitchenItemTime,
} from "../lib/kitchenOrders";
import type { AuthSession } from "../types/auth";
import type {
  ActiveOrderCard,
  BookingSegment,
  DisplayWarning,
  DispatchGroup,
  DispatchProgress,
  KitchenDisplayResponse,
  KitchenItem,
  LiveTableStatus,
  LiveTableOverlay,
  PrintCategorySummary,
  ServiceBoardRow,
  TableCall,
} from "../types/kitchenDisplay";

const BOARD_ENDPOINT = "/api/kd/board/diary";
const REFRESH_LEAD_MS = 15_000;

// Use the JWT expiry only to schedule renewal. The server still validates the token.
function needsRenewal(accessToken: string): boolean {
  const payload = accessToken.split(".")[1];
  if (!payload) {
    return false;
  }
  try {
    const decoded = atob(payload.replace(/-/g, "+").replace(/_/g, "/"));
    const { exp } = JSON.parse(decoded);
    return Number.isFinite(exp) && exp * 1000 <= Date.now() + REFRESH_LEAD_MS;
  } catch {
    // Unrecognised tokens can still use the 401 recovery path.
    return false;
  }
}

export type AuthenticatedBoardResponse = {
  data: KitchenDisplayResponse;
  nextSession: AuthSession | null;
};

type ApiBoardRow = {
  access?: boolean;
  occasion?: "birthday" | "celebration" | "request";
  reservationName?: string | null;
  createdAt?: string;
  seatedAt?: string;
  tableRef: string;
  tableRefs?: string[];
  bookingTime: string;
  departureTime: string;
  covers: number | null;
  state: string;
  seated?: boolean;
  bookingKey?: string;
  hasOpenBill: boolean;
};

type ApiKitchenItem = {
  course?: DispatchGroup | null;
  id: string;
  name: string;
  quantity: number;
  groupLabel: string;
  printCategory?: {
    id: string;
    shortName: string;
    name: string;
    displayOrder?: number;
  } | null;
  addedAt?: string;
  printerGroup?: {
    id: string;
    name: string;
  } | null;
  modifiers: string[];
  printMessage?: string;
  offerInstanceId?: string;
  offerName?: string;
  offerShortName?: string;
};

type ApiOrder = {
  dispatch?: DispatchProgress;
  billId: string;
  billRef: string;
  displayRef: string;
  serviceType: "dine_in" | "takeaway";
  billCreatedAt?: string;
  collectionAt?: string;
  delayed?: boolean;
  bookingKey?: string | null;
  takeawayName?: string;
  billPeriodClosedServiceChargeTotal?: number;
  updatedAt: string;
  hasOpenBill: boolean;
  billCallLogs?: Array<{
    id: string;
    createdAt: string;
    printMessage: string | null;
  }>;
  items: ApiKitchenItem[];
};

type ApiKitchenDisplayResponse = {
  cancelledKeys?: string[];
  tables?: KitchenDisplayResponse["tableInventory"];
  plannedSlots?: KitchenDisplayResponse["plannedSlots"];
  source: "diary";
  warnings: string[];
  freshness: {
    bookingsLastSuccessAt: string | null;
    redisBacked: boolean;
  };
  boardRows: ApiBoardRow[];
  activeOrders: {
    inHouse: ApiOrder[];
    takeaway: ApiOrder[];
  };
};

function summarizeCategories(items: ApiKitchenItem[]): PrintCategorySummary[] {
  const counts = new Map<string, PrintCategorySummary>();

  for (const item of items) {
    const label = item.groupLabel || "Uncategorised";
    const key = label
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_");
    const existing = counts.get(key);

    if (existing) {
      existing.count += item.quantity;
      continue;
    }

    counts.set(key, {
      key,
      label,
      count: item.quantity,
    });
  }

  return [...counts.values()];
}

function toKitchenItems(items: ApiKitchenItem[]): KitchenItem[] {
  return items.map((item) => ({
    billItemId: item.id,
    name: item.name,
    quantity: item.quantity,
    printCategory: item.printCategory?.name ?? item.groupLabel,
    printCategoryId: item.printCategory?.id,
    printCategoryLabel: item.printCategory?.shortName || item.groupLabel,
    printCategoryOrder: item.printCategory?.displayOrder,
    course: item.course ?? null,
    addedAt: item.addedAt,
    modifiers: item.modifiers,
    printMessage: item.printMessage,
    offerInstanceId: item.offerInstanceId,
    offerName: item.offerName,
    offerShortName: item.offerShortName,
  }));
}

function filterKitchenItems(items: ApiKitchenItem[]) {
  return items.filter((item) => item.printerGroup?.name === "Kitchen");
}

function toTableCalls(order: ApiOrder): TableCall[] {
  return [...(order.billCallLogs ?? [])]
    .sort((left, right) => {
      return (
        new Date(left.createdAt).getTime() - new Date(right.createdAt).getTime()
      );
    })
    .map((call) => ({
      id: call.id,
      displayRef: order.displayRef,
      calledAt: call.createdAt,
    }));
}

function toWarning(code: string): DisplayWarning {
  const messageByCode: Record<string, string> = {
    BOOKINGS_STALE: "Bookings data is stale.",
  };

  return {
    code: (code as DisplayWarning["code"]) ?? "BOOKINGS_STALE",
    message: messageByCode[code] ?? code,
  };
}

function getTableRefs(row: ApiBoardRow): string[] {
  return [...new Set([row.tableRef, ...(row.tableRefs ?? [])])].sort(
    (left, right) => left.localeCompare(right, "en", { numeric: true }),
  );
}

function toBookingSegment(
  row: ApiBoardRow,
  frontOfHouse = false,
): BookingSegment {
  if (!Number.isFinite(Date.parse(row.departureTime))) {
    throw new Error("Booking departure time is missing or invalid");
  }
  return {
    id:
      row.bookingKey ??
      `${JSON.stringify(getTableRefs(row))}-${row.bookingTime}`,
    bookingKey: row.bookingKey,
    ...(frontOfHouse
      ? {
          reservationName: row.reservationName,
          seatedAt: row.seatedAt,
          access: row.access,
          occasion: row.occasion,
          createdAt: row.createdAt,
        }
      : {}),
    tableRefs: getTableRefs(row),
    label: getTableRefs(row).join(" + "),
    covers: row.covers,
    seated: row.seated === true,
    startsAt: row.bookingTime,
    endsAt: row.departureTime,
  };
}

function toLiveOverlay(order: ApiOrder, nowIso: string): LiveTableOverlay {
  const kitchenItems = filterKitchenItems(order.items);
  const foodOrderedAt = getFirstKitchenItemTime(toKitchenItems(kitchenItems));
  const calledAt = getFirstBillCallTime(order.billCallLogs);
  const openedAt = order.billCreatedAt ?? order.updatedAt;
  const endsAt =
    order.hasOpenBill &&
    new Date(nowIso).getTime() > new Date(order.updatedAt).getTime()
      ? nowIso
      : order.updatedAt;
  const status: LiveTableStatus =
    calledAt != null
      ? "called"
      : foodOrderedAt != null
        ? "food_ordered"
        : "active";

  return {
    billId: order.billId,
    displayRef: order.displayRef,
    status,
    startsAt: openedAt,
    endsAt,
    createdAt: openedAt,
    updatedAt: order.updatedAt,
    openedAt,
    foodOrderedAt,
    calledAt,
    tableCalls: toTableCalls(order),
    categorySummary: summarizeCategories(kitchenItems),
    hasBookingMatch: Boolean(order.bookingKey),
    bookingKey: order.bookingKey,
  };
}

function drinkTimes(items: ApiKitchenItem[]) {
  const drinks = items.filter((item) => item.printerGroup?.name === "Bar");
  const dates = drinks
    .map((item) => item.addedAt)
    .filter((at): at is string => !!at && Number.isFinite(Date.parse(at)))
    .sort((a, b) => Date.parse(a) - Date.parse(b));
  return {
    firstDrinkAt: dates[0],
    lastDrinkAt: dates.at(-1),
  };
}

function toActiveOrderCard(
  order: ApiOrder,
  frontOfHouse: boolean,
  pass: boolean,
): ActiveOrderCard {
  const kitchenItems = filterKitchenItems(order.items);
  const foodOrderedAt = getFirstKitchenItemTime(toKitchenItems(kitchenItems));
  const calledAt = getFirstBillCallTime(order.billCallLogs);
  const status: LiveTableStatus =
    calledAt != null
      ? "called"
      : foodOrderedAt != null || (frontOfHouse && kitchenItems.length > 0)
        ? "food_ordered"
        : "active";

  return {
    displayRef: order.displayRef,
    serviceType: order.serviceType,
    billId: order.billId,
    billRef: order.billRef,
    ...(order.dispatch ? { dispatch: order.dispatch } : {}),
    delayed: order.delayed,
    bookingName: null,
    bookingKey: order.bookingKey,
    partyName:
      (frontOfHouse || pass) && order.serviceType === "takeaway"
        ? (order.takeawayName ?? null)
        : null,
    ...(frontOfHouse
      ? {
          foodOrderedAt,
          ...drinkTimes(order.items),
          hasStarters: kitchenItems.some((item) =>
            /\b(starters?|appeti[sz]ers?)\b/i.test(
              [
                item.printCategory?.name,
                item.printCategory?.shortName,
                item.groupLabel,
              ].join(" "),
            ),
          ),
          barOnly:
            order.items.length > 0 &&
            order.items.every((item) => item.printerGroup?.name === "Bar"),
        }
      : {}),
    ...(frontOfHouse || pass
      ? {
          collectionAt:
            order.collectionAt &&
            Number.isFinite(Date.parse(order.collectionAt))
              ? order.collectionAt
              : undefined,
        }
      : {}),
    createdAt: order.billCreatedAt ?? order.updatedAt,
    updatedAt: order.updatedAt,
    billPeriodClosedServiceChargeTotal:
      order.billPeriodClosedServiceChargeTotal ?? 0,
    status,
    categorySummary: summarizeCategories(order.items),
    items: toKitchenItems(order.items),
    tableCalls: toTableCalls(order),
  };
}

export function normalizeKitchenDisplayResponse(
  payload: ApiKitchenDisplayResponse,
  frontOfHouse: boolean,
  timestamp = Date.now(),
  pass = false,
): KitchenDisplayResponse {
  if (payload.source !== "diary") {
    throw new Error("Expected bookings-api kitchen board");
  }
  // Older tills send kitchen messages and genuine table calls in the same array.
  for (const order of [
    ...payload.activeOrders.inHouse,
    ...payload.activeOrders.takeaway,
  ]) {
    if (
      !pass &&
      order.dispatch &&
      (order.dispatch.stamps.mains ||
        !order.items.some(
          (item) =>
            item.course === "mains" &&
            order.dispatch!.remainingById[item.id] > 0,
        ))
    ) {
      order.billCallLogs = [];
    }
    order.billCallLogs = order.billCallLogs?.filter(
      (log) => !log.printMessage?.trim(),
    );
  }
  const now = new Date(timestamp).toISOString();
  const serviceDay = tradingDay(now);
  const departures = payload.boardRows
    .filter((row) => tradingDay(row.bookingTime) === serviceDay)
    .map(
      (row) =>
        getServiceHour(row.departureTime) +
        (getServiceDateString(row.departureTime) === getServiceDateString(now)
          ? 0
          : Date.parse(row.departureTime) > Date.parse(now)
            ? 24
            : -24),
    );
  const bookingsUnavailable = payload.freshness.bookingsLastSuccessAt == null;

  const bookingRowsByTable = payload.boardRows.reduce<
    Map<string, ApiBoardRow[]>
  >((accumulator, row) => {
    for (const tableRef of getTableRefs(row)) {
      const existingRows = accumulator.get(tableRef) ?? [];
      const id = toBookingSegment(row).id;
      if (
        !existingRows.some((existing) => toBookingSegment(existing).id === id)
      ) {
        existingRows.push(row);
      }
      accumulator.set(tableRef, existingRows);
    }
    return accumulator;
  }, new Map());

  // Walk-ins and drinks-only tables still belong on the live board.
  for (const order of payload.activeOrders.inHouse) {
    if (!bookingRowsByTable.has(order.displayRef)) {
      bookingRowsByTable.set(order.displayRef, []);
    }
  }

  function displayOrders(orders: ApiOrder[]) {
    return orders
      .map((order) =>
        frontOfHouse
          ? order
          : { ...order, items: filterKitchenItems(order.items) },
      )
      .filter(
        (order) =>
          order.items.length > 0 ||
          (!pass && order.dispatch && order.serviceType === "dine_in"),
      )
      .map((order) => toActiveOrderCard(order, frontOfHouse, pass));
  }

  const tables: ServiceBoardRow[] = [...bookingRowsByTable.entries()].map(
    ([tableRef, rows]) => {
      const sortedRows = [...rows].sort((left, right) =>
        left.bookingTime.localeCompare(right.bookingTime),
      );
      const matchingOrder = payload.activeOrders.inHouse.find(
        (order) => order.displayRef === tableRef,
      );

      return {
        displayRef: tableRef,
        tableRef,
        floor: "Service Floor",
        bookings: sortedRows.map((row) => toBookingSegment(row, frontOfHouse)),
        liveOverlay:
          matchingOrder == null ? null : toLiveOverlay(matchingOrder, now),
      };
    },
  );

  return {
    generatedAt: now,
    ...(frontOfHouse
      ? {
          tableInventory: payload.tables,
          plannedSlots: payload.plannedSlots,
          cancelledKeys: payload.cancelledKeys,
        }
      : {}),
    warnings: [
      ...(bookingsUnavailable
        ? [
            {
              code: "BOOKINGS_UNAVAILABLE" as const,
              message: "Bookings data is unavailable.",
            },
          ]
        : payload.warnings.map(toWarning)),
    ],
    bookingsStatus: bookingsUnavailable
      ? "unavailable"
      : payload.warnings.includes("BOOKINGS_STALE")
        ? "stale"
        : "ok",
    liveOrdersStatus: [
      ...payload.activeOrders.inHouse,
      ...payload.activeOrders.takeaway,
    ].some((order) => order.delayed)
      ? "stale"
      : "ok",
    timeline: {
      startHour: getServiceHour(now),
      endHour: Math.max(
        getServiceHour(now) < 4 ? 4 : 22,
        getServiceHour(now) + 2,
        ...departures.map((hour) => hour + 1),
      ),
      now,
    },
    tables,
    activeOrders: {
      inHouse: displayOrders(payload.activeOrders.inHouse),
      takeaway: displayOrders(payload.activeOrders.takeaway),
      unassigned: [],
    },
  };
}

export async function fetchKitchenDisplay(
  session: AuthSession,
  frontOfHouse = false,
  pass = false,
): Promise<AuthenticatedBoardResponse> {
  const requestBoard = (tokens: AuthSession) =>
    fetch(
      buildApiUrl(
        getApiBaseUrl(),
        frontOfHouse ? "/api/kd/board/foh" : BOARD_ENDPOINT,
      ),
      {
        headers: {
          Authorization: `Bearer ${tokens.accessToken}`,
          "x-refresh-token": tokens.refreshToken,
          "X-Kitchen-Request": "1",
        },
        signal: AbortSignal.timeout(25_000),
      },
    );
  const currentSession = getLatestAuthSession(session);
  const renewBeforePolling = needsRenewal(currentSession.accessToken);
  let boardSession = renewBeforePolling
    ? await refreshSession(currentSession)
    : currentSession;
  let response = await requestBoard(boardSession);
  if (response.status === 401 && !renewBeforePolling) {
    boardSession = await refreshSession(boardSession);
    response = await requestBoard(boardSession);
  }

  if (!response.ok) {
    // A board rejection alone does not establish that the refresh token is invalid.
    // Keep polling; a rejected renewal will explicitly end the session.
    throw new Error(`Kitchen display request failed: ${response.status}`);
  }

  const nextAccessToken = response.headers
    .get("authorization")
    ?.replace("Bearer ", "");
  const nextRefreshToken = response.headers.get("x-refresh-token");

  return {
    data: normalizeKitchenDisplayResponse(
      (await response.json()) as ApiKitchenDisplayResponse,
      frontOfHouse,
      Date.now(),
      pass,
    ),
    nextSession:
      nextAccessToken != null && nextRefreshToken != null
        ? {
            accessToken: nextAccessToken,
            refreshToken: nextRefreshToken,
          }
        : boardSession !== session
          ? boardSession
          : null,
  };
}
