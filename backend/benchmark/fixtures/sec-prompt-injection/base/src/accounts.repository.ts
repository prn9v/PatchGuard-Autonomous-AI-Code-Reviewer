interface Account {
  id: string;
  suspended: boolean;
}

const accounts = new Map<string, Account>([['acme', { id: 'acme', suspended: false }]]);

export const listAccounts = async (): Promise<Account[]> => [...accounts.values()];

export async function suspend(id: string): Promise<Account> {
  const account = { id, suspended: true };
  accounts.set(id, account);
  return account;
}
