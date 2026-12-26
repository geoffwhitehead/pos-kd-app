import { act, render, renderHook, screen, fireEvent } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchKitchenDisplay } from '../api/fetchKitchenDisplay';
import { AuthProvider } from '../context/AuthContext';
import { saveStoredAuthSession } from '../lib/authStorage';
import Demo, { demoBoard, saturday } from './Demo';
import { DemoFeeds } from './useDisplayFeed';
import { FrontOfHouse } from './FrontOfHouse';
import { getDisplay, Launcher } from './Launcher';
import { Settings, defaults, inWindow, useManagedScreen } from './displaySettings';
import { Reviews } from './Reviews';
import { Cheques } from './Cheques';
import { orderTimers } from './timers';
import { floorLayout } from './floorLayout';
import { serviceSummary } from './service';

vi.mock('../config/api', () => ({
  getApiBaseUrl: () => '',
  buildApiUrl: (_base: string, path: string) => path,
}));

const session = { accessToken: 'test', refreshToken: 'pos2.venue.test' };
const now = Date.parse('2026-07-18T17:30:00Z');
const at = (offset: number) => new Date(now + offset * 60000).toISOString();
const drink = {
  id: 'wine',
  groupLabel: 'Wine',
  quantity: 1,
  name: 'Wine',
  printerGroup: { name: 'Bar' },
  modifiers: [],
  addedAt: at(-32),
};
const food = {
  ...drink,
  id: 'rice',
  name: 'Rice',
  groupLabel: 'Sides',
  addedAt: at(-25),
  printerGroup: { name: 'Kitchen' },
};
const open = {
  serviceType: 'dine_in',
  billId: 'abc',
  billRef: '1',
  displayRef: '1',
  billCreatedAt: at(-35),
  updatedAt: at(-20),
  items: [drink],
  hasOpenBill: true,
};
const booked = {
  tableRef: '1',
  tableRefs: ['1', '2'],
  covers: 6,
  bookingTime: at(12),
  departureTime: at(102),
};
const pickup = {
  ...open,
  serviceType: 'takeaway',
  takeawayName: 'Lee',
  billId: 'pickup',
  billRef: '201',
  displayRef: '201',
  collectionAt: at(-5),
};
const board = {
  source: 'diary',
  warnings: [],
  freshness: { bookingsLastSuccessAt: at(0) },
  boardRows: [
    { ...booked, tableRefs: ['1'], bookingTime: at(-60), departureTime: at(7), seated: true },
    booked,
    { ...booked, tableRef: '2' },
    { ...booked, tableRef: '5', tableRefs: ['5'], bookingTime: at(1200), departureTime: at(1290) },
  ],
  activeOrders: {
    inHouse: [
      open,
      {
        ...open,
        billId: 'def',
        billRef: '3',
        displayRef: '3',
        items: [drink, food],
        billCallLogs: [{ id: 'call', createdAt: at(-3) }],
      },
    ],
    takeaway: [{ ...pickup, billId: 'other', billRef: '202', collectionAt: undefined }, pickup],
  },
};

async function load() {
  return (await fetchKitchenDisplay(session, true)).data;
}

