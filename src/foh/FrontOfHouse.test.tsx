import { act, render, renderHook, screen, fireEvent } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchKitchenDisplay } from '../api/fetchKitchenDisplay';
import { AuthProvider } from '../context/AuthContext';
import { saveStoredAuthSession } from '../lib/authStorage';
import { FrontOfHouse } from './FrontOfHouse';
import { getDisplay, Launcher } from './Launcher';
import { Settings, defaults, inWindow, useManagedScreen } from './displaySettings';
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
                reviews: [{ author: 'Guest', rating: 5, text: 'Lovely food' }],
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

  it('shows closed cheque counts and prioritises overdue pickups when configured', async () => {
    const data = await load();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        Response.json(
          url.endsWith('performance')
            ? { today: { cheques: 12, covers: 37 }, previous: { cheques: 8, covers: 26 } }
            : { status: 'ok', averageRating: 5, total: 1, reviews: [{ rating: 5, text: 'Great' }] }
        )
      )
    );
    vi.setSystemTime(Math.floor(now / 24000) * 24000);
    await act(async () => {
      render(
        <AuthProvider>
          <Settings.Provider value={{ ...defaults, adaptive: true, target: 80 }}>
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
    expect(screen.getByText('Goal 80', { exact: false })).toBeInTheDocument();
    expect(screen.getByText('Needs attention')).toBeInTheDocument();
    expect(screen.getByText('37')).toBeInTheDocument();
    expect(screen.queryByText('Google reviews')).not.toBeInTheDocument();
    expect(screen.queryByText(/spend|revenue|£/i)).not.toBeInTheDocument();
  });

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
        <FrontOfHouse display="orders" data={current} error={null} lastSuccessfulFetchAt={at(0)} />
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
    expect(summary.categories).toContainEqual(['Wine', 4]);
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
    expect(screen.getByText('Arriving covers')).toBeInTheDocument();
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
    expect(screen.getAllByText('Bookings unavailable')).toHaveLength(2);
    expect(screen.getByText('Wine')).toBeInTheDocument();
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
