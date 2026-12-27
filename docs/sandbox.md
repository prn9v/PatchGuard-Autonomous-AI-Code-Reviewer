# Sandbox

The sandbox runs the tests and the static analysis of a pull request. Its code is untrusted: anyone who can open a pull request can write it. So it never runs in the NestJS process, or in any container that holds a secret.

```
NestJS backend ──HTTP, token──> sandbox service ──Docker API──> one container per command
  no Docker socket               holds the socket                 no network, no secrets, not root
  downloads the source           runs no PR code itself                   │ only while installing
                                                                          ▼
                                                                egress proxy ──HTTPS──> package registries
```

## Start it

Set `SANDBOX_TOKEN` in `infrastructure/.env` (`openssl rand -hex 32`), then run `docker compose up --build`. The first build downloads the images for Node.js, Python and Java, about 2 GB.

If the backend runs outside Docker, start only the sandbox and point the backend to it:

```bash
cd infrastructure && docker compose up -d --build postgres redis sandbox
# backend/.env
SANDBOX_URL=http://localhost:4100
SANDBOX_TOKEN=<the same token>
```

Without a sandbox, reviews still work. Their findings are marked as not tested.

## What runs

The service finds the projects that own the changed files from their configuration files, at most 3 for each review.

| Project | Found by | Tests | Static analysis |
| --- | --- | --- | --- |
| JavaScript, TypeScript | `package.json` | Jest, Vitest, or `npm test` as written | ESLint, if configured |
| Python | `pyproject.toml`, `requirements*.txt`, `setup.cfg` and similar | pytest | Ruff; mypy if configured |
| Java, Maven | `pom.xml` | Surefire tests | Checkstyle and SpotBugs, if configured |
| Java, Gradle | `build.gradle(.kts)` | Gradle tests | Checkstyle, if configured |

Every command is a fixed list of arguments in [`sandbox/src/projects/`](../sandbox/src/projects). There is no shell line to inject into. Nothing that Gemini writes reaches the sandbox: the backend sends a commit id and file paths, and unusual paths are ignored.

If a test fails, the same tests also run on the commit before the change.

## Restrictions

Each command gets a new container with these settings, in [`sandbox/src/docker/sandbox.ts`](../sandbox/src/docker/sandbox.ts):

| Restriction | How |
| --- | --- |
| No network | Network mode `none`. Only dependency installation differs, see below. |
| Not root | User 10001, all capabilities dropped, `no-new-privileges`, Docker's default seccomp profile |
| Read-only system | Read-only root file system. The source is mounted read-only, and tests work on a copy. |
| Scratch workspace | `/work`, in memory, with a size limit. It is removed after the run. |
| CPU, memory, processes | 2 CPUs, 2 GB without swap, 512 processes |
| Time | 5 minutes for each command, 15 for a run |
| No host access | No folder of the host, no Docker socket, no environment variable of the service |
| Cleanup | Containers are removed after each run and at each start of the service. They also end by themselves if the service dies. |

The source archive is checked before use: size, number of files, paths that leave the folder, and links. Its commit id must be the one that was asked for.

The service itself accepts only requests with the token. It is reachable from the backend's network and from this computer (`127.0.0.1`), and it shares no network with the databases.

**The Docker socket is powerful.** The sandbox service needs it to start containers, and whoever controls the service controls Docker on that computer. That is why it is a separate service with a small interface. For stronger isolation, run it on a separate machine, or install [gVisor](https://gvisor.dev) and set `SANDBOX_RUNTIME=runsc`.

## Dependencies

`SANDBOX_DEPENDENCY_POLICY` decides:

- `registry` (Docker Compose): installs from public registries, in a separate step before the tests.
- `none` (the default of the service itself): installs nothing. Projects with dependencies are reported as not tested.

The installation step sees only manifests such as `package.json`, `package-lock.json` or `pom.xml`, not the source. It can reach only the egress proxy, which opens HTTPS connections to the registries of npm, PyPI, Maven and Gradle and refuses everything else.

- **npm:** `npm ci --ignore-scripts`, so packages cannot run code while they are installed.
- **pip:** wheels only, and only packages by name. Addresses, paths and other indexes are refused.
- **Maven:** every repository is replaced by Maven Central.
- **Gradle:** the version in the image, never the wrapper of the repository. Build files are code and run in this step, under the restrictions above.

## What the results mean

The `SandboxedVerifier` compares the results with each finding. Gemini has no part in this.

| Status | Meaning |
| --- | --- |
| `VERIFIED` | A test passes before the change, fails after it, and the failure points at the lines of the finding |
| `PARTIALLY_VERIFIED` | A related test started to fail, or a tool reports a defect at these lines, but the link is weaker |
| `NOT_REPRODUCED` | Tests for this code passed. This does **not** prove that the finding is wrong. |
| `INCONCLUSIVE` | No test covers the code, or a failure has no clear link to the finding or the change |
| `EXECUTION_FAILED` | The tests could not run, for example because of a timeout or a failed installation |

The results come from untrusted code, so a pull request can fake them. They inform the person who decides, and never publish or reject anything by themselves.

## Settings

| Variable | Default | Meaning |
| --- | --- | --- |
| `SANDBOX_TOKEN` | none | Shared secret of backend and service, at least 32 characters |
| `SANDBOX_URL` | none | Backend: address of the service. Empty turns it off. |
| `SANDBOX_TIMEOUT_SECONDS` | 1800 | Backend: longest wait for a result |
| `SANDBOX_CONCURRENT_RUNS` | 2 | Runs at the same time |
| `SANDBOX_CPUS`, `SANDBOX_MEMORY_MB`, `SANDBOX_PIDS` | 2, 2048, 512 | Limits of each container |
| `SANDBOX_WORKSPACE_MB` | 2048 | Size of the workspace |
| `SANDBOX_STEP_TIMEOUT_SECONDS`, `SANDBOX_RUN_TIMEOUT_SECONDS` | 300, 900 | Time limits |

[`sandbox/.env.example`](../sandbox/.env.example) lists the rest. Docker Compose passes on only the most common ones.

## Limits

- npm dependencies need a `package-lock.json`. pnpm, Yarn and Bun lock files are not supported yet.
- Packages that need an installation script, such as native modules or `prisma generate`, may not work.
- Poetry and other Python lock files are not read. Python packages without a wheel cannot be installed.
- Tests that need a database, a browser or the internet fail.
- Private registries are not supported.
- Images contain Node.js 22, Python 3.13 and Java 21. Projects that need another version may fail.

## Tests

```bash
cd sandbox && npm install
npm test                                 # needs no Docker
npm run images && npm run test:docker    # isolation, limits and real projects; downloads packages
```
