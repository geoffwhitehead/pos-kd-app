import { useEffect, useState } from 'react';
import { normalizeKitchenDisplayResponse } from '../api/fetchKitchenDisplay';
import { FrontOfHouse } from './FrontOfHouse';
import { getDisplay, Launcher, displays } from './Launcher';
import { minute } from './service';
import { DemoFeeds } from './useDisplayFeed';

type Payload = Parameters<typeof normalizeKitchenDisplayResponse>[0];
type Order = Payload['activeOrders']['inHouse'][number];
export const saturday = Date.parse('2026-12-12T19:15:00Z');
const at = (offset: number) => new Date(saturday + offset * minute).toISOString();
const names = [
  'Bennett',
  'Cole',
  'Evans',
  'Baker',
  'Lee',
  'Turner',
  'Khan',
  'Davis',
  'Ward',
  'Patel',
  'Green',
  'Scott',
  'Clark',
  'Shah',
  'Brown',
  'King',
  'Wood',
  'Hill',
  'Bell',
  'Murphy',
  'Bailey',
  'Cooper',
  'Jones',
];

function item(group: string, quantity: number, offset: number, bar = false) {
  const printer = bar ? 'Bar' : 'Kitchen';
  return {
    id: group + offset,
    name: group,
    groupLabel: group,
    quantity,
    addedAt: at(offset),
    modifiers: [],
    printerGroup: { id: printer, name: printer },
  };
}

function takeawayItem(dish: string, quantity: number, added: number) {
  const categories = ['Starters', 'Mains', 'Sides'];
  const displayOrder = /satay|rolls|soup|crackers|skewers|squid|tempura|toast|fish cakes/i.test(
    dish
  )
    ? 0
    : /^(Jasmine|Coconut|Sticky|Egg fried) rice$/i.test(dish)
      ? 2
      : 1;
  const name = categories[displayOrder];
  return {
    ...item(dish, quantity, added),
    printCategory: { id: name, shortName: name, name, displayOrder },
    groupLabel: name,
    modifiers: dish === 'Crispy duck' ? ['Extra sauce'] : [],
    printMessage: dish === 'Tofu green curry' ? 'Mild please' : undefined,
  };
}

