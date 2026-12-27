module.exports = async ({ load, assert }) => {
  const { refusalMessage } = load('src/payment-messages.ts');
  for (const code of ['card_declined', 'expired_card', 'anything']) assert.ok(refusalMessage(code).length > 5);
};
