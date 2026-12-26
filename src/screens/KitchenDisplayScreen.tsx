import { activeFoodCall, dispatchSummary } from "../lib/dispatchSummary";
import { useContext, useEffect, useMemo, useState } from "react";
import { Settings, inWindow, serviceActive } from "../foh/displaySettings";
import {
  BillCallFooter,
  type FooterBillCall,
} from "../components/BillCallFooter";
import { OrderDetailDrawer } from "../components/OrderDetailDrawer";
import { OrderLane } from "../components/OrderLane";
import { ReviewDetailDrawer } from "../components/ReviewDetailDrawer";
import { ReviewsFooter } from "../components/ReviewsFooter";
import { ServiceBoard } from "../components/ServiceBoard";
import { SystemWarningBanner } from "../components/SystemWarningBanner";
import { getServiceStats } from "../lib/boardStats";
import { formatServiceDate, formatShortTime } from "../lib/format";
import { sortActiveOrders, sortServiceBoardRows } from "../lib/sort";
import { mockBoardReviews } from "../mocks/googleReviews";
import { getServiceDateString } from "../lib/time";
import type { BoardReview } from "../types/googleReviews";
import type {
  ActiveOrderCard,
  KitchenDisplayResponse,
  RetainedActiveOrder,
  ServiceBoardRow,
} from "../types/kitchenDisplay";
import styles from "./KitchenDisplayScreen.module.css";

type DetailSelection =
  | null
  | { type: "order"; displayRef: string }
  | { type: "review"; reviewId: string };

type Props = {
  data: KitchenDisplayResponse | null;
  isLoading: boolean;
  error: string | null;
  lastSuccessfulFetchAt?: string | null;
};

function findSelectedOrder(
  data: KitchenDisplayResponse | null,
  selectedDisplayRef: string | null,
): ActiveOrderCard | null {
  if (data == null || selectedDisplayRef == null) {
    return null;
  }

  return (
    [
      ...data.activeOrders.inHouse,
      ...data.activeOrders.takeaway,
      ...data.activeOrders.unassigned,
    ].find((order) =>
      order.serviceType === "takeaway"
        ? "bill:" + order.billId === selectedDisplayRef
        : order.displayRef === selectedDisplayRef,
    ) ?? null
  );
}

function findSelectedReview(reviews: BoardReview[], reviewId: string | null) {
  if (reviewId == null) {
    return null;
  }

  return reviews.find((review) => review.id === reviewId) ?? null;
}

function getBillCalls(data: KitchenDisplayResponse | null): FooterBillCall[] {
  return [...(data?.activeOrders.inHouse ?? [])]
    .filter(activeFoodCall)
    .flatMap((order) =>
      (order.tableCalls ?? []).map((call) => ({
        ...call,
        dismissalKey: `${order.billId}:${call.id}`,
      })),
    )
    .filter(
      (call) =>
        call != null &&
        call.id != null &&
        call.calledAt != null &&
        call.dismissalKey.length > 0,
    )
    .sort(
      (left, right) =>
        new Date(left.calledAt).getTime() - new Date(right.calledAt).getTime(),
    );
}

function getRowForOrder(rows: ServiceBoardRow[], order: ActiveOrderCard) {
  return (
    rows.find((row) => row.liveOverlay?.billId === order.billId) ??
    rows.find((row) => row.displayRef === order.displayRef) ??
    null
  );
}

function inferOrderCovers(row: ServiceBoardRow | null, order: ActiveOrderCard) {
  if (row == null || row.liveOverlay == null) {
    return 0;
  }

  const overlappingBooking = row.bookings.find((booking) => {
    const bookingStart = new Date(booking.startsAt).getTime();
    const bookingEnd = new Date(booking.endsAt).getTime();
    const orderStart = new Date(order.createdAt).getTime();

    if (booking.bookingKey || order.bookingKey !== undefined) {
      return Boolean(
        booking.bookingKey && booking.bookingKey === order.bookingKey,
      );
    }
    return bookingStart <= orderStart && bookingEnd >= orderStart;
  });

  return overlappingBooking?.covers ?? 0;
}

