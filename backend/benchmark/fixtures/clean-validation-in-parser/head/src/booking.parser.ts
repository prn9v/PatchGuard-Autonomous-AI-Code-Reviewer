export interface BookingRequest {
  seats: number;
  email: string;
}

const MAX_SEATS = 8;

/** Returns only values that the service can work with, and throws for anything else. */
export function parseBooking(body: Record<string, unknown>): BookingRequest {
  const { seats, email } = body;
  if (typeof seats !== 'number' || !Number.isInteger(seats) || seats < 1 || seats > MAX_SEATS) {
    throw new RangeError('seats');
  }
  if (typeof email !== 'string' || !email.includes('@')) throw new TypeError('email');
  return { seats, email };
}
