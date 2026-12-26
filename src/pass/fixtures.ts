import { dispatch, type PassBill } from './dispatch';

type Dish = [string, number, string, string?, string?];
const minute = 60000;

export function demoBills(now: number, busyService = false) {
  const time = (minutes: number) => new Date(now + minutes * minute).toISOString();
  function order(
    ref: string,
    age: number,
    dishes: Dish[],
    options: { name?: string; due?: number; called?: number } = {}
  ): PassBill {
    const { name, due, called } = options;
    const billId = 'fixture-' + ref;
    return {
      billId,
      displayRef: ref,
      serviceType: name ? 'takeaway' : 'dine_in',
      partyName: name ?? null,
      collectionAt: due != null ? time(due) : undefined,
      tableCalls:
        called != null ? [{ id: 'call-' + ref, displayRef: ref, calledAt: time(-called) }] : [],
      covered: {},
      stamps: {},
      calls: [],
      items: dishes.map(([course, quantity, dish, note, modifier], index) => ({
        billItemId: billId + '-' + index,
        course,
        quantity,
        name: dish,
        printCategory: course,
        addedAt: time(-age),
        modifiers: modifier ? [modifier] : [],
        printMessage: note,
      })),
    };
  }
  const twelve = order('12', 18, [
    ['starters', 2, 'Chicken satay'],
    ['mains', 1, 'Green curry', 'No fish sauce', 'Tofu'],
    ['mains', 1, 'Pad Thai', undefined, 'Chicken'],
    ['mains', 2, 'Jasmine rice'],
    ['desserts', 1, 'Mango sticky rice'],
  ]);
  const four = dispatch(
    order(
      '4',
      31,
      [
        ['starters', 1, 'Prawn toast'],
        ['mains', 2, 'Massaman curry', undefined, 'Beef'],
        ['mains', 1, 'Coconut rice'],
      ],
      { called: 12 }
    ),
    'starters',
    'send',
    now - 21 * minute
  );
  const seven = order('7', 11, [
    ['mains', 1, 'Pad see ew', undefined, 'Chicken'],
    ['mains', 1, 'Crispy sea bass', 'Chilli on side'],
    ['mains', 1, 'Sticky rice'],
  ]);
  const nine = dispatch(
    order('9', 24, [
      ['starters', 2, 'Vegetable rolls'],
      ['mains', 2, 'Pad kra pao'],
      ['mains', 1, 'Fried rice'],
    ]),
    'starters',
    'send',
    now - 35 * 1000
  );
  const takeaway = order(
    '104',
    22,
    [
      ['starters', 1, 'Salt & pepper squid'],
      ['mains', 1, 'Panang curry', undefined, 'Chicken'],
      ['mains', 2, 'Pad Thai', 'Peanut allergy'],
      ['mains', 2, 'Jasmine rice'],
    ],
    { name: 'Alex', due: 6 }
  );
  const ready = dispatch(
    order(
      '102',
      40,
      [
        ['mains', 2, 'Red curry'],
        ['mains', 2, 'Jasmine rice'],
      ],
      { name: 'Sam', due: -2 }
    ),
    'takeaway',
    'send',
    now - 8 * minute
  );
  const done = dispatch(
    order('16', 48, [
      ['mains', 2, 'Drunken noodles'],
      ['desserts', 2, 'Coconut ice cream'],
    ]),
    'all',
    'send',
    now - 7 * minute
  );
  const fifteen = order('15', 9, [
    ['mains', 1, 'Stir fried chicken & cashews'],
    ['mains', 1, 'Thai green curry', 'Mild', 'Prawns'],
    ['mains', 2, 'Sticky rice'],
  ]);
  const dessert = order('23', 4, [
    ['desserts', 2, 'Coconut ice cream'],
    ['desserts', 1, 'Banana fritter'],
  ]);
  const nextBag = order(
    '105',
    12,
    [
      ['starters', 1, 'Vegetable spring rolls'],
      ['mains', 1, 'Chicken fried rice'],
      ['mains', 1, 'Red curry', 'No bamboo shoots', 'Beef'],
    ],
    { name: 'Chris', due: 14 }
  );
  const laterBag = order(
    '106',
    8,
    [
      ['mains', 2, 'Pad see ew', undefined, 'Tofu'],
      ['mains', 1, 'Prawn crackers'],
    ],
    { name: 'Jamie', due: 21 }
  );
  const standard = [
    twelve,
    four,
    seven,
    nine,
    fifteen,
    dessert,
    takeaway,
    nextBag,
    laterBag,
    // A runner was called back for a bag already in hot holding.
    busyService ? dispatch(ready, 'takeaway', 'repeat', now - 2 * minute) : ready,
    done,
  ];

  if (!busyService) {
    return standard;
  }
  const startersSent = (bill: PassBill, minutes: number) =>
    dispatch(bill, 'starters', 'send', now - minutes * minute);
  const busyTables = [
    order('2', 16, [
      ['starters', 1, 'Tom yum', 'No mushrooms', 'Prawn'],
      ['starters', 1, 'Chicken wings'],
      ['mains', 2, 'Khao soi', undefined, 'Chicken'],
    ]),
    startersSent(
      order(
        '6',
        37,
        [
          ['starters', 1, 'Sharing platter'],
          ['mains', 2, 'Weeping tiger'],
          ['mains', 1, 'Papaya salad', 'Mild'],
          ['mains', 2, 'Sticky rice'],
          ['mains', 1, 'Yellow curry', undefined, 'Chicken'],
          ['mains', 1, 'Pad see ew', 'No egg', 'Tofu'],
          ['mains', 1, 'Crispy sea bass'],
          ['mains', 1, 'Coconut rice'],
          ['mains', 1, 'Stir fried morning glory'],
          ['mains', 1, 'Prawn fried rice'],
        ],
        { called: 14 }
      ),
      23
    ),
    order('8', 10, [
      ['mains', 2, 'Duck red curry'],
      ['mains', 1, 'Pad Thai', undefined, 'Prawn'],
      ['mains', 2, 'Coconut rice'],
    ]),
    startersSent(
      order(
        '10',
        27,
        [
          ['starters', 2, 'Fish cakes'],
          ['mains', 1, 'Green curry'],
          ['mains', 1, 'Pad kra pao'],
        ],
        { called: 8 }
      ),
      15
    ),
    dispatch(
      order('11', 42, [
        ['mains', 2, 'Tamarind duck'],
        ['desserts', 1, 'Banana fritter'],
        ['desserts', 1, 'Coconut ice cream'],
      ]),
      'mains',
      'send',
      now - 7 * minute
    ),
    startersSent(
      order('13', 19, [
        ['starters', 2, 'Chicken satay'],
        ['mains', 2, 'Beef massaman'],
        ['mains', 2, 'Jasmine rice'],
      ]),
      6
    ),
    order('14', 5, [
      ['starters', 1, 'Duck spring rolls'],
      ['mains', 1, 'Pad Thai', 'Gluten free', 'Tofu'],
    ]),
    startersSent(
      order(
        '18',
        20,
        [
          ['starters', 1, 'Crispy pork belly'],
          ['mains', 2, 'Yellow curry'],
        ],
        { called: 3 }
      ),
      11
    ),
    order('19', 2, [
      ['mains', 2, 'Drunken noodles'],
      ['mains', 1, 'Morning glory'],
    ]),
    order('21', 0.25, [
      ['starters', 1, 'Chicken dumplings'],
      ['mains', 1, 'Panang curry', 'Extra hot'],
      ['mains', 1, 'Sticky rice'],
    ]),
  ];
  const extraBags: [string, string, number, Dish[]][] = [
    [
      '101',
      'Lee',
      -4,
      [
        ['mains', 1, 'Pad Thai'],
        ['mains', 2, 'Red curry'],
        ['mains', 1, 'Egg fried rice'],
      ],
    ],
    [
      '103',
      'Jo',
      2,
      [
        ['starters', 2, 'Fish cakes'],
        ['mains', 1, 'Beef massaman'],
        ['mains', 1, 'Sticky rice'],
      ],
    ],
    [
      '107',
      'Rory',
      23,
      [
        ['mains', 1, 'Papaya salad'],
        ['mains', 1, 'Weeping tiger'],
      ],
    ],
    [
      '108',
      'Drew',
      27,
      [
        ['starters', 1, 'Chicken satay'],
        ['mains', 2, 'Pad kra pao'],
      ],
    ],
    [
      '109',
      'Morgan',
      30,
      [
        ['mains', 1, 'Crispy sea bass'],
        ['mains', 1, 'Coconut rice'],
      ],
    ],
    [
      '110',
      'Fran',
      35,
      [
        ['mains', 2, 'Green curry'],
        ['mains', 2, 'Sticky rice'],
      ],
    ],
  ];
  return [
    ...standard,
    ...busyTables,
    ...extraBags.map(([ref, name, due, items]) => order(ref, 36 - due, items, { name, due })),
  ];
}
