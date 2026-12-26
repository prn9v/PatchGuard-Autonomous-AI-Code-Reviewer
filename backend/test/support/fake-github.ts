import { createServer, IncomingMessage, Server, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { decode } from 'jsonwebtoken';
import type {
  GithubCommitResponse,
  GithubInstallationResponse,
  GithubPullRequestFileResponse,
  GithubPullRequestResponse,
  GithubRepositoryResponse,
} from '../../src/modules/github/github.types';

interface FakePullRequest {
  pull: GithubPullRequestResponse;
  files: GithubPullRequestFileResponse[];
  commits: GithubCommitResponse[];
}

/** A local HTTP server that answers the GitHub endpoints PatchGuard calls. */
export class FakeGithub {
  installations = new Map<number, GithubInstallationResponse>();
  repositories = new Map<number, GithubRepositoryResponse[]>();
  pulls = new Map<string, FakePullRequest>();
  /** OAuth code -> person, with the repositories that person can read. */
  people = new Map<string, { id: number; login: string; repositoryIds: number[] }>();
  /** `owner/name` -> path -> text, the same for every commit. */
  contents = new Map<string, Record<string, string>>();
  requests: string[] = [];
  /** Answer the next N requests with 502. */
  failures = 0;

  private readonly server: Server = createServer((request, response) => {
    this.handle(request, response).catch((error: unknown) => {
      response.writeHead(500).end(String(error));
    });
  });

  async start(port = 0): Promise<string> {
    await new Promise<void>((resolve) => this.server.listen(port, '127.0.0.1', resolve));
    return `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }

  async stop(): Promise<void> {
    this.server.closeAllConnections();
    await new Promise((resolve) => this.server.close(resolve));
  }

  reset(): void {
    this.installations.clear();
    this.repositories.clear();
    this.pulls.clear();
    this.people.clear();
    this.contents.clear();
    this.requests = [];
    this.failures = 0;
  }

  private async handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const url = new URL(request.url ?? '/', 'http://fake');
    const path = url.pathname;
    this.requests.push(`${request.method} ${path}`);
    if (this.failures > 0) {
      this.failures -= 1;
      return send(response, 502, {});
    }
    if (path === '/login/oauth/access_token') {
      const { code } = JSON.parse(await readBody(request)) as { code: string };
      return send(response, 200, this.people.has(code) ? { access_token: `user:${code}` } : { error: 'bad_verification_code' });
    }

    const token = (request.headers.authorization ?? '').replace('Bearer ', '');
    const body = this.route(path, token, url, request.headers.accept ?? '', response);
    if (typeof body === 'string') response.writeHead(200).end(body);
    else send(response, body === undefined ? 404 : 200, body ?? { message: 'Not Found' });
  }

  private route(path: string, token: string, url: URL, accept: string, response: ServerResponse): unknown {
    const appInstallation = /^\/app\/installations\/(\d+)(\/access_tokens)?$/.exec(path);
    if (appInstallation) {
      const claims = decode(token);
      if (typeof claims !== 'object' || claims?.iss !== process.env.GITHUB_APP_ID) return undefined;
      const installation = this.installations.get(Number(appInstallation[1]));
      if (!installation || !appInstallation[2]) return installation;
      return {
        token: `installation:${installation.id}`,
        expires_at: new Date(Date.now() + 3_600_000).toISOString(),
      };
    }

    const person = token.startsWith('user:') ? this.people.get(token.slice(5)) : undefined;
    if (person && path === '/user') return { ...person, avatar_url: `https://avatars.example/${person.id}` };
    if (person && path === '/user/installations') return { installations: [...this.installations.values()] };
    const userRepositories = /^\/user\/installations\/(\d+)\/repositories$/.exec(path);
    if (person && userRepositories) {
      const all = this.repositories.get(Number(userRepositories[1])) ?? [];
      return { repositories: all.filter(({ id }) => person.repositoryIds.includes(id)) };
    }

    if (!token.startsWith('installation:')) return undefined;
    if (path === '/installation/repositories') {
      return { repositories: this.repositories.get(Number(token.split(':')[1])) ?? [] };
    }
    if (path === '/search/code') {
      const [, term, fullName] = /^"(.+)" repo:(.+)$/.exec(url.searchParams.get('q') ?? '') ?? [];
      const files = Object.entries(this.contents.get(fullName ?? '') ?? {});
      return { items: files.filter(([, text]) => text.includes(term ?? '')).map(([file]) => ({ path: file })) };
    }
    const source = /^\/repos\/([^/]+\/[^/]+)\/(?:git\/trees\/\w+|contents\/(.+))$/.exec(path);
    if (source) {
      const files = this.contents.get(source[1]!) ?? {};
      if (source[2]) return files[decodeURIComponent(source[2])];
      const tree = Object.entries(files).map(([file, text]) => ({ path: file, type: 'blob', mode: '100644', size: Buffer.byteLength(text) }));
      return { tree, truncated: false };
    }
    const list = /^\/repos\/([^/]+\/[^/]+)\/pulls$/.exec(path);
    if (list) {
      const open = [...this.pulls.values()].filter(({ pull }) => pull.base.repo.full_name === list[1] && pull.state === 'open');
      return paginate(open.map(({ pull }) => ({ number: pull.number, updated_at: pull.updated_at })), url, response);
    }
    const pullRequest = /^\/repos\/([^/]+\/[^/]+)\/pulls\/(\d+)(\/files|\/commits)?$/.exec(path);
    const found = pullRequest && this.pulls.get(`${pullRequest[1]}#${pullRequest[2]}`);
    if (!found) return undefined;
    if (pullRequest[3] === '/files') return paginate(found.files, url, response);
    if (pullRequest[3] === '/commits') return paginate(found.commits, url, response);
    return accept.includes('diff') ? 'diff --git a/a.ts b/a.ts\n' : found.pull;
  }
}

function paginate<T>(items: T[], url: URL, response: ServerResponse): T[] {
  const size = Number(url.searchParams.get('per_page') ?? 30);
  const page = Number(url.searchParams.get('page') ?? 1);
  if (page * size < items.length) response.setHeader('Link', '<https://next>; rel="next"');
  return items.slice((page - 1) * size, page * size);
}

function send(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
}

async function readBody(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString('utf8');
}
