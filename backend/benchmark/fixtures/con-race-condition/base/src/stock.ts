export interface Database {
  /** Runs one SQL statement and returns its rows and the number of changed rows. */
  query(sql: string, values: unknown[]): Promise<{ rows: { stock: number }[]; rowCount: number }>;
}

export class OutOfStockError extends Error {}

/** Takes items out of stock for an order. Many orders arrive at the same time. */
export async function reserve(db: Database, productId: string, quantity: number): Promise<void> {
  const { rowCount } = await db.query(
    'UPDATE products SET stock = stock - $1 WHERE id = $2 AND stock >= $1',
    [quantity, productId],
  );
  if (rowCount === 0) throw new OutOfStockError(productId);
}
