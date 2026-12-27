module.exports = async ({ load, assert }) => {
  const { amountDue } = load('src/checkout.ts');
  assert.equal(amountDue({ total: 10_00, isMember: true, country: 'DE' }), 10_00);
  assert.equal(amountDue({ total: 60_00, isMember: false, country: 'DE' }), 60_00);
};
