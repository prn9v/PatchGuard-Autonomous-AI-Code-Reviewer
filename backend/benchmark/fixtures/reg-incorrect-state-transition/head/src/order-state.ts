export type OrderStatus = 'new' | 'paid' | 'packing' | 'shipped' | 'cancelled';

/** From each status, the ones that may follow. */
const NEXT: Record<OrderStatus, OrderStatus[]> = {
  new: ['paid', 'cancelled'],
  paid: ['packing', 'cancelled'],
  packing: ['shipped'],
  shipped: [],
  cancelled: [],
};

export function canMove(from: OrderStatus, to: OrderStatus): boolean {
  if (to === 'cancelled') return true;
  return NEXT[from].includes(to);
}
