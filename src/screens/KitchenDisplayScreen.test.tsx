import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { sampleKitchenDisplayResponse } from "../test/fixtures/kitchenDisplay";
import { KitchenDisplayScreen } from "./KitchenDisplayScreen";

describe("KitchenDisplayScreen", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });
  it("shows the London date and advances it across midnight", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-07-18T22:59:59Z"));
    render(
      <KitchenDisplayScreen
        data={{
          ...sampleKitchenDisplayResponse,
          timeline: {
            ...sampleKitchenDisplayResponse.timeline,
            now: new Date().toISOString(),
          },
        }}
        isLoading={false}
        error={null}
        lastSuccessfulFetchAt={new Date().toISOString()}
      />,
    );
    expect(screen.getByText("Saturday, 18 July 2026")).toHaveAttribute(
      "datetime",
      "2026-07-18",
    );
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(screen.getByText("Sunday, 19 July 2026")).toHaveAttribute(
      "datetime",
      "2026-07-19",
    );
  });

  it("shows loading feedback instead of empty service statistics before data arrives", () => {
    render(<KitchenDisplayScreen data={null} isLoading={true} error={null} />);
    expect(screen.getByRole("status")).toHaveTextContent(
      "Loading service board",
    );
    expect(screen.queryByLabelText("Service stats")).not.toBeInTheDocument();
  });

  it("warns when successful updates stop and clears the warning on recovery", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(sampleKitchenDisplayResponse.timeline.now));
    const props = {
      data: sampleKitchenDisplayResponse,
      isLoading: false,
      error: null,
    };
    const { rerender } = render(
      <KitchenDisplayScreen
        {...props}
        lastSuccessfulFetchAt={new Date().toISOString()}
      />,
    );
    expect(screen.getByText("Updated 19:42")).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(30000);
    });
    expect(screen.getByRole("status")).toHaveTextContent("Updates delayed");
    rerender(
      <KitchenDisplayScreen
        {...props}
        lastSuccessfulFetchAt={new Date().toISOString()}
      />,
    );
    expect(screen.queryByText(/updates delayed/i)).not.toBeInTheDocument();
  });
  it("renders the stats strip and split board layout", () => {
    render(
      <KitchenDisplayScreen
        data={sampleKitchenDisplayResponse}
        isLoading={false}
        error={null}
      />,
    );

    expect(
      screen.queryByRole("heading", { name: /kitchen operations display/i }),
    ).not.toBeInTheDocument();
    const statsBar = screen.getByLabelText(/service stats/i);

    expect(
      within(statsBar).getByText(/bookings remaining/i),
    ).toBeInTheDocument();
    expect(within(statsBar).getByText(/covers remaining/i)).toBeInTheDocument();
    expect(within(statsBar).getByText(/active tables/i)).toBeInTheDocument();
    expect(within(statsBar).getByText(/kitchen cheques/i)).toBeInTheDocument();
    expect(within(statsBar).getByText(/ordering soon/i)).toBeInTheDocument();
    expect(within(statsBar).getByText(/due in next 30/i)).toBeInTheDocument();
    expect(within(statsBar).getByText(/due in 30–60 min/i)).toBeInTheDocument();
    expect(within(statsBar).getByText(/takeaway live/i)).toBeInTheDocument();
    expect(within(statsBar).queryByText(/card tips/i)).not.toBeInTheDocument();
    expect(within(statsBar).getByText(/time/i)).toBeInTheDocument();
    expect(
      within(statsBar).queryByText(/total bookings|total covers/i),
    ).not.toBeInTheDocument();
    expect(within(statsBar).getByText("19:42")).toBeInTheDocument();
    expect(within(statsBar).getAllByText("0 covers")).toHaveLength(3);
    expect(
      within(
        within(statsBar).getByText("Bookings Remaining").parentElement!,
      ).getByText("1"),
    ).toBeInTheDocument();
    expect(
      within(
        within(statsBar).getByText("Covers Remaining").parentElement!,
      ).getByText("4"),
    ).toBeInTheDocument();
    expect(within(statsBar).getAllByText("0")).toHaveLength(2);
    expect(
      screen.queryByRole("heading", { name: /service board/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: /active orders/i }),
    ).not.toBeInTheDocument();
    expect(screen.getByLabelText(/timeline axis/i)).toBeInTheDocument();
    const inHouseLane = screen.getByLabelText("Eat-In");
    const billCalls = screen.getByLabelText(/bill calls/i);

    expect(
      within(inHouseLane).getByText(/fish and chips/i),
    ).toBeInTheDocument();
    expect(
      screen.getByLabelText(/booking pressure strips/i),
    ).toBeInTheDocument();
    expect(billCalls).toBeInTheDocument();
    expect(within(billCalls).getByText("Table 12")).toBeInTheDocument();
    expect(screen.queryByLabelText(/reviews/i)).not.toBeInTheDocument();
    expect(screen.getByTestId("footer-rail")).toHaveStyle({ display: "flex" });
  });

  it("opens a read-only detail drawer when an order is tapped", () => {
    render(
      <KitchenDisplayScreen
        data={sampleKitchenDisplayResponse}
        isLoading={false}
        error={null}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /open order 12/i }));

    const details = screen.getByLabelText(/order details/i);

    expect(
      within(details).getByRole("heading", { name: "12" }),
    ).toBeInTheDocument();
    expect(within(details).getByText("2 X FISH AND CHIPS")).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: /active orders/i }),
    ).not.toBeInTheDocument();
  });

  it("dismisses a bill call from the footer locally", () => {
    render(
      <KitchenDisplayScreen
        data={sampleKitchenDisplayResponse}
        isLoading={false}
        error={null}
      />,
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: /dismiss call bill_abc123:call_12_1/i,
      }),
    );

    const billCalls = screen.getByLabelText(/bill calls/i);

    expect(billCalls).toBeInTheDocument();
    expect(within(billCalls).queryByText("Table 12")).not.toBeInTheDocument();
    expect(within(billCalls).getByText(/no bill calls/i)).toBeInTheDocument();
  });

  it("shows a new bill call for the same table after the previous dismissed instance disappears", () => {
    const { rerender } = render(
      <KitchenDisplayScreen
        data={sampleKitchenDisplayResponse}
        isLoading={false}
        error={null}
      />,
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: /dismiss call bill_abc123:call_12_1/i,
      }),
    );

    rerender(
      <KitchenDisplayScreen
        data={{
          ...sampleKitchenDisplayResponse,
          activeOrders: {
            ...sampleKitchenDisplayResponse.activeOrders,
            inHouse: sampleKitchenDisplayResponse.activeOrders.inHouse.map(
              (order) =>
                order.billId === "bill_abc123"
                  ? {
                      ...order,
                      billId: "bill_12_second",
                      tableCalls: [
                        {
                          id: "call_12_1",
                          displayRef: "12",
                          calledAt: "2026-07-18T20:05:00Z",
                        },
                      ],
                    }
                  : order,
            ),
          },
        }}
        isLoading={false}
        error={null}
      />,
    );

    const billCalls = screen.getByLabelText(/bill calls/i);

    expect(within(billCalls).getByText("Table 12")).toBeInTheDocument();
    expect(
      screen.getByRole("button", {
        name: /dismiss call bill_12_second:call_12_1/i,
      }),
    ).toBeInTheDocument();
  });

  it("keeps same-day live table cells on the planner after live active orders disappear", () => {
    const { rerender } = render(
      <KitchenDisplayScreen
        data={sampleKitchenDisplayResponse}
        isLoading={false}
        error={null}
      />,
    );

    rerender(
      <KitchenDisplayScreen
        data={{
          ...sampleKitchenDisplayResponse,
          tables: sampleKitchenDisplayResponse.tables.map((row) => ({
            ...row,
            liveOverlay: null,
          })),
          activeOrders: {
            ...sampleKitchenDisplayResponse.activeOrders,
            inHouse: [],
          },
        }}
        isLoading={false}
        error={null}
      />,
    );

    const statsBar = screen.getByLabelText(/service stats/i);

    expect(
      screen.getByRole("button", { name: /live order 12/i }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /live order 12/i })).toHaveStyle({
      background: "var(--color-booking)",
    });
    expect(
      screen.queryByTestId("live-segment-food_ordered-12"),
    ).not.toBeInTheDocument();
    expect(
      within(
        within(statsBar).getByText("Bookings Remaining").parentElement!,
      ).getByText("1"),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Eat-In")).toHaveTextContent(
      /no active orders/i,
    );
  });

  it("renders one retained row per table after multiple bills leave the feed", () => {
    const initial = structuredClone(sampleKitchenDisplayResponse);
    const { rerender } = render(
      <KitchenDisplayScreen data={initial} isLoading={false} error={null} />,
    );
    const next = structuredClone(initial);
    const order = next.activeOrders.inHouse.find(
      (order) => order.displayRef === "12",
    )!;
    order.billId = "second-bill-at-12";
    next.tables.find((row) => row.displayRef === "12")!.liveOverlay!.billId =
      order.billId;
    rerender(
      <KitchenDisplayScreen data={next} isLoading={false} error={null} />,
    );
    const empty = {
      ...next,
      tables: [],
      activeOrders: { inHouse: [], takeaway: [], unassigned: [] },
    };
    rerender(
      <KitchenDisplayScreen data={empty} isLoading={false} error={null} />,
    );
    expect(
      screen.getAllByRole("button", { name: /^live order 12$/i }),
    ).toHaveLength(1);
  });

  it("does not write retained overlays into the fetched snapshot", () => {
    const initial = structuredClone(sampleKitchenDisplayResponse);
    const { rerender } = render(
      <KitchenDisplayScreen data={initial} isLoading={false} error={null} />,
    );
    const next = structuredClone(initial);
    next.tables.forEach((row) => {
      row.liveOverlay = null;
    });
    next.activeOrders.inHouse = [];
    rerender(
      <KitchenDisplayScreen data={next} isLoading={false} error={null} />,
    );
    expect(next.tables.every((row) => row.liveOverlay === null)).toBe(true);
    expect(
      screen.getByRole("button", { name: /^live order 12$/i }),
    ).toBeInTheDocument();
  });

  it("opens the full cheque when a booking with an active order is clicked", () => {
    render(
      <KitchenDisplayScreen
        data={sampleKitchenDisplayResponse}
        isLoading={false}
        error={null}
      />,
    );

    fireEvent.click(
      screen.getByRole("button", { name: /booking walker on table 12/i }),
    );

    const details = screen.getByLabelText(/order details/i);

    expect(
      within(details).getByRole("heading", { name: "12" }),
    ).toBeInTheDocument();
    expect(within(details).getByText("2 X FISH AND CHIPS")).toBeInTheDocument();
  });

  it("shows a visible warning when live orders are unavailable", () => {
    render(
      <KitchenDisplayScreen
        data={{
          ...sampleKitchenDisplayResponse,
          liveOrdersStatus: "unavailable",
          warnings: [
            {
              code: "LIVE_ORDERS_UNAVAILABLE",
              message: "Live till order data is unavailable.",
            },
          ],
        }}
        isLoading={false}
        error={null}
      />,
    );

    expect(
      screen.getByText(/live till order data is unavailable/i),
    ).toBeInTheDocument();
  });

  it("renders mocked reviews in the footer and opens review detail in the right pane", () => {
    vi.stubEnv("VITE_ENABLE_REVIEW_PREVIEW", "true");
    render(
      <KitchenDisplayScreen
        data={sampleKitchenDisplayResponse}
        isLoading={false}
        error={null}
      />,
    );

    expect(screen.getByLabelText(/reviews/i)).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: /open review by cein mcgillicuddy/i }),
    );

    const details = screen.getByLabelText(/review details/i);

    expect(
      within(details).getByRole("heading", { name: /cein mcgillicuddy/i }),
    ).toBeInTheDocument();
    expect(
      within(details).getByText(/this is the best thai restaurant/i),
    ).toBeInTheDocument();
  });

  it("replaces review detail with order detail when a live order is selected from the planner", () => {
    vi.stubEnv("VITE_ENABLE_REVIEW_PREVIEW", "true");
    render(
      <KitchenDisplayScreen
        data={sampleKitchenDisplayResponse}
        isLoading={false}
        error={null}
      />,
    );

    fireEvent.click(
      screen.getByRole("button", { name: /open review by cein mcgillicuddy/i }),
    );
    fireEvent.click(screen.getByRole("button", { name: /live order 12/i }));

    expect(screen.queryByLabelText(/review details/i)).not.toBeInTheDocument();
    expect(screen.getByLabelText(/order details/i)).toBeInTheDocument();
  });

  it("keeps a late service visible after midnight", () => {
    render(
      <KitchenDisplayScreen
        data={{
          ...sampleKitchenDisplayResponse,
          timeline: {
            ...sampleKitchenDisplayResponse.timeline,
            now: "2026-07-18T23:30:00Z",
          },
        }}
        isLoading={false}
        error={null}
      />,
    );

    expect(
      screen.queryByTestId("service-window-overlay"),
    ).not.toBeInTheDocument();
  });

  it("does not show the out-of-hours overlay during service hours", () => {
    render(
      <KitchenDisplayScreen
        data={sampleKitchenDisplayResponse}
        isLoading={false}
        error={null}
      />,
    );

    expect(
      screen.queryByTestId("service-window-overlay"),
    ).not.toBeInTheDocument();
  });
});