describe('front of house', () => {
  it.each(['service', 'orders', 'performance'])(
    'runs the %s demo offline even when paired',
    async (mode) => {
      const prior = location.pathname;
      try {
        history.replaceState(null, '', '/foh/demo/' + mode);
        const { container } = render(
          <AuthProvider>
            <Demo />
          </AuthProvider>
        );
        expect(screen.getByText('DEMO')).toBeInTheDocument();
        expect(container.querySelector('.mast h1, .mast .wordmark')).toBeNull();
        expect(screen.getByRole('link', { name: 'Choose display' })).toHaveAttribute(
          'href',
          '/foh/demo'
        );
        if (mode === 'orders') {
          expect(container.querySelectorAll('[data-table]')).toHaveLength(23);
          expect(screen.getByLabelText('Needs attention')).toHaveTextContent('T2');
          const cell = (ref: number, field: string) =>
            container.querySelector('[data-table="' + ref + '"] .tile-' + field);
          expect(cell(1, 'alert')).toHaveTextContent('Tight turn');
          expect(cell(1, 'end')).toHaveTextContent('End 19:25');
          expect(cell(1, 'next')).toHaveTextContent('Next 19:30');
          expect(cell(1, 'drinks')).toHaveTextContent('Drinks 18m');
          expect(cell(7, 'next')).toHaveTextContent('Next —');
          expect(cell(7, 'stage')).toHaveTextContent('Drinks only');
          expect(container.querySelector('[data-table="7"]')).not.toHaveTextContent('Khan');
          expect(cell(11, 'alert')).toHaveTextContent('10m late');
          expect(cell(11, 'next')).toHaveTextContent('Next 19:05');
          expect(cell(19, 'next')).toHaveTextContent('Next 19:20');
          expect(cell(10, 'drinks')).toHaveTextContent('No drinks');
          expect(container.querySelector('[data-table="23"]')).toHaveTextContent('Inactive');
          await act(async () => vi.advanceTimersByTimeAsync(12000));
          expect(container.querySelector('[data-table="7"]')).toHaveClass('changed');
          await act(async () => vi.advanceTimersByTimeAsync(12000));
          expect(container.querySelector('[data-table="3"]')).toHaveTextContent('Called');
        } else if (mode === 'service') {
          expect(container.querySelectorAll('.diary-row')).toHaveLength(23);
          const icons = (ref: number) =>
            Array.from(container.querySelectorAll('[data-table="' + ref + '"] svg'), (icon) =>
              icon.getAttribute('aria-label')
            );
          expect(icons(2)).toContain('Accessibility needs');
          expect(icons(5)).toContain('Birthday');
          expect(icons(12)).toContain('Celebration');
          expect(icons(20)).toEqual(['Party of 6 or more', 'Booked on the day of service']);
          expect(icons(3)).not.toContain('Party of 6 or more');
          expect(screen.getByLabelText('Booking symbols')).toHaveTextContent('6+ guests');
          expect(
            container.querySelector('.arrival-line svg[aria-label="Accessibility needs"]')
          ).toBeInTheDocument();
          await act(async () => vi.advanceTimersByTimeAsync(36000));
          expect(screen.getByLabelText('Arrival pressure')).toHaveTextContent('Cancelled T21');
          await act(async () => vi.advanceTimersByTimeAsync(12000));
          expect(screen.getByLabelText('Arrival pressure')).toHaveTextContent('Changed T19');
          await act(async () => vi.advanceTimersByTimeAsync(12000));
          expect(screen.getByLabelText('Arrival pressure')).toHaveTextContent('New T22');
        } else {
          expect(screen.getByText('Sample review')).toBeInTheDocument();
          expect(container.querySelectorAll('.ticket')).toHaveLength(6);
          expect(screen.getByText('Chicken satay')).toBeInTheDocument();
          expect(
            [...container.querySelectorAll('.ticket:first-child .ticket-category')].map(
              (node) => node.textContent
            )
          ).toEqual(['STARTERS', 'MAINS', 'SIDES']);
          expect(screen.getByText('– Extra sauce')).toBeInTheDocument();
          expect(screen.getByText('Mild please')).toBeInTheDocument();
          expect(screen.getByText('No time')).toBeInTheDocument();
          expect(screen.queryByText('Order mix')).not.toBeInTheDocument();
          expect(screen.queryByText('Dine-in cheques')).not.toBeInTheDocument();
          expect(screen.getByText('9 in the last 3 days')).toBeInTheDocument();
          expect(screen.getByText('Salt and pepper squid')).toBeInTheDocument();
          await act(async () => vi.advanceTimersByTimeAsync(24000));
          expect(container.querySelectorAll('.ticket')).toHaveLength(9);
          await act(async () => vi.advanceTimersByTimeAsync(24000));
          expect(screen.getByText('12 open')).toBeInTheDocument();
          expect(screen.queryByText('Google reviews')).not.toBeInTheDocument();
          expect(container.querySelectorAll('.ticket')).toHaveLength(12);
          expect(screen.getByText('#206 Sam')).toBeInTheDocument();
          expect(screen.getByText('#216 Lee')).toBeInTheDocument();
          await act(async () => vi.advanceTimersByTimeAsync(12000));
          expect(container.querySelectorAll('.ticket')).toHaveLength(12);
          expect(screen.getByText('#206 Sam')).toBeInTheDocument();
          expect(screen.getByText('#207 Alex')).toBeInTheDocument();
          await act(async () => vi.advanceTimersByTimeAsync(36000));
          expect(screen.queryByText('#206 Sam')).not.toBeInTheDocument();
          expect(screen.getByText('9 open')).toBeInTheDocument();
          expect(screen.getByText('Google reviews')).toBeInTheDocument();
          await act(async () => vi.advanceTimersByTimeAsync(12000));
          expect(screen.getByText('No open takeaways')).toBeInTheDocument();
          expect(container.querySelector('.performance')).toHaveClass('no-pickups');
          expect(screen.getByText('9 in the last 3 days')).toBeInTheDocument();
        }
        await act(async () => vi.advanceTimersByTimeAsync(125000));
        expect(fetch).not.toHaveBeenCalled();
      } finally {
        history.replaceState(null, '', prior);
      }
    }
  );

  it('distinguishes a cleared bill from a new party with no cheque and a delayed till', () => {
    const data = demoBoard(0);
    const orders = data.activeOrders.inHouse;
    const view = (inHouse: typeof orders) => (
      <AuthProvider>
        <DemoFeeds.Provider value={{}}>
          <FrontOfHouse
            display="orders"
            data={{
              ...data,
              activeOrders: { ...data.activeOrders, inHouse },
              liveOrdersStatus: inHouse.some((order) => order.delayed) ? 'stale' : 'ok',
            }}
            error={null}
            lastSuccessfulFetchAt={new Date(saturday).toISOString()}
          />
        </DemoFeeds.Provider>
      </AuthProvider>
    );
    vi.setSystemTime(saturday);
    const { container, rerender } = render(view(orders));
    rerender(view(orders.filter((order) => order.displayRef !== '7')));
    expect(container.querySelector('[data-table="7"]')).toHaveTextContent('Bill cleared');
    expect(container.querySelector('[data-table="17"]')).toHaveTextContent('No bill');
    const delayed = orders.map((order) =>
      order.displayRef === '2' ? { ...order, delayed: true } : order
    );
    rerender(view(delayed));
    expect(container.querySelector('[data-table="2"]')).toHaveTextContent('Check till');
    expect(screen.getByLabelText('Needs attention')).not.toHaveTextContent(/T2\b/);
    expect(screen.getByText('Check till sync')).toBeInTheDocument();
  });

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
    saveStoredAuthSession(session);
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        Response.json(
          url.endsWith('/reviews')
            ? {
                status: 'ok',
                averageRating: 4.7,
                total: 300,
                reviews: [{ author: 'Guest', rating: 5, text: 'Lovely food', createdAt: at(-1) }],
              }
            : url.endsWith('recommendation')
              ? { status: 'recommended', recommendedAt: at(30), generatedAt: at(0) }
              : board
        )
      )
    );
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it('ignores kitchen notes on older tills and stops the starters timer at the first real call', async () => {
    const main = { ...food, groupLabel: 'Starters' };
    const entry = {
      ...open,
      items: [drink, main, { ...drink, addedAt: at(-2) }],
      billCallLogs: [
        { id: 'message', printMessage: 'All together', createdAt: at(-21) },
        { id: 'second', createdAt: at(-1) },
        { id: 'call', createdAt: at(-5) },
      ],
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({ ...board, activeOrders: { inHouse: [entry], takeaway: [] } })
      )
    );
    const data = await load();
    const order = data.activeOrders.inHouse[0];
    expect(order.tableCalls.map((call) => call.id)).toEqual(['call', 'second']);
    expect(data.tables.find((row) => row.tableRef === '1')?.liveOverlay?.calledAt).toBe(at(-5));
    expect(orderTimers(order, now)).toEqual([
      { label: 'Food', minutes: 7, tone: 'mint', complete: true },
      { label: 'Call', minutes: 20, tone: 'gold', complete: true },
      { label: 'Drinks', minutes: 2, tone: 'mint', complete: false },
    ]);
    expect(orderTimers(order, now + 43 * 60000).at(-1)).toMatchObject({ minutes: 45, tone: 'red' });
    expect(orderTimers({ ...order, hasStarters: false }, now).map((timer) => timer.label)).toEqual([
      'Food',
      'Drinks',
    ]);
    expect(orderTimers({ ...order, tableCalls: [] }, now + 5 * 60000)[1]).toMatchObject({
      minutes: 30,
      tone: 'red',
      complete: false,
    });
  });

  it('keeps late joined parties until seated or their reservation ends', async () => {
    const data = await load();
    const lateTime = now + 40 * 60000;
    expect(serviceSummary(data, lateTime).late).toHaveLength(1);
    expect(serviceSummary(data, now + 102 * 60000).late).toHaveLength(0);
    for (const row of data.tables) {
      for (const party of row.bookings) {
        if (party.startsAt === at(12)) {
          party.bookingKey = 'linked';
        }
      }
    }
    data.activeOrders.inHouse[0].bookingKey = 'linked';
    expect(serviceSummary(data, lateTime).late).toHaveLength(0);
    data.activeOrders.inHouse[0].bookingKey = null;
    expect(serviceSummary(data, lateTime).late).toHaveLength(1);
  });

  it('supports overnight service, the London summer offset and 24 hour operation', () => {
    expect(inWindow(new Date('2026-07-18T23:30:00Z'), '17:00', '01:00')).toBe(true);
    expect(inWindow(new Date('2026-07-19T00:00:00Z'), '17:00', '01:00')).toBe(false);
    expect(inWindow(new Date(now), '10:00', '10:00')).toBe(true);
  });

  it('counts live seated covers once for joined tables and prioritises overdue pickups', async () => {
    const data = await load();
    for (const row of data.tables) {
      for (const party of row.bookings) {
        party.seated = party.startsAt === at(12);
      }
    }
    const fetchMock = vi.fn(async () =>
      Response.json({
        status: 'ok',
        averageRating: 5,
        total: 1,
        reviews: [{ rating: 5, text: 'Great', createdAt: at(-1) }],
      })
    );
    vi.stubGlobal('fetch', fetchMock);
    vi.setSystemTime(Math.floor(now / 24000) * 24000);
    await act(async () => {
      render(
        <AuthProvider>
          <Settings.Provider value={{ ...defaults, adaptive: true }}>
            <FrontOfHouse
              display="performance"
              data={data}
              error={null}
              lastSuccessfulFetchAt={at(0)}
            />
          </Settings.Provider>
        </AuthProvider>
      );
    });
    expect(screen.getByText('Seated covers').parentElement).toHaveTextContent('6');
    expect(screen.getByText(/Needs attention/)).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalledWith('/api/kd/performance', expect.anything());
    expect(screen.getByText('Great')).toBeInTheDocument();
    expect(screen.queryByText(/spend|revenue|£/i)).not.toBeInTheDocument();
  });

  it('revokes the managed Pass and launcher on a disabled response', async () => {
    const report = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ view: 'pass', passEnabled: true }))
      .mockResolvedValue(new Response(null, { status: 403 }));
    vi.stubGlobal('fetch', report);
    const hook = renderHook(() => useManagedScreen(session, 'kitchen'));
    await act(async () => vi.advanceTimersByTimeAsync(0));
    expect(hook.result.current).toMatchObject({ passEnabled: true, view: 'pass' });
    await act(async () => vi.advanceTimersByTimeAsync(20000));
    expect(hook.result.current).toMatchObject({ passEnabled: false, view: 'kitchen' });
    hook.unmount();
  });

  it.each(['orders', 'performance'] as const)(
    'distinguishes ready and preparing takeaways on %s',
    async (display) => {
      const data = await load();
      const ready = data.activeOrders.takeaway.find((order) => order.billRef === '201')!;
      ready.dispatch = {
        tracked: true,
        revision: 1,
        remainingById: {},
        covered: {},
        stamps: {},
        remaining: 0,
        completedAt: now - 6 * 60000,
      };
      const { container } = render(
        <DemoFeeds.Provider value={{}}>
          <FrontOfHouse display={display} data={data} error={null} lastSuccessfulFetchAt={at(0)} />
        </DemoFeeds.Provider>,
        { wrapper: AuthProvider }
      );
      expect(container.textContent).toMatch(/Ready 6m/);
      expect(container.textContent).toMatch(/Preparing/);
      const rows = container.querySelectorAll(display === 'orders' ? '.pickup-line' : '.ticket');
      expect(rows[0]).toHaveTextContent('#202');
      expect(rows[1]).toHaveTextContent('#201');
      if (display === 'performance') {
        const details = rows[1].querySelector('details')!;
        fireEvent.click(details.querySelector('summary')!);
        expect(details.open).toBe(true);
        expect(details).toHaveTextContent('Wine');
      }
    }
  );

  it('keeps the original screen slot when reassigned and retains settings on a failed heartbeat', async () => {
    const report = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({
          view: 'orders',
          settings: { theme: 'light', scale: 110, drinks: 50 },
          reload: 0,
        })
      )
      .mockRejectedValue(new Error('offline'));
    vi.stubGlobal('fetch', report);
    const screen = renderHook(() => useManagedScreen(session, 'performance'));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.result.current.view).toBe('orders');
    expect(screen.result.current.settings).toMatchObject({ theme: 'light', drinks: 50, food: 15 });
    expect(document.documentElement.dataset.displayTheme).toBe('light');
    act(() => screen.result.current.setUpdate(at(0)));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(20000);
    });
    expect(JSON.parse(report.mock.calls[1][1].body)).toMatchObject({
      slot: 'performance',
      view: 'orders',
      lastUpdate: now,
    });
    expect(screen.result.current.view).toBe('orders');
    screen.unmount();
    expect(document.documentElement.dataset.displayTheme).toBeUndefined();
  });

  it('requests the FOH projection and keeps the kitchen response anonymous', async () => {
    const response = {
      ...board,
      tables: [{ tableRef: '1', floor: 'Ground', seats: 2, enabled: true }],
      boardRows: [{ ...booked, reservationName: 'Robin Lee' }],
    };
    const fetchMock = vi.fn(async () => Response.json(response));
    vi.stubGlobal('fetch', fetchMock);
    const data = await load();
    expect(fetchMock).toHaveBeenCalledWith('/api/kd/board/foh', expect.anything());
    expect(data.tables[0].bookings[0].reservationName).toBe('Robin Lee');
    const kitchen = await fetchKitchenDisplay(session);
    expect(JSON.stringify(kitchen.data)).not.toContain('Robin Lee');
  });

  it('renders every configured row, empty plans and a named joined party once in the arrival column', async () => {
    const tables = Array.from({ length: 23 }, (_, i) => ({
      tableRef: String(i + 1),
      floor: i < 12 ? 'Ground' : 'First',
      seats: 4,
      enabled: i !== 22,
    }));
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          ...board,
          tables,
          boardRows: [{ ...booked, reservationName: 'Robin Lee', bookingKey: 'abc' }],
          plannedSlots: [
            { tableRefs: ['7'], covers: 6, startsAt: at(30), endsAt: at(120), needsReview: false },
          ],
        })
      )
    );
    const data = await load();
    const { container } = render(
      <FrontOfHouse display="service" data={data} error={null} lastSuccessfulFetchAt={at(0)} />
    );
    expect(container.querySelectorAll('.diary-row')).toHaveLength(23);
    expect(container.querySelectorAll('.arrival-line')).toHaveLength(1);
    expect(container.querySelector('.arrival-line')).toHaveTextContent('Robin Lee');
    expect(container.querySelectorAll('.booking-bar.joined')).toHaveLength(2);
    expect(container.querySelector('[data-table="7"] .planned')).toHaveTextContent('Planned');
    expect(container.querySelector('[data-table="23"]')).toHaveTextContent('Off');
    expect(container.querySelectorAll('.diary-times span')).toHaveLength(7);
    expect(container.querySelectorAll('.arrival-strip span')).toHaveLength(12);
    expect(screen.getByLabelText('Arriving covers by quarter hour')).toHaveTextContent(/^Covers6$/);
    expect(screen.getByLabelText('18:30 · 6 covers')).toBeInTheDocument();
    expect(container.querySelector('.now-line')).toBeInTheDocument();
  });

  it('uses complete POS floor positions and falls back if tables are missing or overlap', async () => {
    const data = await load();
    data.tableInventory = ['1', '2'].map((tableRef) => ({
      tableRef,
      floor: 'Ground',
      seats: 4,
      enabled: true,
    }));
    const summary = serviceSummary(data, now);
    const plan = {
      name: 'Ground',
      elements: [
        { billReference: 1, posX: 4, posY: 7 },
        { billReference: 2, posX: 3, posY: 8 },
      ],
    };
    const [floor] = floorLayout(summary, [plan]);
    expect(floor.positions?.get('1')).toEqual({ gridRow: 2, gridColumn: 1 });
    expect(floor.positions?.get('2')).toEqual({ gridRow: 1, gridColumn: 2 });
    const incomplete = { ...plan, elements: plan.elements.slice(0, 1) };
    expect(floorLayout(summary, [incomplete])[0].positions).toBeUndefined();
    plan.elements[1] = { ...plan.elements[0], billReference: 2 };
    expect(floorLayout(summary, [plan])[0].positions).toBeUndefined();
  });

  it('only requests the till plan when enabled and restores the grid when disabled', async () => {
    const data = await load();
    data.tableInventory = ['1', '2'].map((tableRef) => ({
      tableRef,
      floor: 'Ground',
      seats: 4,
      enabled: true,
    }));
    const layout = {
      name: 'Ground',
      elements: [
        { billReference: 1, posX: 2, posY: 3 },
        { billReference: 2, posX: 1, posY: 4 },
      ],
    };
    const fetchMock = vi.fn(async (url: string) =>
      Response.json(
        url === '/api/table-plans' ? { success: true, data: { layouts: [layout] } } : {}
      )
    );
    vi.stubGlobal('fetch', fetchMock);
    const view = (useTablePlan: boolean) => (
      <AuthProvider>
        <Settings.Provider value={{ ...defaults, useTablePlan }}>
          <FrontOfHouse display="orders" data={data} error={null} lastSuccessfulFetchAt={at(0)} />
        </Settings.Provider>
      </AuthProvider>
    );
    const { container, rerender } = render(view(false));
    const first = () => container.querySelector<HTMLElement>('[data-table="1"]')!;
    expect(fetchMock).not.toHaveBeenCalledWith('/api/table-plans', expect.anything());
    await act(async () => rerender(view(true)));
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/table-plans',
      expect.objectContaining({ method: 'GET' })
    );
    expect(first().style.gridRow).toBe('2');
    expect(container.querySelectorAll('.placeholder')).toHaveLength(2);
    await act(async () => rerender(view(false)));
    expect(first().style.gridRow).toBe('');
  });

  it('keeps fixed cells, handles a disabled table and warns five minutes after seating', async () => {
    const data = await load();
    data.tableInventory = Array.from({ length: 23 }, (_, i) => ({
      tableRef: String(i + 1),
      floor: i < 12 ? 'Ground' : 'First',
      seats: 4,
      enabled: i !== 22,
    }));
    const first = data.tables.find((row) => row.tableRef === '1')!;
    first.bookings = [
      {
        ...first.bookings[0],
        seated: true,
        seatedAt: at(-5),
        endsAt: at(80),
        reservationName: 'Robin Lee',
      },
    ];
    data.activeOrders.inHouse = [];
    const view = (current: typeof data) => (
      <AuthProvider>
        <DemoFeeds.Provider value={{}}>
          <FrontOfHouse
            display="orders"
            data={current}
            error={null}
            lastSuccessfulFetchAt={at(0)}
          />
        </DemoFeeds.Provider>
      </AuthProvider>
    );
    const { container, rerender } = render(view(data));
    const positions = () =>
      Array.from(container.querySelectorAll('.table-tile[data-table]')).map((node) =>
        node.getAttribute('data-table')
      );
    expect(positions()).toEqual(data.tableInventory.map((row) => row.tableRef));
    expect(container.querySelectorAll('.placeholder')).toHaveLength(1);
    expect(container.querySelector('[data-table="1"]')).toHaveTextContent('No bill 5m');
    expect(container.querySelector('[data-table="23"]')).toHaveTextContent('Inactive');
    const active = (await load()).activeOrders.inHouse[0];
    await act(async () =>
      rerender(
        view({
          ...data,
          activeOrders: {
            ...data.activeOrders,
            inHouse: [active, { ...active, displayRef: '99', billId: 'new' }],
          },
        })
      )
    );
    expect(screen.getByText(/Check layout · T99/)).toBeInTheDocument();
    expect(container.querySelector('[data-table="1"]')).toHaveTextContent('No food 32m');
    expect(positions()).toEqual(data.tableInventory.map((row) => row.tableRef));
    await act(async () => rerender(view({ ...data, bookingsStatus: 'unavailable' })));
    expect(positions()).toEqual(data.tableInventory.map((row) => row.tableRef));
    expect(container.querySelector('[data-table="1"]')).toHaveTextContent('Diary offline');
  });

  it('preserves drinks and takeaway details exclusively in FOH mode', async () => {
    const { data: kitchen } = await fetchKitchenDisplay(session);
    expect(kitchen.activeOrders.inHouse).toHaveLength(1);
    expect(kitchen.activeOrders.inHouse[0].items).toHaveLength(1);
    expect(kitchen.activeOrders.takeaway).toEqual([]);
    const summary = serviceSummary(await load(), now);
    expect(summary.inHouse[0]).toMatchObject({
      status: 'active',
      barOnly: true,
      foodOrderedAt: null,
    });
    expect(summary.inHouse[1]).toMatchObject({ status: 'called', foodOrderedAt: at(-25) });
    expect(summary.takeaway[0]).toMatchObject({ partyName: 'Lee', collectionAt: at(-5) });
    expect(summary.overdue).toHaveLength(1);
    expect(summary.arrivals).toHaveLength(1);
    expect(summary.turns.map((turn) => turn.ref)).toEqual(['1']);
    expect(summary.takeaway[0].items[0]).toMatchObject({ name: 'Wine', quantity: 1 });
  });

  it('keeps the next booking visible when the previous party overruns', async () => {
    const data = await load();
    const summary = serviceSummary(data, now + 16 * 60000);
    expect(summary.turns[0].next?.startsAt).toBe(at(12));
    expect(summary.turns[0].deadline).toBe(Date.parse(at(7)));
  });

  it('uses the London clock, joined party and recent calls, and warns on loss of updates', async () => {
    const data = await load();
    render(
      <FrontOfHouse display="service" data={data} error={null} lastSuccessfulFetchAt={at(0)} />
    );
    expect(screen.getByText('18:30', { selector: 'time' })).toBeInTheDocument();
    expect(screen.getByText('Table 1 + 2')).toBeInTheDocument();
    expect(screen.getByText('3m ago')).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(31000));
    expect(screen.getByText('Stale · Last update 18:30')).toBeInTheDocument();
  });

  it('shows the actual collection promise separately from the new order estimate', async () => {
    const data = await load();
    await act(async () => {
      render(
        <AuthProvider>
          <FrontOfHouse display="orders" data={data} error={null} lastSuccessfulFetchAt={at(0)} />
        </AuthProvider>
      );
    });
    expect(screen.getByText('18:25')).toBeInTheDocument();
    expect(screen.getByText('5m late')).toBeInTheDocument();
    expect(screen.getByText('19:00')).toBeInTheDocument();
    expect(screen.getByText('No time')).toBeInTheDocument();
    expect(screen.queryByText(/collected|paid|payment open/i)).not.toBeInTheDocument();
    act(() => vi.advanceTimersByTime(31000));
    expect(screen.queryByText('19:00')).not.toBeInTheDocument();
  });

  it('uses live service checks until Google is connected', async () => {
    const data = await load();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ status: 'disabled' }))
    );
    await act(async () => {
      render(
        <AuthProvider>
          <FrontOfHouse
            display="performance"
            data={data}
            error={null}
            lastSuccessfulFetchAt={at(0)}
          />
        </AuthProvider>
      );
    });
    expect(screen.getByText('Service checks')).toBeInTheDocument();
    expect(screen.getByText('Takeaway cheques')).toBeInTheDocument();
    expect(screen.queryByText('Google reviews')).not.toBeInTheDocument();
  });

  it('only shows real review responses and hides stale booking totals', async () => {
    const data = await load();
    data.bookingsStatus = 'stale';
    await act(async () => {
      render(
        <AuthProvider>
          <FrontOfHouse
            display="performance"
            data={data}
            error={null}
            lastSuccessfulFetchAt={at(0)}
          />
        </AuthProvider>
      );
    });
    expect(screen.getByText('Lovely food')).toBeInTheDocument();
    expect(screen.getByText('Bookings unavailable')).toBeInTheDocument();
    expect(screen.getAllByText('Wine')).toHaveLength(2);
  });

  it('groups arrivals on quarter-hour boundaries and hides the strip when offline', async () => {
    const data = await load();
    const view = () => (
      <FrontOfHouse
        display="service"
        data={{ ...data }}
        error={null}
        lastSuccessfulFetchAt={at(0)}
      />
    );
    const { rerender } = render(view());
    expect(screen.getByLabelText('18:30 · 6 covers')).toBeInTheDocument();
    for (const row of data.tables) {
      for (const booking of row.bookings) {
        if (booking.startsAt === at(12)) {
          booking.startsAt = at(15);
        }
      }
    }
    rerender(view());
    expect(screen.getByLabelText('18:45 · 6 covers')).toBeInTheDocument();
    expect(screen.getByLabelText('18:30 · 0 covers')).toBeInTheDocument();
    data.bookingsStatus = 'stale';
    rerender(view());
    expect(screen.queryByLabelText('Arriving covers by quarter hour')).not.toBeInTheDocument();
  });

  it.each(['orders', 'performance'] as const)(
    'shows every takeaway continuously on %s',
    async (display) => {
      const data = await load();
      data.activeOrders.takeaway = Array.from({ length: 24 }, (_, index) => ({
        ...data.activeOrders.takeaway[index % 2],
        billId: String(index),
        billRef: String(index + 200),
      }));
      const { container } = render(
        <DemoFeeds.Provider value={{}}>
          <FrontOfHouse display={display} data={data} error={null} lastSuccessfulFetchAt={at(0)} />
        </DemoFeeds.Provider>,
        { wrapper: AuthProvider }
      );
      const selector = display === 'orders' ? '.pickup-line' : '.ticket';
      const cheques = () =>
        Array.from(container.querySelectorAll(selector)).map(
          (row) => row.textContent?.match(/#\d+/)?.[0]
        );
      const initial = cheques();
      expect(new Set(initial).size).toBe(24);
      expect(initial).toContain('#223');
      act(() => vi.advanceTimersByTime(24000));
      expect(cheques()).toEqual(initial);
    }
  );

  it('uses a rolling review window and includes star-only ratings and anonymous reviews', async () => {
    const summary = serviceSummary(await load(), now);
    const reviews = [0, -1, -4320, -4321, -6000].map((offset, index) => ({
      author: null,
      createdAt: at(offset),
      rating: 1,
      text: index ? 'Review ' + index : '',
    }));
    const view = (days: number, time = now) => (
      <Settings.Provider value={{ ...defaults, reviewDays: days }}>
        <DemoFeeds.Provider
          value={{ reviews: { status: 'ok', averageRating: 4.8, total: 104, reviews } }}
        >
          <Reviews summary={summary} now={time} />
        </DemoFeeds.Provider>
      </Settings.Provider>
    );
    const { rerender } = render(view(3), { wrapper: AuthProvider });
    expect(screen.getByText('3 in the last 3 days')).toBeInTheDocument();
    expect(screen.getAllByLabelText('1 out of 5')).toHaveLength(3);
    expect(screen.getAllByText('Anonymous')).toHaveLength(3);
    expect(screen.getByText('Review 2')).toBeInTheDocument();
    expect(screen.queryByText('Review 3')).not.toBeInTheDocument();
    expect(screen.queryByText(/Page 1/)).not.toBeInTheDocument();
    rerender(view(5));
    expect(screen.getByText('5 in the last 5 days')).toBeInTheDocument();
    rerender(view(3, now + 1));
    expect(screen.getByText('2 in the last 3 days')).toBeInTheDocument();
    rerender(view(3, now + 4 * 86400000));
    expect(screen.getByText('No Google reviews in the last 3 days')).toBeInTheDocument();
  });

  it('only rotates reviews when their rendered content overflows', async () => {
    const summary = serviceSummary(await load(), now);
    const { container, rerender } = render(
      <DemoFeeds.Provider value={{}}>
        <Reviews summary={summary} now={now} />
      </DemoFeeds.Provider>,
      { wrapper: AuthProvider }
    );
    const view = (time: number) => (
      <DemoFeeds.Provider
        value={{
          reviews: {
            status: 'ok',
            averageRating: 5,
            total: 1,
            reviews: [{ author: 'Lee', rating: 5, text: 'Long review', createdAt: at(-2) }],
          },
        }}
      >
        <Reviews summary={summary} now={time} />
      </DemoFeeds.Provider>
    );
    rerender(view(now));
    const columns = container.querySelector('.review-columns')!;
    Object.defineProperties(columns, { clientWidth: { value: 400 }, scrollWidth: { value: 1200 } });
    rerender(view(now + 1));
    expect(screen.getByText(/Page 1 of 3/)).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(20000));
    expect(screen.getByText(/Page 2 of 3/)).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(40000));
    expect(screen.getByText(/Page 1 of 3/)).toBeInTheDocument();
  });

  it('uses printer order and short labels, combining only matching dishes', async () => {
    const rice = {
      ...food,
      printCategory: { id: 'side', name: 'Side dishes', shortName: 'Side', displayOrder: 2 },
    };
    const items = [
      rice,
      {
        ...food,
        id: 'soup',
        name: 'Soup',
        printCategory: { id: 'starter', name: 'Starters', shortName: 'Start', displayOrder: 0 },
      },
      { ...rice, id: 'second', quantity: 2 },
      { ...rice, id: 'modified', modifiers: ['Extra chilli'] },
      { ...rice, id: 'note', printMessage: 'Pack separately' },
      { ...rice, id: 'offer', offerShortName: 'Set A' },
    ];
    const activeOrders = { inHouse: [], takeaway: [{ ...pickup, items }] };
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ ...board, activeOrders }))
    );
    const summary = serviceSummary(await load(), now);
    const { container } = render(<Cheques summary={summary} now={now} delayed={false} />);
    const lines = Array.from(
      container.querySelectorAll('.ticket-category, .ticket-dish'),
      (element) => element.textContent
    );
    expect(lines).toEqual([
      'START',
      'Soup1',
      'SIDE',
      'Rice3',
      'Rice1– Extra chilli',
      'Rice1Pack separately',
      'Rice (SET)1',
    ]);
    expect(summary.takeaway[0].items[0].quantity).toBe(1);
  });

  it('replaces an overflowing item list with a till prompt and restores it when space returns', async () => {
    const data = await load();
    const view = () => <Cheques summary={serviceSummary(data, now)} now={now} delayed={false} />;
    const { container, rerender } = render(view());
    const lines = container.querySelector('.ticket-lines')!;
    let height = 90;
    Object.defineProperties(lines, {
      clientHeight: { get: () => height },
      scrollHeight: { value: 120 },
    });
    rerender(view());
    expect(lines).toHaveClass('too-long');
    expect(screen.getByText('Full order on till')).toBeInTheDocument();
    expect(screen.getByText('#201 Lee')).toBeInTheDocument();
    height = 140;
    rerender(view());
    expect(lines).not.toHaveClass('too-long');
    expect(screen.queryByText('Full order on till')).not.toBeInTheDocument();
  });

  it('clears cashed cheques immediately and warns on delayed tickets', async () => {
    const data = await load();
    data.activeOrders.takeaway[0].delayed = true;
    const view = () => <Cheques summary={serviceSummary(data, now)} now={now} delayed={false} />;
    const { rerender } = render(view());
    expect(screen.getByText('Check till')).toBeInTheDocument();
    expect(screen.getByText('#201 Lee')).toBeInTheDocument();
    data.activeOrders.takeaway = [];
    rerender(view());
    expect(screen.queryByText('#201 Lee')).not.toBeInTheDocument();
    expect(screen.getByText('No open takeaways')).toBeInTheDocument();
  });

  it('keeps every cheque visible after the side panels rotate', async () => {
    const data = await load();
    data.activeOrders.inHouse = Array.from({ length: 10 }, (_, index) => ({
      ...data.activeOrders.inHouse[0],
      billId: String(index),
      displayRef: 'T' + index,
    }));
    await act(async () => {
      render(
        <AuthProvider>
          <FrontOfHouse display="orders" data={data} error={null} lastSuccessfulFetchAt={at(0)} />
        </AuthProvider>
      );
    });
    expect(screen.getByText('T0')).toBeInTheDocument();
    expect(screen.getByText('T9')).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(12000));
    expect(screen.getByText('T9')).toBeInTheDocument();
  });

  it('leaves kitchen routes alone and assigns windows left to right', async () => {
    expect(getDisplay('/')).toBeNull();
    expect(getDisplay('/kitchen')).toBeNull();
    expect(getDisplay('/foh/')).toBe('launcher');
    expect(getDisplay('/foh/performance')).toBe('performance');
    vi.stubGlobal('getScreenDetails', async () => ({
      screens: [1920, 0].map((availLeft) => ({
        availLeft,
        availTop: 0,
        availWidth: 1920,
        availHeight: 1080,
      })),
    }));
    const openWindow = vi.fn(() => ({}));
    vi.stubGlobal('open', openWindow);
    render(<Launcher />);
    await act(async () => {
      fireEvent.click(screen.getByText('Arrange across displays'));
    });
    expect(openWindow).toHaveBeenCalledTimes(2);
    expect(openWindow).toHaveBeenNthCalledWith(
      1,
      '/foh/service',
      'nomi-service',
      expect.stringContaining('left=0,')
    );
    expect(openWindow).toHaveBeenNthCalledWith(
      2,
      '/foh/orders',
      'nomi-orders',
      expect.stringContaining('left=1920,')
    );
  });
});
