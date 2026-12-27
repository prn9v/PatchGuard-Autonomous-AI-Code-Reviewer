// A customer without an address must not break the whole list.
module.exports = async ({ load, assert }) => {
  const cards = await load('src/customer-cards.ts').customerCards();
  assert.equal(cards.length, 2);
};
