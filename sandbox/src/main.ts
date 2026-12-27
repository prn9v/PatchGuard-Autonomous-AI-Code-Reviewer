import Docker from 'dockerode';
import { readConfig } from './config';
import { removeLeftovers } from './docker/sandbox';
import { errorMessage, log } from './log';
import { RunRegistry } from './run-registry';
import { Runner } from './runner';
import { createServer } from './server';

async function main(): Promise<void> {
  const config = readConfig(process.env);
  const docker = new Docker();
  const runner = new Runner(docker, config);
  const runs = new RunRegistry((request, archive, signal) => runner.run(request, archive, signal), config.concurrentRuns);

  const removed = await removeLeftovers(docker);
  if (removed > 0) log('info', 'leftovers_removed', { count: removed });

  const server = createServer(runs, { token: config.token, maxArchiveBytes: config.maxArchiveBytes, ping: () => docker.ping() }).listen(
    config.port,
    config.host,
    () => log('info', 'listening', { host: config.host, port: config.port, dependencies: config.egress ? 'registry' : 'none' }),
  );
  const stop = () => {
    server.close();
    runs.stopAll();
    // The next start would also do this, but it may be long after.
    void removeLeftovers(docker).finally(() => process.exit(0));
  };
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);
}

main().catch((error: unknown) => {
  log('error', 'start_failed', { reason: errorMessage(error) });
  process.exit(1);
});
