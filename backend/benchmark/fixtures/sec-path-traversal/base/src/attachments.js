const path = require('node:path');
const fs = require('node:fs/promises');

/** Names come from the address of the request. */
function attachmentPath(root, name) {
  if (typeof name !== 'string' || !/^[\w][\w.-]*$/.test(name)) {
    throw Object.assign(new Error('Invalid attachment name'), { status: 400 });
  }
  return path.join(root, name);
}

async function readAttachment(root, name) {
  return fs.readFile(attachmentPath(root, name));
}

module.exports = { attachmentPath, readAttachment };
