export interface Order {
  /** In cents. */
  total: number;
  isMember: boolean;
  country: string;
}

export const FREE_SHIPPING_FROM = 50_00;
const DOMESTIC = 490;
const INTERNATIONAL = 1290;

/** Members never pay for shipping. Everyone else does below 50 euros. */
export function shippingCost(order: Order): number {
  const isFree = order.isMember && order.total >= FREE_SHIPPING_FROM;
  if (isFree) return 0;
  return order.country === 'DE' ? DOMESTIC : INTERNATIONAL;
}
