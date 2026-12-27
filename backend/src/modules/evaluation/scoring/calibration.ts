interface Pair {
  a: { title: string; description: string };
  b: { title: string; description: string };
  same: boolean;
}

const raceOnStock = {
  title: 'Two orders can sell the same item',
  description: 'The stock is read and written in separate statements without a lock, so concurrent reservations oversell.',
};
const nullAddress = {
  title: 'The list crashes for customers without an address',
  description: 'address can be null, but it is read with a non-null assertion, which throws a TypeError.',
};
const missingOwner = {
  title: 'Any signed-in user can delete any document',
  description: 'DELETE /documents/:id does not check the owner, so a member can delete documents of others.',
};
const traversal = {
  title: 'Path traversal in attachment names',
  description: 'Names such as ../../etc/passwd are accepted, so any file that the process can read can be downloaded.',
};
const percent = {
  title: 'The discount is used as a fraction, but it is a percentage',
  description: 'discount_for returns 15 for 15 %, and 1 - 15 makes the line total negative.',
};

/**
 * Pairs that a person labelled. The hard cases matter most: the same bug in
 * other words, and another problem at the same place.
 */
export const CALIBRATION: Pair[] = [
  { a: raceOnStock, b: { title: 'Check-then-act on inventory', description: 'Between SELECT and UPDATE another checkout may change the row, and its change is overwritten.' }, same: true },
  { a: raceOnStock, b: { title: 'Missing index on products.id', description: 'The SELECT on the products table can be slow for many rows.' }, same: false },
  { a: raceOnStock, b: { title: 'A negative quantity increases the stock', description: 'reserve does not check that quantity is positive, so -1 adds an item.' }, same: false },
  { a: nullAddress, b: { title: 'Leads break the overview', description: 'New customers have no address yet. Reading city of null throws, and the whole request fails.' }, same: true },
  { a: nullAddress, b: { title: 'City names are upper-cased incorrectly', description: 'toUpperCase ignores the locale, so Turkish city names are shown wrong.' }, same: false },
  { a: missingOwner, b: { title: 'IDOR in the delete route', description: 'The handler removes whatever id is in the address without calling mayEdit first.' }, same: true },
  { a: missingOwner, b: { title: 'Deleting is not logged', description: 'The new route does not write an audit entry when a document is removed.' }, same: false },
  { a: traversal, b: { title: 'Files outside of the folder can be read', description: 'path.join resolves dot segments of the name, and nothing checks where the result points.' }, same: true },
  { a: traversal, b: { title: 'Large attachments fill the memory', description: 'readFile loads the complete file before it is sent.' }, same: false },
  { a: percent, b: { title: 'Invoices become negative', description: 'The rate is not divided by 100 before it is subtracted from one.' }, same: true },
  { a: percent, b: { title: 'Rounding per line changes the total', description: 'Rounding each line instead of the sum can differ from the old total by some cents.' }, same: false },
  { a: percent, b: { title: 'Possible problem with discounts', description: 'The discount logic changed and should be reviewed carefully.' }, same: false },
];