function buildRetainedOrders(
  data: KitchenDisplayResponse | null,
): RetainedActiveOrder[] {
  if (data == null) {
    return [];
  }

  const serviceDate = getServiceDateString(data.timeline.now);

  return data.activeOrders.inHouse.map((order) => {
    const row = getRowForOrder(data.tables, order);
    const liveOverlay = row?.liveOverlay ?? {
      billId: order.billId,
      displayRef: order.displayRef,
      status: order.status,
      isRetained: false,
      startsAt: order.createdAt,
      endsAt: order.updatedAt,
      createdAt: order.createdAt,
      updatedAt: order.updatedAt,
      openedAt: order.createdAt,
      foodOrderedAt: null,
      calledAt: null,
      tableCalls: order.tableCalls,
      categorySummary: order.categorySummary,
      hasBookingMatch: false,
    };

    return {
      billId: order.billId,
      displayRef: order.displayRef,
      tableRef: row?.tableRef ?? order.displayRef,
      floor: row?.floor ?? "Service Floor",
      serviceDate,
      inferredCovers: inferOrderCovers(row, order),
      order,
      liveOverlay,
    };
  });
}

function mergeRetainedRows(
  rows: ServiceBoardRow[],
  retainedOrders: RetainedActiveOrder[],
) {
  const mergedRows = rows.map((row) => ({ ...row }));
  const rowsByDisplayRef = new Map(
    mergedRows.map((row) => [row.displayRef, row]),
  );

  for (const retainedOrder of retainedOrders) {
    const existingRow = rowsByDisplayRef.get(retainedOrder.displayRef);

    if (existingRow) {
      if (existingRow.liveOverlay == null) {
        existingRow.liveOverlay = {
          ...retainedOrder.liveOverlay,
          isRetained: true,
        };
      }

      continue;
    }

    const retainedRow: ServiceBoardRow = {
      displayRef: retainedOrder.displayRef,
      tableRef: retainedOrder.tableRef,
      floor: retainedOrder.floor,
      bookings: [],
      liveOverlay: {
        ...retainedOrder.liveOverlay,
        isRetained: true,
      },
    };
    mergedRows.push(retainedRow);
    rowsByDisplayRef.set(retainedRow.displayRef, retainedRow);
  }

  return mergedRows;
}

