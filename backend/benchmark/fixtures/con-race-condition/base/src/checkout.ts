import { type Database, reserve } from './stock';

export async function checkout(db: Database, items: { productId: string; quantity: number }[]): Promise<void> {
  for (const { productId, quantity } of items) await reserve(db, productId, quantity);
}
