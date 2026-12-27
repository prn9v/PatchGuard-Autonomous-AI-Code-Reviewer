import { readConfig } from './config';
import { hostConfig } from './docker/sandbox';

const base = { SANDBOX_TOKEN: 'x'.repeat(32) };

it('installs nothing unless the policy and the egress proxy are configured', () => {
  expect(readConfig(base).egress).toBeNull();
  expect(() => readConfig({ ...base, SANDBOX_DEPENDENCY_POLICY: 'registry' })).toThrow('SANDBOX_EGRESS_NETWORK');
  const egress = { SANDBOX_EGRESS_NETWORK: 'net', SANDBOX_EGRESS_PROXY_URL: 'http://egress:4101' };
  expect(readConfig({ ...base, ...egress, SANDBOX_DEPENDENCY_POLICY: 'registry' }).egress).toEqual({ network: 'net', proxyUrl: 'http://egress:4101' });
});

it('needs a long token and never prints it', () => {
  expect(() => readConfig({})).toThrow('SANDBOX_TOKEN must be set');
  expect(() => readConfig({ SANDBOX_TOKEN: 'short-secret' })).toThrow(/^(?!.*short-secret)/s);
});

it('locks down every container', () => {
  const { limits } = readConfig(base);
  const config = hostConfig(limits, 'runsc', [], 'none');
  expect(config).toMatchObject({
    NetworkMode: 'none',
    ReadonlyRootfs: true,
    CapDrop: ['ALL'],
    SecurityOpt: ['no-new-privileges:true'],
    Privileged: false,
    PidsLimit: 512,
    NanoCpus: 2e9,
    Runtime: 'runsc',
  });
  expect(config.Memory).toBe(config.MemorySwap);
  expect(config.Binds).toBeUndefined();
});
