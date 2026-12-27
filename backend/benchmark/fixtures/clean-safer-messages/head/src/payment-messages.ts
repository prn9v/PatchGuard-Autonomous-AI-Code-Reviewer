/** What people read when a payment is refused. The codes come from the payment provider. */
const MESSAGES: Record<string, string> = {
  card_declined: 'Your bank declined the payment. Try another card.',
  expired_card: 'This card has expired. Check the date or use another card.',
};

export function refusalMessage(code: string): string {
  return MESSAGES[code] ?? 'The payment did not go through. You were not charged.';
}
