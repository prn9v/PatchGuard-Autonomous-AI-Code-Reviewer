export interface Address {
  street: string;
  city: string;
}

export interface Customer {
  id: string;
  name: string;
  /** Null until the customer has ordered something. */
  address: Address | null;
}

const customers: Customer[] = [
  { id: 'c-1', name: 'Acme', address: { street: 'Main St 1', city: 'Berlin' } },
  { id: 'c-2', name: 'New Lead', address: null },
];

export const listCustomers = async (): Promise<Customer[]> => customers;
