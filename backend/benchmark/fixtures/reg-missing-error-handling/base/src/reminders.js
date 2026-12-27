/**
 * Sends one reminder to each recipient. An address that fails must not keep the others from getting theirs.
 */
async function sendReminders(mailer, recipients, log = console) {
  const failed = [];
  for (const recipient of recipients) {
    try {
      await mailer.send({ to: recipient, subject: 'Your invoice is due' });
    } catch (error) {
      log.warn(`Could not send a reminder: ${error.message}`);
      failed.push(recipient);
    }
  }
  return { sent: recipients.length - failed.length, failed };
}

module.exports = { sendReminders };
