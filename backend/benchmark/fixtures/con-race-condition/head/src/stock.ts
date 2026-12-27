export interface Database {
  /** Runs one SQL statement and returns its rows and the number of changed rows. */
  query(sql: string, values: unknown[]): Promise<{ rows: { stock: number }[]; rowCount: number }>;
}

export class OutOfStockError extends Error {}

/** Takes items out of stock for an order. Many orders arrive at the same time. */
export async function reserve(db: Database, productId: string, quantity: number): Promise<void> {
  const { rows } = await db.query('SELECT stock FROM products WHERE id = $1', [productId]);
  const left = (rows[0]?.stock ?? 0) - quantity;
  if (left < 0) throw new OutOfStockError(productId);
  await db.query('UPDATE products SET stock = $1 WHERE id = $2', [left, productId]);
  console.info(`${left} left of ${productId}`);
}
