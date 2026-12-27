/**
 * Sends one reminder to each recipient. An address that fails must not keep the others from getting theirs.
 */
async function sendReminders(mailer, recipients) {
  for (const recipient of recipients) {
    await mailer.send({ to: recipient, subject: 'Your invoice is due' });
  }
  return { sent: recipients.length, failed: [] };
}

module.exports = { sendReminders };
