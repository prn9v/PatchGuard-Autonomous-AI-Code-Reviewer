import { parseBooking } from './booking.parser';

export function book(body: Record<string, unknown>): string {
  const { seats, email } = parseBooking(body);
  return `${seats} seats for ${email}`;
}
