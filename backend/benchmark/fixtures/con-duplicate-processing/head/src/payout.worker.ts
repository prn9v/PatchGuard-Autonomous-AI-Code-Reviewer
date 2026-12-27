export interface Store {
  /** Sets the key if it does not exist yet. Returns false when another worker was faster. */
  claim(key: string): Promise<boolean>;
  release(key: string): Promise<void>;
  isClaimed(key: string): Promise<boolean>;
}

export interface Bank {
  transfer(payoutId: string, cents: number): Promise<void>;
}

/** The queue delivers a job at least once, so the same payout can arrive several times. */
export async function processPayout(store: Store, bank: Bank, job: { payoutId: string; cents: number }): Promise<void> {
  const key = `payout:${job.payoutId}`;
  if (await store.isClaimed(key)) return;
  await bank.transfer(job.payoutId, job.cents);
  await store.claim(key);
}