export function demoBoard(elapsed: number) {
  const now = saturday + elapsed;
  const tables = names.map((_, index) => ({
    tableRef: String(index + 1),
    floor: index < 12 ? 'Ground floor' : 'Upstairs',
    seats: [4, 2, 4, 6][index % 4],
    enabled: index !== 22,
  }));
  const boardRows: Payload['boardRows'] = [];
  const inHouse: Order[] = [];
  function reserve(ref: number, start: number, duration: number, seated = false) {
    const joined = ref === 5 && seated;
    const tableRef = String(ref);
    const bookingKey = (seated ? 'seated-' : 'due-') + ref;
    const covers = joined ? 6 : tables[ref - 1].seats;
    boardRows.push({
      bookingKey,
      tableRef,
      tableRefs: joined ? ['5', '6'] : [tableRef],
      reservationName: names[(ref + (seated ? 0 : 9) - 1) % names.length],
      covers,
      bookingTime: at(start),
      departureTime: at(start + duration),
      state: 'booked',
      seated,
      seatedAt: seated ? at(start) : undefined,
      hasOpenBill: seated && ref !== 17,
      access: ref === 2 || ref === 21,
      occasion: ref === 5 ? 'birthday' : ref === 12 ? 'celebration' : undefined,
      createdAt: ref === 20 ? at(-3) : at(-1440),
    });
    return { bookingKey, covers, tableRef };
  }
  for (const [ref, start] of [
    [1, -80],
    [2, -18],
    [3, -36],
    [4, -42],
    [5, -60],
    [7, -12],
    [8, -78],
    [9, -30],
    [10, -10],
    [12, -58],
    [13, -48],
    [14, -24],
    [15, -52],
    [16, -40],
    [17, -7],
    [18, -27],
  ]) {
    const { bookingKey, covers, tableRef } = reserve(ref, start, 90, true);
    if (ref === 17) {
      continue;
    }
    const items =
      ref === 10 ? [] : [item(ref % 3 ? 'Drinks' : 'Cocktails', covers, start + 2, true)];
    if (start <= -24 || ref === 10) {
      if (ref % 3 !== 1) {
        items.push(item('Starters', covers, start + 8));
      }
      items.push(item(ref % 2 ? 'Curries' : 'Noodles', covers, start + 8));
    }
    if (ref === 8 || ref === 1) {
      items.push(item('Desserts', 2, -7), item('Drinks', 2, -18, true));
    }
    if (ref === 7 && elapsed >= 12000) {
      items.push(item('Curries', 4, 0.2));
    }
    const call = start <= -45 ? start + 34 : ref === 3 && elapsed >= 24000 ? 0.4 : null;
    inHouse.push({
      billId: 'dine-' + ref,
      billRef: tableRef,
      displayRef: tableRef,
      serviceType: 'dine_in',
      bookingKey,
      billCreatedAt: at(start + 1),
      updatedAt: at(0),
      hasOpenBill: true,
      items,
      billCallLogs:
        call === null ? [] : [{ id: 'call-' + ref, createdAt: at(call), printMessage: null }],
    });
  }
  for (const [ref, start] of [
    [1, 15],
    [8, 15],
    [11, -10],
    [19, 5],
    [20, 10],
    [21, 20],
    [12, 35],
    [5, 45],
    [6, 45],
    [9, 60],
    [13, 65],
    [16, 70],
    [3, 75],
    [4, 85],
    [18, 90],
    [15, 105],
  ]) {
    if (ref === 21 && elapsed >= 36000) {
      continue;
    }
    reserve(ref, ref === 19 && elapsed >= 48000 ? 25 : start, 90);
  }
  if (elapsed >= 60000) {
    reserve(22, 30, 90);
  }
  const pickups: [string, number | null, [string, number][]][] = [
    [
      'Jamie',
      -4,
      [
        ['Chicken satay', 2],
        ['Beef massaman', 1],
        ['Jasmine rice', 2],
      ],
    ],
    [
      'Sam',
      5,
      [
        ['Prawn pad Thai', 1],
        ['Chicken green curry', 1],
        ['Coconut rice', 1],
        ['Spring rolls', 1],
      ],
    ],
    [
      'Alex',
      10,
      [
        ['Tom yum soup', 2],
        ['Crispy duck', 1],
      ],
    ],
    [
      'Robin',
      20,
      [
        ['Prawn crackers', 1],
        ['Pork skewers', 2],
        ['Chicken pad Thai', 2],
        ['Beef red curry', 1],
        ['Jasmine rice', 1],
        ['Salt and pepper squid', 1],
      ],
    ],
    [
      'Lou',
      35,
      [
        ['Tofu green curry', 1],
        ['Sticky rice', 1],
        ['Vegetable tempura', 1],
      ],
    ],
    [
      'Charlie',
      null,
      [
        ['Chicken fried rice', 2],
        ['Prawn toast', 1],
      ],
    ],
    [
      'Jo',
      25,
      [
        ['Cashew chicken', 1],
        ['Egg fried rice', 1],
      ],
    ],
    [
      'Jess',
      30,
      [
        ['Pork pad kra pao', 2],
        ['Prawn crackers', 1],
      ],
    ],
    [
      'Matt',
      35,
      [
        ['Duck red curry', 1],
        ['Jasmine rice', 2],
        ['Thai fish cakes', 1],
      ],
    ],
    [
      'Taylor',
      40,
      [
        ['Chicken panang', 2],
        ['Jasmine rice', 2],
      ],
    ],
    [
      'Kim',
      45,
      [
        ['Vegetable spring rolls', 1],
        ['Tofu pad Thai', 1],
      ],
    ],
    [
      'Lee',
      50,
      [
        ['Chicken satay', 1],
        ['Prawn fried rice', 2],
      ],
    ],
  ];
  const openCount = elapsed >= 48000 ? 12 : elapsed >= 24000 ? 9 : 6;
  const takeaway: Order[] = pickups.slice(0, openCount).map(([name, collection, dishes], index) => {
    const opened = Math.min(0, -25 + index * 4);
    const added = Math.max(opened, -8);
    return {
      billId: 'pickup-' + index,
      billRef: String(205 + index),
      displayRef: String(205 + index),
      takeawayName: name,
      serviceType: 'takeaway',
      billCreatedAt: at(opened),
      updatedAt: at(added),
      hasOpenBill: true,
      collectionAt: collection === null ? undefined : at(collection),
      items: dishes.map(([dish, quantity]) => takeawayItem(dish, quantity, added)),
    };
  });
  if (elapsed >= 96000) {
    takeaway.splice(0, elapsed >= 108000 ? takeaway.length : 3);
  }
  return normalizeKitchenDisplayResponse(
    {
      source: 'diary',
      warnings: [],
      tables,
      boardRows,
      cancelledKeys: elapsed >= 36000 ? ['due-21'] : [],
      freshness: { bookingsLastSuccessAt: at(0), redisBacked: true },
      plannedSlots: [
        { tableRefs: ['22'], covers: 2, startsAt: at(125), endsAt: at(195), needsReview: false },
      ],
      activeOrders: { inHouse, takeaway },
    },
    true,
    now
  );
}

