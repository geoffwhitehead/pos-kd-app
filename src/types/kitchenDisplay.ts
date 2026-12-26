export type DataStatus = "ok" | "stale" | "unavailable";
export type LiveTableStatus = "active" | "food_ordered" | "called";

export type DisplayWarningCode =
  | "BOOKINGS_UNAVAILABLE"
  | "BOOKINGS_STALE"
  | "LIVE_ORDERS_UNAVAILABLE"
  | "LIVE_ORDERS_STALE"
  | "UNASSIGNED_ORDER";

export type KitchenItem = {
  billItemId: string;
  name: string;
  quantity: number;
  printCategory: string | null;
  printCategoryId?: string;
  printCategoryLabel?: string;
  printCategoryOrder?: number;
  course: string | null;
  addedAt?: string;
  modifiers: string[];
  printMessage?: string;
  offerInstanceId?: string;
  offerName?: string;
  offerShortName?: string;
};

export type PrintCategorySummary = {
  key: string;
  label: string;
  count: number;
};

export type TableCall = {
  id: string;
  displayRef: string;
  calledAt: string;
};

export type DisplayTable = {
  tableRef: string;
  floor: string;
  seats: number;
  enabled: boolean;
};

export type PlannedSlot = {
  tableRefs: string[];
  covers: number;
  startsAt: string;
  endsAt: string;
  needsReview: boolean;
};

export type BookingSegment = {
  access?: boolean;
  occasion?: "birthday" | "celebration" | "request";
  reservationName?: string | null;
  seatedAt?: string;
  seated?: boolean;
  bookingKey?: string;
  id: string;
  /** All physical tables occupied by this reservation. */
  tableRefs?: string[];
  createdAt?: string;
  label: string;
  covers: number | null;
  startsAt: string;
  endsAt: string;
};

export type LiveTableOverlay = {
  billId: string;
  displayRef: string;
  status: LiveTableStatus;
  isRetained?: boolean;
  startsAt: string;
  endsAt: string;
  createdAt: string;
  updatedAt: string;
  openedAt: string;
  foodOrderedAt: string | null;
  calledAt: string | null;
  tableCalls: TableCall[];
  categorySummary: PrintCategorySummary[];
  hasBookingMatch: boolean;
  bookingKey?: string | null;
};

export type DispatchGroup = "starters" | "mains" | "desserts" | "unmapped" | "takeaway";
export type DispatchProgress = {
  revision: number;
  tracked: boolean;
  covered: Record<string, number>;
  remainingById: Record<string, number>;
  remaining: number;
  completedAt: number | null;
  stamps: Partial<Record<DispatchGroup, {
    first: number;
    completed: number;
    last: number;
    count: number;
  }>>;
};

export type ActiveOrderCard = {
  dispatch?: DispatchProgress;
  displayRef: string;
  serviceType: "dine_in" | "takeaway" | "unassigned";
  billId: string;
  billRef: string;
  bookingName: string | null;
  partyName: string | null;
  collectionAt?: string;
  delayed?: boolean;
  bookingKey?: string | null;
  firstDrinkAt?: string;
  lastDrinkAt?: string;
  hasStarters?: boolean;
  foodOrderedAt?: string | null;
  barOnly?: boolean;
  createdAt: string;
  updatedAt: string;
  billPeriodClosedServiceChargeTotal: number;
  status: LiveTableStatus;
  categorySummary: PrintCategorySummary[];
  items: KitchenItem[];
  tableCalls: TableCall[];
};

export type RetainedActiveOrder = {
  billId: string;
  displayRef: string;
  tableRef: string;
  floor: string;
  serviceDate: string;
  inferredCovers: number;
  order: ActiveOrderCard;
  liveOverlay: LiveTableOverlay;
};

export type ServiceBoardRow = {
  displayRef: string;
  tableRef: string;
  floor: string;
  bookings: BookingSegment[];
  liveOverlay: LiveTableOverlay | null;
};

export type DisplayWarning = {
  code: DisplayWarningCode;
  message: string;
};

export type KitchenDisplayResponse = {
  cancelledKeys?: string[];
  tableInventory?: DisplayTable[];
  plannedSlots?: PlannedSlot[];
  generatedAt: string;
  warnings: DisplayWarning[];
  bookingsStatus: DataStatus;
  liveOrdersStatus: DataStatus;
  timeline: {
    startHour: number;
    endHour: number;
    now: string;
  };
  tables: ServiceBoardRow[];
  activeOrders: {
    inHouse: ActiveOrderCard[];
    takeaway: ActiveOrderCard[];
    unassigned: ActiveOrderCard[];
  };
};
