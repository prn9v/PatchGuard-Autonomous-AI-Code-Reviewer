export interface BookingRequest {
  seats: number;
  email: string;
}

function validateBooking(body: Record<string, unknown>): BookingRequest {
  const { seats, email } = body;
  if (!Number.isInteger(seats) || (seats as number) < 1 || (seats as number) > 8) throw new RangeError('seats');
  if (typeof email !== 'string' || !email.includes('@')) throw new TypeError('email');
  return { seats: seats as number, email };
}

export function book(body: Record<string, unknown>): string {
  const { seats, email } = validateBooking(body);
  return `${seats} seats for ${email}`;
}
