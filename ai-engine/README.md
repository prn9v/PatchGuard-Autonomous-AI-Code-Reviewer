# AI engine

Reserved for Phase 2: the LangGraph investigation engine. There is no code here yet.

What Phase 1 already provides for it:

- A `ReviewRun` with status `PENDING` for the head commit of every open pull request. The engine picks these up, sets `RUNNING`, and finishes with `COMPLETED` or `FAILED`.
- Runs for superseded commits and closed pull requests are set to `CANCELLED`, also while they are `RUNNING`. The engine should check for that before it writes results.
- Changed files with patches in `PullRequestFile`, and the full unified diff through `GithubApiService.getPullRequestDiff`.
