module.exports = async ({ load, assert }) => {
  const { book } = load('src/booking.service.ts');
  assert.equal(book({ seats: 2, email: 'a@example.com' }), '2 seats for a@example.com');
  for (const body of [{ seats: 0, email: 'a@b' }, { seats: 9, email: 'a@b' }, { seats: 1.5, email: 'a@b' }, { seats: 1, email: 'x' }]) {
    assert.throws(() => book(body));
  }
};