export function KitchenDisplayScreen({
  data,
  isLoading,
  error,
  lastSuccessfulFetchAt = null,
}: Props) {
  const [wallTime, setWallTime] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setWallTime(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const [detailSelection, setDetailSelection] = useState<DetailSelection>(null);
  const [dismissedCallIds, setDismissedCallIds] = useState<string[]>([]);
  const [retainedOrders, setRetainedOrders] = useState<RetainedActiveOrder[]>(
    () => buildRetainedOrders(data),
  );
  // Keep the preview hidden until the Google reviews integration is ready.
  const reviews =
    import.meta.env.VITE_ENABLE_REVIEW_PREVIEW === "true"
      ? mockBoardReviews
      : [];
  const work = useMemo(() => dispatchSummary(data, wallTime), [data, wallTime]);
  const selectedOrder =
    detailSelection?.type === "order"
      ? findSelectedOrder(
          data && work.enabled ? { ...data, activeOrders: work } : data,
          detailSelection.displayRef,
        )
      : null;
  const selectedReview =
    detailSelection?.type === "review"
      ? findSelectedReview(reviews, detailSelection.reviewId)
      : null;
  // Advance the snapshot clock even if the network stops delivering updates.
  const elapsedSinceFetch = lastSuccessfulFetchAt
    ? Math.max(0, wallTime - Date.parse(lastSuccessfulFetchAt))
    : 0;
  const currentTime = data
    ? new Date(Date.parse(data.timeline.now) + elapsedSinceFetch).toISOString()
    : new Date(wallTime).toISOString();
  const serviceDate = getServiceDateString(currentTime);
  const currentRetainedOrders = useMemo(
    () => buildRetainedOrders(data),
    [data],
  );
  const boardRows = useMemo(
    () =>
      sortServiceBoardRows(
        mergeRetainedRows(data?.tables ?? [], retainedOrders),
      ),
    [data, retainedOrders],
  );
  const settings = useContext(Settings);
  const isOutsideServiceWindow =
    !inWindow(new Date(currentTime), settings.start, settings.end) &&
    !serviceActive(data, Date.parse(currentTime));
  const isStale =
    !isOutsideServiceWindow &&
    lastSuccessfulFetchAt != null &&
    elapsedSinceFetch >= 30000;
  const stats = getServiceStats(data, retainedOrders, currentTime);
  const billCalls = useMemo(() => getBillCalls(data), [data]);
  const liveDismissalKeys = useMemo(
    () => new Set(billCalls.map((call) => call.dismissalKey)),
    [billCalls],
  );

  useEffect(() => {
    setRetainedOrders((currentOrders) => {
      const currentServiceOrders = currentOrders.filter(
        (order) => order.serviceDate === serviceDate,
      );
      const nextOrdersByBillId = new Map(
        currentServiceOrders.map((order) => [order.billId, order]),
      );

      for (const retainedOrder of currentRetainedOrders) {
        nextOrdersByBillId.set(retainedOrder.billId, retainedOrder);
      }

      return [...nextOrdersByBillId.values()];
    });
  }, [currentRetainedOrders, serviceDate]);

  useEffect(() => {
    setDismissedCallIds((currentIds) => {
      const nextIds = currentIds.filter((dismissalKey) =>
        liveDismissalKeys.has(dismissalKey),
      );

      return nextIds.length === currentIds.length ? currentIds : nextIds;
    });
  }, [liveDismissalKeys]);

  function dismissBillCall(dismissalKey: string) {
    setDismissedCallIds((currentIds) =>
      currentIds.includes(dismissalKey)
        ? currentIds
        : [...currentIds, dismissalKey],
    );
  }

  const dateHeader = (
    <header className={styles.dateHeader}>
      <time dateTime={serviceDate}>{formatServiceDate(currentTime)}</time>
      <span className={styles.dateMeta}>London time</span>
    </header>
  );

  if (data == null) {
    return (
      <main className={styles.screen}>
        {dateHeader}
        <SystemWarningBanner warnings={[]} error={error} />
        <section className={styles.loadingState} role="status">
          <strong>
            {isLoading ? "Loading service board…" : "Waiting for service data"}
          </strong>
          <p>The board will appear when a service update is received.</p>
        </section>
      </main>
    );
  }

  return (
    <main className={styles.screen}>
      {dateHeader}
      <div
        className={
          isOutsideServiceWindow ? styles.screenContentMuted : undefined
        }
      >
        <section className={styles.statsBar} aria-label="Service stats">
          <div className={styles.statCard}>
            <span className={styles.statLabel}>Bookings Remaining</span>
            <strong className={styles.statValue}>
              {stats.totalBookingsRemaining}
            </strong>
            <span className={styles.statMeta}>
              Before{" "}
              {String((data?.timeline.endHour ?? 22) % 24).padStart(2, "0")}:00
            </span>
          </div>
          <div className={styles.statCard}>
            <span className={styles.statLabel}>Covers Remaining</span>
            <strong className={styles.statValue}>
              {stats.totalCoversRemaining}
            </strong>
            <span className={styles.statMeta}>
              Before{" "}
              {String((data?.timeline.endHour ?? 22) % 24).padStart(2, "0")}:00
            </span>
          </div>
          <div className={styles.statCard}>
            <span className={styles.statLabel}>Active Tables</span>
            <strong className={styles.statValue}>{stats.activeTables}</strong>
          </div>
          <div className={styles.statCard}>
            <span className={styles.statLabel}>Kitchen Cheques</span>
            <strong className={styles.statValue}>{stats.kitchenCheques}</strong>
            {work.enabled ? (
              <span className={styles.statMeta}>{work.dishes} dishes left</span>
            ) : null}
          </div>
          <div className={styles.statCard}>
            <span className={styles.statLabel}>Ordering Soon</span>
            <strong className={styles.statValue}>
              {stats.orderingSoonTables}
            </strong>
            <span className={styles.statMeta}>
              {stats.orderingSoonCovers} covers
            </span>
          </div>
          <div className={styles.statCard}>
            <span className={styles.statLabel}>Due In Next 30 Min</span>
            <strong className={styles.statValue}>
              {stats.dueNext30.tables}
            </strong>
            <span className={styles.statMeta}>
              {stats.dueNext30.covers} covers
            </span>
          </div>
          <div className={styles.statCard}>
            <span className={styles.statLabel}>Due In 30–60 Min</span>
            <strong className={styles.statValue}>{stats.dueIn60.tables}</strong>
            <span className={styles.statMeta}>
              {stats.dueIn60.covers} covers
            </span>
          </div>
          <div className={styles.statCard}>
            <span className={styles.statLabel}>
              {work.enabled ? "Preparing" : "Takeaway Live"}
            </span>
            <strong className={styles.statValue}>{stats.takeawayLive}</strong>
            {work.enabled ? (
              <span className={styles.statMeta}>
                {work.ready.length} ready · {work.kitchenOverdue} late
              </span>
            ) : null}
          </div>
          <div className={`${styles.statCard} ${styles.clockCard}`}>
            <span className={styles.statLabel}>Time</span>
            <strong className={styles.statValue}>
              {formatShortTime(currentTime)}
            </strong>
            <span
              className={isStale ? styles.freshnessStale : styles.statMeta}
              role={isStale ? "status" : undefined}
            >
              {isOutsideServiceWindow
                ? "Standby"
                : lastSuccessfulFetchAt
                  ? `${isStale ? "Updates delayed · " : "Updated "}${formatShortTime(lastSuccessfulFetchAt)}`
                  : "Connecting…"}
            </span>
          </div>
        </section>

        <SystemWarningBanner warnings={data?.warnings ?? []} error={error} />

        <section className={styles.columns}>
          <section aria-label="Service board panel" className={styles.panel}>
            <ServiceBoard
              bookingsAvailable={data?.bookingsStatus === "ok"}
              rows={boardRows}
              timeline={
                data
                  ? { ...data.timeline, now: currentTime }
                  : {
                      startHour: 12,
                      endHour: 22,
                      now: new Date().toISOString(),
                    }
              }
              onSelect={(displayRef) =>
                setDetailSelection({ type: "order", displayRef })
              }
            />
          </section>

          <section
            aria-label="Active orders panel"
            className={`${styles.panel} ${styles.rightStack}`}
          >
            {selectedReview ? (
              <ReviewDetailDrawer
                review={selectedReview}
                onClose={() => setDetailSelection(null)}
              />
            ) : selectedOrder ? (
              <OrderDetailDrawer
                order={selectedOrder}
                currentTime={currentTime}
                onClose={() => setDetailSelection(null)}
              />
            ) : (
              <>
                <OrderLane
                  title="Eat-In"
                  orders={sortActiveOrders(work.inHouse)}
                  currentTime={currentTime}
                  onSelect={(displayRef) =>
                    setDetailSelection({ type: "order", displayRef })
                  }
                />
                <OrderLane
                  title="Takeaway"
                  orders={sortActiveOrders(work.takeaway)}
                  currentTime={currentTime}
                  onSelect={(displayRef) =>
                    setDetailSelection({ type: "order", displayRef })
                  }
                />
                {work.unassigned.length > 0 ? (
                  <OrderLane
                    title="Needs Review"
                    orders={sortActiveOrders(work.unassigned)}
                    currentTime={currentTime}
                    onSelect={(displayRef) =>
                      setDetailSelection({ type: "order", displayRef })
                    }
                  />
                ) : null}
              </>
            )}
          </section>
        </section>

        <section
          data-testid="footer-rail"
          style={{
            marginTop: "14px",
            display: "flex",
            gap: "12px",
            alignItems: "stretch",
            minWidth: 0,
            overflow: "hidden",
          }}
        >
          <BillCallFooter
            calls={billCalls}
            dismissedCallIds={dismissedCallIds}
            onDismiss={dismissBillCall}
            style={{
              flex: reviews.length > 0 ? "1 1 108px" : "1 1 100%",
              width: reviews.length > 0 ? undefined : "100%",
              minWidth: "108px",
            }}
          />
          {reviews.length > 0 && (
            <ReviewsFooter
              reviews={reviews}
              onSelect={(reviewId) =>
                setDetailSelection({ type: "review", reviewId })
              }
              style={{
                flex: "0 1 460px",
                maxWidth: "460px",
                minWidth: 0,
              }}
            />
          )}
        </section>
      </div>
      {isOutsideServiceWindow ? (
        <div
          className={styles.serviceWindowOverlay}
          data-testid="service-window-overlay"
        >
          <div className={styles.serviceWindowOverlayCard}>
            <p className={styles.serviceWindowOverlayText}>
              Standby · Monitoring for service
            </p>
          </div>
        </div>
      ) : null}
    </main>
  );
}
