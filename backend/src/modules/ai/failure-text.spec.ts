import { GithubApiError } from '../github/github-api.error';
import { GeminiError } from './gemini/gemini.error';
import { failureText } from './investigation.service';
import { PermanentReviewError } from './review.errors';

describe('failureText', () => {
  it.each([
    [new PermanentReviewError('The pull request has a newer commit.'), 'The pull request has a newer commit.'],
    [new GeminiError('TIMEOUT'), new GeminiError('TIMEOUT').message],
    [new GithubApiError('GitHub GET /x returned 404', 404, false), 'GitHub refused access to the repository (404). Check that the GitHub App is still installed.'],
    [new GithubApiError('GitHub GET /x returned 502', 502, true), 'GitHub did not answer, or its request limit was reached.'],
    [new Error('connect postgresql://user:secret@db'), 'An unexpected error occurred.'],
  ])('shows a sentence without internals: %s', (error, expected) => {
    expect(failureText(error)).toBe(expected);
  });
});
