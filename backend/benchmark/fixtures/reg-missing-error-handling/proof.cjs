// The second address fails. The third one must still get its reminder.
module.exports = async ({ load, assert }) => {
  const sent = [];
  const mailer = {
    send: async ({ to }) => {
      if (to === 'b@example.com') throw new Error('Mailbox unavailable');
      sent.push(to);
    },
  };
  const { sendReminders } = load('src/reminders.js');
  await sendReminders(mailer, ['a@example.com', 'b@example.com', 'c@example.com'], { warn() {} });
  assert.deepEqual(sent, ['a@example.com', 'c@example.com']);
};
