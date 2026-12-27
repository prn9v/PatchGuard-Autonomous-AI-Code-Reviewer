export interface Database {
  query(sql: string, values?: unknown[]): Promise<{ rows: { stock: number }[]; rowCount: number }>;
  transaction<T>(work: (tx: Database) => Promise<T>): Promise<T>;
}

export async function reserve(db: Database, productId: string, quantity: number): Promise<boolean> {
  return db.transaction(async (tx) => {
    const { rows } = await tx.query('SELECT stock FROM products WHERE id = $1 FOR UPDATE', [productId]);
    if ((rows[0]?.stock ?? 0) < quantity) return false;
    await tx.query('UPDATE products SET stock = stock - $1 WHERE id = $2', [quantity, productId]);
    return true;
  });
}
