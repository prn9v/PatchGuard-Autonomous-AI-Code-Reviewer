import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, posix } from 'node:path';
import express, { type Router } from 'express';
import ts from 'typescript';
import { type BenchmarkFixture, FIXTURES_DIR } from '../../src/modules/evaluation/benchmark/fixture';

export type Variant = 'base' | 'head';
type Load = (path: string, stubs?: Record<string, unknown>) => unknown;
type Proof = (tools: { load: Load; request: typeof request; assert: typeof assert; variant: Variant }) => Promise<void>;

const hostRequire = createRequire(__filename);

/** Loads modules of a fixture from memory. TypeScript is compiled, and packages come from this project. */
function loaderFor(files: ReadonlyMap<string, string>): Load {
  const modules = new Map<string, { exports: unknown }>();
  const load = (path: string, stubs: Record<string, unknown> = {}): unknown => {
    const known = modules.get(path);
    if (known) return known.exports;
    const source = files.get(path);
    if (source === undefined) throw new Error(`${path} is not part of the fixture`);
    const { outputText } = ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, allowJs: true, esModuleInterop: true },
    });
    const module = { exports: {} as unknown };
    modules.set(path, module);
    const requireFrom = (name: string): unknown => {
      if (name in stubs) return stubs[name];
      if (!name.startsWith('.')) return hostRequire(name);
      const target = posix.join(posix.dirname(path), name);
      const found = [target, `${target}.ts`, `${target}.js`, `${target}/index.js`].find((candidate) => files.has(candidate));
      if (!found) throw new Error(`${path} imports ${name}, which does not exist`);
      return load(found, stubs);
    };
    // eslint-disable-next-line @typescript-eslint/no-implied-eval -- the fixtures are part of this repository
    new Function('module', 'exports', 'require', outputText)(module, module.exports, requireFrom);
    return module.exports;
  };
  return load;
}

async function request(router: Router, method: string, path: string, headers: Record<string, string> = {}) {
  const server = createServer(express().use(router));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const response = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`, { method, headers });
    return { status: response.status, body: await response.text() };
  } finally {
    server.closeAllConnections();
    server.close();
  }
}

const COMMANDS = { python: ['python3', '--version'], java: ['javac', '-version'] } as const;

export function canProve({ repositoryLanguage }: BenchmarkFixture): boolean {
  if (repositoryLanguage !== 'python' && repositoryLanguage !== 'java') return true;
  const [command, flag] = COMMANDS[repositoryLanguage];
  try {
    execFileSync(command, [flag], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

/** Runs the proof of a fixture on one of its commits. Rejects when the code misbehaves. */
export async function runProof(fixture: BenchmarkFixture, variant: Variant): Promise<void> {
  const files = variant === 'base' ? fixture.baseFiles : fixture.headFiles;
  const directory = join(FIXTURES_DIR, fixture.fixtureId);
  if (existsSync(join(directory, 'proof.cjs'))) {
    const prove = hostRequire(join(directory, 'proof.cjs')) as Proof;
    await prove({ load: loaderFor(files), request, assert, variant });
    return;
  }
  const workspace = mkdtempSync(join(tmpdir(), 'patchguard-proof-'));
  try {
    for (const [path, text] of files) {
      mkdirSync(dirname(join(workspace, path)), { recursive: true });
      writeFileSync(join(workspace, path), text);
    }
    if (fixture.repositoryLanguage === 'python') {
      const env = { ...process.env, PYTHONPATH: workspace, PYTHONDONTWRITEBYTECODE: '1' };
      execFileSync('python3', [join(directory, 'proof.py')], { env, stdio: 'pipe' });
      return;
    }
    const sources = [...files.keys()].filter((path) => path.endsWith('.java')).map((path) => join(workspace, path));
    execFileSync('javac', ['-d', join(workspace, 'out'), ...sources, join(directory, 'Proof.java')], { stdio: 'pipe' });
    execFileSync('java', ['-cp', join(workspace, 'out'), 'Proof'], { stdio: 'pipe' });
  } finally {
    rmSync(workspace, { recursive: true, force: true });
  }
}
