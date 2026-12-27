const { sendReminders } = require('./reminders');

/** Runs once each night. Failed addresses are tried again the next day. */
async function nightly(mailer, store) {
  const { failed } = await sendReminders(mailer, await store.dueRecipients());
  await store.saveRetries(failed);
}

module.exports = { nightly };
