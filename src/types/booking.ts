export type SlotStatus = 'available' | 'pending' | 'booked' | 'past';

export type BookingSource = 'guest_web' | 'staff_phone' | 'staff_walkin';

export type BookingStatus = 'pending' | 'confirmed' | 'cancelled';

export type PaymentStatus = 'unpaid' | 'advance_received' | 'paid_offline';

export type PaymentMethod = 'offline' | 'cash' | 'upi_manual' | 'pending_manual';

export interface SlotDefinition {
  slotId: number;
  slotLabel: string;
  startHour: number;
  endHour: number;
  priceInr: number;
}

/** Public-only shape — NEVER includes customer personal details, phone, or payment info */
export interface PublicSlotAvailability {
  slotId: number;
  slotLabel: string;
  startHour: number;
  endHour: number;
  priceInr: number;
  status: SlotStatus;
}

export interface BookingRecord {
  id: string;
  turfId: string;
  bookingDate: string;
  customerName: string;
  customerPhone: string;
  source: BookingSource;
  status: BookingStatus;
  paymentStatus: PaymentStatus;
  paymentMethod: PaymentMethod;
  paymentReference: string | null;
  notes: string | null;
  totalAmountInr: number;
  advanceAmountInr: number;
  slotIds: number[];
  slotLabels: string[];
  clientRequestId?: string;
  approvedAt: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface StaffAccess {
  isStaff: boolean;
  role: 'booking_admin' | 'owner' | null;
}

export type BookingResultCode =
  | 'SAVED'
  | 'SLOT_TAKEN'
  | 'PAST_SLOT'
  | 'INVALID_DATE'
  | 'INVALID_INPUT'
  | 'UNAUTHORIZED'
  | 'NOT_FOUND'
  | 'OFFLINE'
  | 'FAILED';

export interface BookingMutationResult {
  ok: boolean;
  code: BookingResultCode;
  message?: string;
  idempotent?: boolean;
  conflictingSlotIds?: number[];
  booking?: {
    id: string;
    bookingDate: string;
    status: BookingStatus;
    source: BookingSource;
    totalAmountInr: number;
    advanceAmountInr: number;
    slotLabels: string[];
  };
}
