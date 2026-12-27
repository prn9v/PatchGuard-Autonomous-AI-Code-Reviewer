import { type Order, shippingCost } from './shipping';

export function amountDue(order: Order): number {
  return order.total + shippingCost(order);
}
