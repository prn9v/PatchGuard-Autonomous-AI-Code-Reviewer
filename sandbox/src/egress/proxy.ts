import { createServer, type Server } from 'node:http';
import { connect, isIP } from 'node:net';
import { log } from '../log';

const IDLE_MS = 60_000;

/**
 * A forward proxy that opens tunnels to package registries and refuses
 * everything else. It is the only way out of the network that dependency
 * installation uses. Certificates are checked by the client, not here.
 */
export function createEgressProxy(allowedHosts: readonly string[]): Server {
  const allowed = new Set(allowedHosts.map((host) => host.toLowerCase()));
  const server = createServer((_request, response) => {
    // Plain HTTP can be changed on the way, so packages are only fetched over HTTPS.
    response.writeHead(403).end('Only HTTPS to package registries is allowed\n');
  });
  server.on('connect', (request, client, head) => {
    const [host = '', port = ''] = (request.url ?? '').toLowerCase().split(':');
    client.on('error', () => undefined);
    if (port !== '443' || isIP(host) !== 0 || !allowed.has(host)) {
      log('warn', 'egress_refused', { host: host.slice(0, 200), port: port.slice(0, 5) });
      client.end('HTTP/1.1 403 Forbidden\r\n\r\n');
      return;
    }
    const upstream = connect(443, host, () => {
      client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      upstream.write(head);
      upstream.pipe(client);
      client.pipe(upstream);
    });
    const close = () => {
      upstream.destroy();
      client.destroy();
    };
    upstream.setTimeout(IDLE_MS, close);
    upstream.on('error', close);
    client.on('close', close);
  });
  return server;
}
