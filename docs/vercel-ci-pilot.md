# Vercel CI pilot

Started 2026-12-02, during a GitHub Actions outage. lj-website is the first
Lightning Jar repository on [Vercel CI](https://vercel.com/docs/ci) (beta).
The question is whether it can replace GitHub Actions for the checks that
run on every push and pull request. Set up in PR #17.

**Status: decided 2026-12-16: keep both.** Vercel CI keeps running
alongside GitHub Actions as a second signal, not a required check.
`.github/workflows/ci.yml` and the `project-production` ruleset are
unchanged. See "Decision (2026-12-16)" below for why, and when to revisit.

## What runs

Vercel CI runs [Turborepo](https://turborepo.dev) tasks tagged `ci`. The
repository has no other use for Turborepo; it was added only for this.

| Turborepo task | Script in `package.json` | Same as the `ci.yml` job |
|---|---|---|
| `typecheck` | `SKIP_VARLOCK=1 svelte-kit sync && SKIP_VARLOCK=1 svelte-check --tsconfig ./tsconfig.json --threshold error` | typecheck |
| `lint:ci` | `biome ci .` | biome |
| `test:ci` | `SKIP_VARLOCK=1 svelte-kit sync && SKIP_VARLOCK=1 vitest run` | vitest |

- `turbo.json` (root) lists the three tasks, each with `"tags": ["ci"]` and
  `"outputs": []`, and the default inputs (every tracked file).
- `turbo` is pinned to 2.11.13 in `devDependencies`. Vercel CI needs 2.11.7
  or later; 2.11.13 was the newest release past `bunfig.toml`'s 7-day
  cooldown. Raise it like any other pin.
- `package.json` declares `"packageManager": "bun@1.4.5"` for Turborepo.
- The scripts set `SKIP_VARLOCK=1` themselves, because Vercel CI has no
  1Password and nothing else sets it. `svelte-kit sync` loads
  `vite.config.ts`, which would otherwise import varlock and fail.
- There is no `ci` key in `vercel.json` or `vercel.ts`. None was needed:
  Vercel CI's default install found Bun and ran `bun install` by itself.
  (`@vercel/config` 0.14.1, which `vercel.ts` uses, has no `ci` type anyway.)
- Run them locally exactly as Vercel CI does:
  `bunx turbo run typecheck lint:ci test:ci`.

### Left out, and why

- **fallow audit**: advisory, and it needs the pull request's base branch and
  full git history. Vercel CI documents neither the clone depth nor a
  base-branch variable. It stays on GitHub Actions.
- **build**: needs 1Password, and Vercel's normal deploy builds every push.
- **`test:a11y` (axe)**: needs a server with CMS content. Vercel CI can make
  a task wait for the commit's preview deployment (`<package>#deployment`)
  and pass its URL and an OIDC token, but Turborepo's single-package mode
  does not support package tasks, so this is untested. It was the most
  interesting reason to try Vercel CI; see "Open questions".
- **`check` / `test`**: their `varlock codegen` or the varlock plugin needs
  1Password. `typecheck` and `test:ci` are the secret-free equivalents.

## How it was switched on

Vercel CI is enabled per GitHub repository on the Lightning Jar team
(`lightning-jar/lj-website`, enabled 2026-12-02). `vercel ci enable` cannot
do it from this VM: the remote is the exe.dev proxy
(`github.int.exe.xyz`), and the CLI answers `git_repository_required`. The
repository-settings API does it instead:

```bash
Q="/v1/vercel-ci/repository-settings?provider=github&organizationId=lightning-jar&repository=lj-website"
vercel api "$Q" --scope lightning-jar --raw                    # read: enabled when ciEnabledAt is set
printf '%s\n' '{"ciEnabled":true}' | vercel api "$Q" --scope lightning-jar --method PATCH --input - --raw
```

To switch it off, send `{"ciEnabled":false}` the same way. Vercel CI must
be enabled before the branch that adds `turbo.json` is pushed, because the
push starts the first run.

## Reading runs from this VM

Every `vercel ci` subcommand (`list`, `inspect`, `logs`, `rerun`) refuses
to work in a checkout whose remote is the proxy. Give it a throwaway
directory whose `origin` is the real GitHub URL; nothing is fetched or
pushed from it:

```bash
d=$(mktemp -d) && git -C "$d" init -q \
  && git -C "$d" remote add origin https://github.com/lightning-jar/lj-website.git
vercel ci list --cwd "$d" --branch production --scope lightning-jar
vercel ci inspect <run-id> --cwd "$d" --scope lightning-jar --json
vercel ci logs <run-id> --cwd "$d" --scope lightning-jar --failed
```

On a pull request, the "Vercel CI" check links to the run, and
`gh pr checks <n>` lists it.

## Results so far

| Date | Branch | Commit | Result | Wall time (Turborepo) | typecheck / lint:ci / test:ci |
|---|---|---|---|---|---|
| 2026-12-02 | `ci/vercel-ci` (PR #17) | `f22f2a4` | passed | 13.9 s | 12.8 / 3.9 / 9.8 s |
| 2026-12-02 | `production` | `5824a4d` | passed | 18.3 s | 17.6 / 2.5 / 12.7 s |
| 2026-12-02 | `dev` | `5824a4d` | passed | 25.2 s | 18.0 / 2.6 / 12.3 s |
| 2026-12-02 | `docs/vercel-ci-pilot` (PR #18) | `bf0bbe8` | passed | | |
| 2026-12-02 | `production` and `dev` | `cd85616` | passed | | |
| 2026-12-04 | `test/ci-failure-probe` (PR #19) | `b97c6e7` | **failed, as intended** | 13.9 s | 12.6 / 2.5 / 11.6 s, all failed |
| 2026-12-04 | `docs/vercel-ci-failure-probe` (PR #20) | `e59c855` | passed | | |
| 2026-12-04 | `production` and `dev` | `9efe20f` | passed | | |
| 2026-12-04 | `chore/deps-2026-12-04` (PR #21) | `6f9486a`, `509c10f` | passed | | |
| 2026-12-04 | `production` and `dev` | `c7c01c6` | passed | | |
| 2026-12-07 | `production` and `dev` | `25e89f6` | passed | | |

The same results as GitHub Actions: svelte-check 0 errors and 0 warnings,
Biome 420 files with no errors, Vitest 447 passed and 1 skipped (the
findings-sweep test that reads `~/projects/stem-shovel/FINDINGS.md`, which
only exists on the dev VM; GitHub Actions skips it too).

### Failure test (2026-12-04)

Passing runs alone prove little: a CI that ran nothing and reported success
would look the same. So PR #19 (draft, closed, branch deleted) broke each
check on purpose, each in its own file: a type error
(`src/lib/utils/ciProbeType.ts`), a Biome `noDebugger` error
(`src/lib/utils/ciProbeLint.ts`) and a failing test (`tests/ciProbe.test.ts`).

| Check | GitHub Actions | Vercel CI |
|---|---|---|
| typecheck | failed: `Type 'string' is not assignable to type 'number'` | the same error, file and line |
| biome | failed: `noDebugger` at `ciProbeLint.ts:3:2` | the same |
| vitest | failed: `expected 2 to be 3` | the same |

- **Vercel CI ran all three tasks to the end** and reported each failure;
  one failing task does not cancel the others.
- **It marks the pull request failed as soon as the first task fails**
  ("1 task failed, 2 tasks pending"), then updates the check to "3 tasks
  failed" when the rest finish.
- **Timing, with GitHub healthy:** pushed 14:40:33 UTC. The Vercel CI run
  was created a second later, its tasks started at 14:40:51 and it finished
  at 14:41:05. The GitHub Actions jobs finished between 14:40:49 and
  14:40:54, a little sooner. Fallow passed, as it should (advisory).
- **The pull request showed BLOCKED,** but only because of the GitHub
  Actions checks the ruleset requires. Vercel CI is not in the ruleset, so
  on its own it would not have blocked the merge.
- **Where Bun comes from:** the logs show the tasks run
  `/vercel/jobs/.vercel-ci-runtime/node_modules/.bin/bun`, a Bun that
  Vercel CI supplies itself (the repository's `packageManager` pins the
  version it asks for). Tasks run in `/vercel/jobs/repo/`.

Wall time counts only the tasks, not the install before them. Runs are
billed per CPU-minute: three 2-CPU tasks of about 15 seconds each plus a
4-CPU install, roughly 1 to 2 cents a run on Pro at $0.0035 per CPU-minute
(an estimate, not a billed figure).

## Findings

- **Bun works with no configuration.** The docs do not list Bun in the
  image, but Vercel CI supplies one from its own runtime (see the failure
  test).
- **It catches real failures, with the same errors as GitHub Actions**
  (failure test above).
- **The Vercel CLI cannot see repositories cloned through the exe.dev proxy**
  (above). Every repository on this VM has that remote.
- **Runs can start late, and one push of two merges got one run for the
  wrong commit.** #15 and #17 were merged into `production` 30 seconds
  apart. Vercel CI first made a run for #15's merge commit (`ed1e342`),
  which has no `turbo.json`, and skipped it ("no_jobs_resolved"); the run
  for `5824a4d` started 3 minutes after the merge. GitHub Actions, in the
  middle of its outage, started its run for the same commit 10½ minutes
  after the merge.
- **Vercel CI kept reporting on pull requests while GitHub Actions did
  not.** PR #17 had a passing Vercel CI check before any GitHub Actions job
  reported. It does not make the repository independent of GitHub: runs
  start from a `git push` to GitHub, and GitHub posts the check.
- **Fork pull requests do not run until a team member approves them.**

## Open questions

- Can a task wait for the preview deployment in a single-package
  repository, so `test:a11y` runs against the preview? (Would need
  workspaces, or a documented single-package form of `#deployment`.)
- What clone depth do tasks get, and is the base branch available? That
  decides whether fallow can move.
- Does a run ever fail or stall for reasons unrelated to the code? Record
  any such run in "Results so far".
- What does a month of runs cost? Compare the team's Vercel usage page
  with the estimate above.

## Deciding (around 2026-12-16)

Keep both running until then, and add each notable run to "Results so far".
Then choose one:

1. **Adopt**: Vercel CI has never disagreed with GitHub Actions (failures
   included: see the failure test) and has not failed for its own reasons. Add "Vercel CI" to the `project-production`
   ruleset, check that the weekly deps-update auto-merge
   (`scripts/deps-update.ts`) waits for it, then remove the typecheck, biome
   and vitest jobs from `ci.yml`, keeping fallow there.
2. **Keep both**: useful as a second signal during GitHub outages, at the
   cost of a few cents a run.
3. **Remove**: switch it off (`{"ciEnabled":false}` above), then delete
   `turbo.json`, the `turbo` devDependency, `packageManager`, the three
   scripts, `.turbo` in `.gitignore`, this document and the pilot paragraph
   in `CLAUDE.md`, in one pull request.

## Decision (2026-12-16): keep both

Kevin chose option 2. Evidence at the review, from `vercel ci list
--all-branches` matched against the `ci.yml` runs for the same commit and
branch:

- **Agreement: 11 of 11 commits** checked by both, including the failure
  test. Vercel CI never disagreed with GitHub Actions.
- **No failures or stalls of its own.** Every run succeeded on its first
  attempt. The only quirk is the 2026-12-02 double-merge one in "Findings"
  (one run skipped for the wrong commit, the right one 3 minutes late).
- **Cost:** 17 runs in total, about $0.20 to $0.35 by the per-run estimate
  above (not a billed figure).
- **But the sample is thin:** 12 commits over about five active days.
  Nothing was pushed after 2026-12-07, so the second week produced no runs
  (the two weekly deps-updates found nothing past the cooldown).

Why not adopt: GitHub Actions cannot go away regardless (fallow, scheduled
jobs, releases and npm publishing stay there), so adopting only moves three
fast checks onto a beta, on a small sample. The outage resilience that
prompted the pilot already comes from keeping both; Vercel CI reported on
PR #17 during the 2026-12-02 outage without being a gate. The cost is
negligible.

**Revisit adoption when any of these happens:** Vercel CI leaves beta;
about 50 more commits have run through it (keep recording notable runs in
"Results so far"); or someone tests a task that waits for the preview
deployment, so `test:a11y` could run there (see "Open questions").

Other repositories are candidates only after adoption is decided here. Scheduled
jobs, releases and npm publishing cannot move: Vercel CI has no schedule,
manual or tag trigger.
