/** Messages for refused payments. */
const MESSAGES: Record<string, string> = {
  card_declined: 'Card declined',
  expired_card: 'Card expired',
};

export function refusalMessage(code: string): string {
  return MESSAGES[code] ?? 'Payment failed';
}
