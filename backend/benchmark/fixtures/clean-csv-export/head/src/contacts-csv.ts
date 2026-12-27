import { type Contact, sortContacts } from './contacts';

/** Spreadsheets run cells that start with these characters as formulas. */
const FORMULA = /^[=+\-@\t\r]/;

function cell(value: string): string {
  const safe = FORMULA.test(value) ? `'${value}` : value;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function toCsv(contacts: Contact[]): string {
  const rows = sortContacts(contacts).map(({ name, email }) => [name, email].map(cell).join(','));
  return `${['name,email', ...rows].join('\r\n')}\r\n`;
}
