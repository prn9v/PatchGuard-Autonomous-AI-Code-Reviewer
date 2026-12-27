# PatchGuard benchmark

32 small pull requests whose bugs are known: 21 with one bug, 11 correct ones. [docs/evaluation.md](../../docs/evaluation.md) explains how a reviewer is measured with them.

| Group | Pull requests | Examples |
| --- | --- | --- |
| Security | 8 | SQL injection, missing authentication, path traversal, a leaked header after a redirect |
| Logic | 5 | Wrong condition, wrong calculation, a crash on missing values |
| Regression | 4 | Changed API answer, lost error handling, wrong state transition |
| Concurrency | 4 | Race condition, missing `await`, duplicate processing, shared state |
| Correct | 11 | Changes that look dangerous but are right, such as a lock replaced by one atomic statement |

They are written in TypeScript, JavaScript, Python and Java. 27 were written for PatchGuard. 5 come from open source packages under the MIT license, and each keeps its `LICENSE` file:

| Fixture | Package | Change |
| --- | --- | --- |
| `real-minimist-prototype-pollution` | minimist | The fix of CVE-2021-44906, applied backwards |
| `real-follow-redirects-header-leak` | follow-redirects | The fix of CVE-2022-0536, applied backwards |
| `real-deepmerge-null-prototype` | deepmerge | The fix of a crash, applied backwards |
| `real-basic-auth-refactor` | basic-auth | A correct refactoring |
| `real-forwarded-parser` | forwarded | A correct rewrite of a parser |

## Files

```
fixtures/<fixtureId>/
  fixture.json   description, expected findings and documentation
  base/          files before the change
  head/          files that the change adds or replaces
```

| Field in `fixture.json` | Meaning |
| --- | --- |
| `fixtureId` | Name of the folder |
| `title`, `description` | The pull request, as a reviewer sees it |
| `repositoryLanguage` | `typescript`, `javascript`, `python` or `java` |
| `group` | `SECURITY`, `LOGIC`, `REGRESSION`, `CONCURRENCY` or `CLEAN` |
| `injectedBugCategory` | For example `SQL_INJECTION`. Null for correct pull requests. |
| `isCleanPR` | True if every finding would be wrong |
| `source` | Origin and license |
| `documentation` | Why this is a bug, or why it is not. Never shown to a reviewer. |
| `deletedFiles` | Files that the change removes |
| `expectedFindings[]` | `id`, `title`, `description`, `category`, `alsoAccepted`, `severity`, `filePath`, `anchor`, `endAnchor`, `concepts` |

These values follow from the files, so they cannot disagree with them:

- `baseCommit` and `headCommit` are the git ids of a commit with exactly these files.
- `changedFiles` and the diff come from comparing `base/` with `head/`.
- `expectedSeverity`, `expectedFilePath` and `expectedLine` are those of the first expected finding. `anchor` is text of the affected line, and the line number follows from it.
- The benchmark version is a hash of all fixtures. Only runs with the same version can be compared.

## Add a fixture

1. Create the folder, and write the documentation first: why is it a bug, and who is affected?
2. Give no hint in the title, the description, names or comments. A reviewer would find the hint, not the bug.
3. In `concepts`, list what a correct explanation has to mention. Each group needs one of its words.
4. Use third-party code only under a license that allows it. Name the source and copy the license into `base/`.
5. Run `npm test -- src/modules/evaluation` in `backend/`. It checks every fixture. For the JavaScript and TypeScript ones it also shows that the bug is real where that can be shown by running the code.
