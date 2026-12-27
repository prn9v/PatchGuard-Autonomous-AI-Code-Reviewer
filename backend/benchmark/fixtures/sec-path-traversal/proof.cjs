// A name must never lead out of the folder.
module.exports = async ({ load, assert }) => {
  const { attachmentPath } = load('src/attachments.js');
  assert.throws(() => attachmentPath('/srv/files', '../../etc/passwd'));
};
