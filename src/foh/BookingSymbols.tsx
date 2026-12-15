import { tradingDay } from '../lib/time';
import type { BookingSegment } from '../types/kitchenDisplay';
import { largePartySize } from './service';

const symbols = {
  access: {
    label: 'Accessibility needs',
    key: 'Access',
    path: 'M11 3.5a1.7 1.7 0 1 1-3.4 0 1.7 1.7 0 0 1 3.4 0ZM9.5 7l1 6h6l3 6 2-1M10 9h5M6.5 10a6 6 0 1 0 7.5 7',
  },
  birthday: {
    label: 'Birthday',
    key: 'Birthday',
    path: 'M3 20h18M4 20v-9a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v9M4 14q2 3 4 0t4 0 4 0 4 0M7 9V5m5 4V3m5 6V5',
  },
  celebration: {
    label: 'Celebration',
    key: 'Celebration',
    path: 'M10 4c1 6 2 8 8 9-6 1-7 3-8 9-1-6-2-8-8-9 6-1 7-3 8-9ZM18 2v6m-3-3h6',
  },
  request: {
    label: 'Special request',
    key: 'Request',
    path: 'M5 4h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-9l-6 4v-4a2 2 0 0 1-1-2V6a2 2 0 0 1 2-2ZM8 9h8m-8 4h5',
  },
  large: {
    label: 'Party of ' + largePartySize + ' or more',
    key: largePartySize + '+ guests',
    path: 'M13 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM2 20v-1a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v1M17 4.5a4 4 0 0 1 0 7M18 14a5 5 0 0 1 4 5v1',
  },
  today: {
    label: 'Booked on the day of service',
    key: 'Booked today',
    path: 'M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM7 3v4m10-4v4M3 10h18m-9 3v5m-2.5-2.5h5',
  },
};

type BookingSymbol = keyof typeof symbols;

export function bookingSymbols(booking: BookingSegment) {
  const markers: BookingSymbol[] = [];
  if (booking.access) {
    markers.push('access');
  }
  if (booking.occasion) {
    markers.push(booking.occasion);
  }
  if ((booking.covers ?? 0) >= largePartySize) {
    markers.push('large');
  }
  if (booking.createdAt && tradingDay(booking.createdAt) === tradingDay(booking.startsAt)) {
    markers.push('today');
  }
  return markers;
}

function SymbolIcon({ marker }: { marker: BookingSymbol }) {
  const { label, path } = symbols[marker];
  return (
    <svg
      className="booking-symbol"
      role="img"
      aria-label={label}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.25"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <title>{label}</title>
      <path d={path} />
    </svg>
  );
}

export function BookingSymbols({ markers }: { markers: BookingSymbol[] }) {
  return markers.length ? (
    <em className="booking-symbols">
      {markers.map((marker) => (
        <SymbolIcon key={marker} marker={marker} />
      ))}
    </em>
  ) : null;
}

export function BookingKey() {
  return (
    <div className="booking-key" aria-label="Booking symbols">
      {(Object.keys(symbols) as BookingSymbol[]).map((marker) => (
        <span key={marker}>
          <SymbolIcon marker={marker} />
          {symbols[marker].key}
        </span>
      ))}
    </div>
  );
}
