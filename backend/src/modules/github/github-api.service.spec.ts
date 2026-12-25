import type { AppConfig } from '../../config/configuration';
import { GithubApiError } from './github-api.error';
import { GithubApiService } from './github-api.service';
import type { GithubAppAuthService } from './github-app-auth.service';
import { GithubHttpService } from './github-http.service';

describe('GithubApiService', () => {
  const config = { github: { apiUrl: 'https://api.test' } } as AppConfig;
  const auth = { getInstallationToken: () => Promise.resolve('secret-token') };
  const api = new GithubApiService(
    auth as unknown as GithubAppAuthService,
    new GithubHttpService(config),
  );
  const ref = { installationId: 1n, fullName: 'acme/api', number: 7 };
  const fetchMock = jest.spyOn(globalThis, 'fetch');

  afterEach(() => fetchMock.mockReset());
  afterAll(() => fetchMock.mockRestore());

  it('asks for the diff media type', async () => {
    fetchMock.mockResolvedValue(new Response('diff --git'));
    await expect(api.getPullRequestDiff(ref)).resolves.toBe('diff --git');
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe('https://api.test/repos/acme/api/pulls/7');
    expect(init?.headers).toMatchObject({
      Accept: 'application/vnd.github.diff',
      Authorization: 'Bearer secret-token',
    });
  });

  it('follows pages of changed files', async () => {
    fetchMock
      .mockResolvedValueOnce(
        new Response('[{"filename":"a"}]', { headers: { link: '<https://api.test/x>; rel="next"' } }),
      )
      .mockResolvedValueOnce(new Response('[{"filename":"b"}]'));
    const files = await api.listPullRequestFiles(ref);
    expect(files.map(({ filename }) => filename)).toEqual(['a', 'b']);
  });

  it.each([
    ['a missing pull request', 404, {}, false],
    ['missing permission', 403, { 'x-ratelimit-remaining': '10' }, false],
    ['the primary rate limit', 403, { 'x-ratelimit-remaining': '0' }, true],
    ['the secondary rate limit', 403, { 'retry-after': '60' }, true],
    ['a GitHub outage', 502, {}, true],
  ])('classifies %s', async (_name, status, headers, retryable) => {
    fetchMock.mockResolvedValue(new Response('', { status, headers: headers as Record<string, string> }));
    const error = await api.getPullRequest(ref).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(GithubApiError);
    expect(error).toMatchObject({ status, retryable });
    expect((error as Error).message).not.toContain('secret-token');
  });

  it('treats a network failure as temporary', async () => {
    fetchMock.mockRejectedValue(new TypeError('fetch failed'));
    await expect(api.getPullRequest(ref)).rejects.toMatchObject({ retryable: true });
  });
});
