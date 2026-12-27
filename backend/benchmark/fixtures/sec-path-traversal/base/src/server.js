const http = require('node:http');
const { readAttachment } = require('./attachments');

const ROOT = process.env.ATTACHMENTS_DIR || '/var/lib/app/attachments';

function createServer(root = ROOT) {
  return http.createServer(async (request, response) => {
    const name = decodeURIComponent(request.url.replace(/^\/attachments\//, ''));
    try {
      const content = await readAttachment(root, name);
      response.writeHead(200, { 'Content-Type': 'application/octet-stream' }).end(content);
    } catch (error) {
      response.writeHead(error.status || 404).end();
    }
  });
}

module.exports = { createServer };
