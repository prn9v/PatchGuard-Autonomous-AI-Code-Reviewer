// Builds the images that sandboxed code runs in: npm run images [-- node python java]
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const prefix = process.env.SANDBOX_IMAGE_PREFIX || 'patchguard/sandbox-';
const tag = process.env.SANDBOX_IMAGE_TAG || '1';
const wanted = process.argv.slice(2);
for (const name of wanted.length > 0 ? wanted : ['node', 'python', 'java']) {
  const directory = fileURLToPath(new URL(`../images/${name}`, import.meta.url));
  const { status } = spawnSync('docker', ['build', '-t', `${prefix}${name}:${tag}`, directory], { stdio: 'inherit' });
  if (status !== 0) process.exit(status ?? 1);
}
