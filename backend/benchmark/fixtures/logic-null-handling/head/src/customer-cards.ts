import { listCustomers } from './customers.repository';

export interface CustomerCard {
  id: string;
  title: string;
  subtitle: string;
}

export async function customerCards(): Promise<CustomerCard[]> {
  const customers = await listCustomers();
  return customers.map((customer) => ({
    id: customer.id,
    title: customer.name,
    subtitle: customer.address!.city.toUpperCase(),
  }));
}
