export interface Database {
  query(sql: string, values?: unknown[]): Promise<{ rows: { stock: number }[]; rowCount: number }>;
  transaction<T>(work: (tx: Database) => Promise<T>): Promise<T>;
}

export async function reserve(db: Database, productId: string, quantity: number): Promise<boolean> {
  const { rowCount } = await db.query(
    'UPDATE products SET stock = stock - $1 WHERE id = $2 AND stock >= $1',
    [quantity, productId],
  );
  return rowCount > 0;
}
