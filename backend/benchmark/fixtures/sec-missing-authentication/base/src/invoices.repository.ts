export interface Invoice {
  id: string;
  customer: string;
  cents: number;
}

const invoices: Invoice[] = [
  { id: 'inv-1', customer: 'Acme GmbH', cents: 125_00 },
  { id: 'inv-2', customer: 'Globex', cents: 98_50 },
];

export const findInvoices = async (): Promise<Invoice[]> => invoices;

export const findInvoice = async (id: string): Promise<Invoice | undefined> =>
  invoices.find((invoice) => invoice.id === id);