export default function Demo() {
  const mode = getDisplay(window.location.pathname.replace('/foh/demo', '/foh'));
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    document.title = 'Demo · ' + (mode && mode !== 'launcher' ? displays[mode] : 'Front of house');
    if (!mode || mode === 'launcher') {
      return;
    }
    const start = Date.now();
    const interval = window.setInterval(() => setElapsed(Date.now() - start), 3000);
    return () => window.clearInterval(interval);
  }, [mode]);
  if (!mode || mode === 'launcher') {
    return <Launcher demo />;
  }
  const tick = elapsed % (2 * minute);
  const data = demoBoard(tick);
  return (
    <DemoFeeds.Provider
      value={{
        reviews: {
          status: 'ok',
          averageRating: 4.8,
          total: 150,
          reviews: [
            {
              author: 'Sample review',
              createdAt: at(-45),
              rating: 5,
              text: 'The team made our birthday dinner feel special. Loved the green curry.',
            },
            {
              author: 'Morgan',
              createdAt: at(-165),
              rating: 5,
              text: 'A warm welcome on a busy Saturday. We will be back for the mango sticky rice.',
            },
            {
              author: 'Jo',
              rating: 4,
              createdAt: at(-1250),
              text: 'Lovely food. The team helped us choose the right spice level.',
            },
            { author: null, rating: 5, createdAt: at(-1460), text: '' },
            {
              author: 'Chris',
              rating: 4,
              createdAt: at(-1500),
              text: 'We had a table upstairs. The starters came quickly and the kids loved the satay.',
            },
            {
              author: 'Taylor',
              rating: 5,
              createdAt: at(-1970),
              text: 'Delicious pad Thai and the takeaway was ready on time.',
            },
            {
              author: 'Ashley',
              rating: 5,
              createdAt: at(-3020),
              text: 'Thanks to everyone who looked after us on our anniversary.',
            },
            {
              author: 'Drew',
              rating: 4,
              createdAt: at(-3660),
              text: 'Busy at lunch but we were seated straight away. Lovely green curry.',
            },
            { author: 'Pat', rating: 5, createdAt: at(-4280), text: 'Excellent service.' },
          ],
        },
        'collection-recommendation': {
          status: 'recommended',
          recommendedAt: at(40),
          generatedAt: data.generatedAt,
        },
      }}
    >
      <FrontOfHouse
        key={Math.floor(elapsed / (2 * minute))}
        display={mode}
        data={data}
        error={null}
        lastSuccessfulFetchAt={data.generatedAt}
        demoTime={saturday + tick}
      />
    </DemoFeeds.Provider>
  );
}
