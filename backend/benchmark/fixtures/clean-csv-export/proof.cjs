module.exports = async ({ load, assert, variant }) => {
  if (variant === 'base') return;
  const { toCsv } = load('src/contacts-csv.ts');
  const csv = toCsv([{ name: 'Smith, "Al"', email: 'al@example.com' }, { name: '=1+1', email: 'x@example.com' }]);
  assert.equal(csv, 'name,email\r\n"\'=1+1","x@example.com"\r\n"Smith, ""Al""","al@example.com"\r\n');
};