it("removes sent food from both queues and the call footer while keeping occupancy and ready counts", () => {
  const data = structuredClone(sampleKitchenDisplayResponse);
  const completed = {
    tracked: true,
    revision: 1,
    remainingById: {},
    covered: {},
    remaining: 0,
    stamps: {},
    completedAt: Date.parse(data.timeline.now),
  };
  data.activeOrders.inHouse[0].dispatch = completed;
  data.activeOrders.takeaway[0].dispatch = completed;
  render(
    <KitchenDisplayScreen
      data={data}
      isLoading={false}
      error={null}
      lastSuccessfulFetchAt={data.timeline.now}
    />,
  );
  expect(screen.getByLabelText("Eat-In")).toHaveTextContent(
    /no active orders/i,
  );
  expect(screen.getByLabelText("Takeaway")).toHaveTextContent(
    /no active orders/i,
  );
  expect(screen.getByLabelText(/bill calls/i)).toHaveTextContent(
    /no bill calls/i,
  );
  expect(screen.getByText("Active Tables").parentElement).toHaveTextContent(
    "1",
  );
  expect(screen.getByText("Kitchen Cheques").parentElement).toHaveTextContent(
    "0 dishes left",
  );
  expect(screen.getByText("Preparing").parentElement).toHaveTextContent(
    "1 ready",
  );
});
