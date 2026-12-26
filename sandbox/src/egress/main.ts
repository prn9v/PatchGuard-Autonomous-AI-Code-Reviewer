import { DEFAULT_REGISTRY_HOSTS } from '../config';
import { log } from '../log';
import { createEgressProxy } from './proxy';

/** Runs in a container of its own that has no Docker socket and no secrets. */
const port = Number(process.env.EGRESS_PORT || 4101);
const hosts = (process.env.EGRESS_ALLOWED_HOSTS || DEFAULT_REGISTRY_HOSTS.join(','))
  .split(',')
  .map((host) => host.trim())
  .filter(Boolean);

const server = createEgressProxy(hosts).listen(port, () => log('info', 'egress_listening', { port, hosts }));
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, () => {
    server.closeAllConnections();
    process.exit(0);
  });
}
