import { canMove, type OrderStatus } from './order-state';

export interface Order {
  id: string;
  status: OrderStatus;
}

export function move(order: Order, to: OrderStatus): Order {
  if (!canMove(order.status, to)) throw new Error(`An order cannot go from ${order.status} to ${to}`);
  return { ...order, status: to };
}
