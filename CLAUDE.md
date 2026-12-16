# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Lightning Jar website - a static-first, content-driven marketing site built with SvelteKit 3.x and Svelte 5 (runes mode).

## Commands

```bash
bun dev              # Start dev server (localhost:5193, pinned/strict)
bun build            # Production build → .vercel/output
bun preview          # Preview production build locally
bun run test         # Run tests (Vitest) — NOT `bun test`, see Testing
bun run test:watch   # Watch mode for tests
bun run test:coverage  # Tests with v8 coverage
bun run test:a11y    # axe-core WCAG 2.2 AA audit of rendered pages (Playwright; see Testing)
bun run check        # TypeScript + Svelte type checking
bun run check:watch  # Watch mode for type checking
bun run audit        # Fallow on the changed files: dead code, duplication, complexity
bun run health       # Fallow's complexity and maintainability report, whole tree
bun run format       # Format with Biome
bun run lint         # Lint and fix with Biome
```

## Architecture

### Tech Stack
- **Framework**: SvelteKit 3.x with Svelte 5 runes (`$state`, `$derived`, `$effect`)
- **Styling**: UnoCSS with Tailwind v4 preset
- **Build**: Vite 8.x, TypeScript 6.x
- **Runtime**: Bun 1.x / Node 24.x
- **Deployment**: Vercel (adapter-vercel), config in `vercel.ts`
- **Env vars**: varlock (`.env.schema` + `varlock/env` import)
- **Monitoring**: Sentry 11 (errors), Plausible (analytics). Sentry 11
  replaced `sendDefaultPii` with `dataCollection` and turned user info,
  cookies, headers, request/response bodies and GenAI inputs/outputs ON by
  default. `src/instrumentation.server.ts` pins the pre-upgrade baseline
  (all of that off) so the prompts and completions flowing through
  `/api/concierge` and `/api/transcribe` are not shipped to Sentry. This is
  a deliberate divergence from slx-web, which inherits the new defaults.
  Source maps upload only from Vercel builds (`VERCEL=1`).

### Content System
Two content sources:

**Replicator CMS** (the `replicator` repo's org-scoped public API at
`https://replicator.lj.dev`, Lightning Jar org). Fetched at request time
by server-rendered routes with edge caching — saving in the replicator
editor goes live without a redeploy:
- **Blog posts**: collection `blog`, LJ default blog entity
  (`getBlogArticles.ts`, `BLOG_API_KEY`). The pre-migration `.md`
  corpus lives on only as a FROZEN parser-characterization fixture at
  `tests/fixtures/blog-corpus/` (feeds `tests/blogCorpus.test.ts`) —
  it is not content and must not gain new posts.
- **Customer stories**: collection `customer-story`, Customer Stories
  blog entity (`getCustomerStories.ts`, `CUSTOMER_STORIES_API_KEY`).
  Prose lives in the markdown body; banner/testimonials/perspectives/
  images/etc. ride in frontmatter.
- **Reading list**: collection `reading-list`, Reading List blog entity
  (`getReadingList.ts`, `READING_LIST_API_KEY`). Entries are pure
  frontmatter (`Article` shape) with EMPTY markdown bodies — edited via
  the replicator editor's frontmatter/JSON surfaces. Each entry has a
  detail page at `/reading-list/[slug]` (summary + outbound link);
  internal links should target those, not the source URL.
- **Findings**: collection `findings`, Findings blog entity
  (`getFindings.ts`, `FINDINGS_API_KEY`). Short numbered field notes
  (`Finding` shape: number/area/project/verified/environment in
  frontmatter, prose in the markdown body) at `/findings` and
  `/findings/[slug]`. Until the entity + key exist, every getter
  degrades to empty (keys not starting with `blogk_` are ignored), so
  the surface is safe to deploy pre-mint.
- Markdown from the CMS is parsed locally by `parseMarkdown()` so
  rendering stays under this repo's control. Draft previews:
  `/blog/preview/[token]` (client-rendered, token-authed, works for
  prose-bodied collections).

**Git** (loaded via getters in `src/lib/content/getters/` using
`import.meta.glob()`):
- **Landing pages**: JSON files in `src/lib/content/landing-pages/`
- **Technologies**: JSON in `src/lib/content/technologies/`, grouped by `supercategory` (defined in `src/lib/content/technologySuperCategories/`)

### Imports (`#lib`)
No custom path aliases (SvelteKit 3 deprecated `config.alias`). Everything
under `src/lib` is reached through the Node subpath import declared in
`package.json` `imports`, which Vite, TypeScript and Bun all resolve
natively (same convention as slx-web):

- Use explicit extensions: `#lib/utils/slugify.js` for `.ts` modules,
  `#lib/components/Foo.svelte`, `#lib/data/footer.json`.
- Asset queries pass through: `#lib/assets/icon.svg?raw`.
- The mapping is two entries, and the order matters:
  ```json
  "#lib/*.js": ["./src/lib/*.ts", "./src/lib/*.js"],
  "#lib/*": "./src/lib/*"
  ```
  The first exists because Bun does not apply TypeScript's `.js` -> `.ts`
  rewrite inside subpath imports, while Vite does. Now that tests run on
  Vitest (i.e. through Vite) it is no longer load-bearing, but it is kept:
  it costs nothing and keeps `#lib/*` importable from plain `bun` or `node`
  (ad-hoc scripts, one-off probes) instead of depending on resolver
  leniency. slx-web omits it and works only because everything there goes
  through Vite.

### Data Flow
```
Content (JSON/MD) → Getters → +page.server.ts (load) → +page.svelte → Browser
```

Pages use SvelteKit's `+page.server.ts` for server-side data loading. Most pages are prerendered (`export const prerender = true`).

### UnoCSS Shortcuts
Common utility shortcuts defined in `uno.config.ts`:
- `display` - Main page headings (Bungee Shade font, yellow)
- `heading-2` - Section headings
- `button` / `button-accent` - Button styles
- `page-x-padding` - Responsive horizontal padding
- `main-y-padding` - Responsive vertical padding
- `body-article` / `blog-article` - Article prose styling

### Brand Colors
- `oxford` / `oxfordBlue` - Dark blue background (hsl 217, 48%, 15%)
- `maximumYellow` / `accent` - Primary accent (#ebf92f)
- `cornflower` - Secondary blue
- `cultured` - Light gray/white

### Key Components
- `GlobalNav.svelte` - Site navigation with hamburger menu (uses popover API)
- `GlobalFooter.svelte` - Footer with contact info and links
- `LightningButton.svelte` - Branded CTA button with lightning bolt animation

## Editorial Style

Blog copy follows house rules: no em/en dashes in prose, plain phrasing over clever fragments. Before publishing an article, scan it against `docs/ai-writing-tells.md` (pattern file: `docs/ai-writing-tells.grep`) and review every hit in context.

## Code Style

- **Formatting**: Biome with tabs, double quotes, trailing commas. Biome 2.6
  added markdown, YAML and SVG formatters; the markdown formatter is turned
  off (`markdown.formatter.enabled: false`, as in slx-web) because prose
  follows the house editorial rules and `tests/fixtures/blog-corpus` is a
  frozen corpus whose bytes must not drift. SVGs (committed assets) and
  `ops/swamp/vaults` (generated) are excluded in `files.includes`. Do not
  re-enable these without a deliberate, separate reformat commit.
  Biome also honors `.gitignore` (`vcs.useIgnoreFile`), so swamp's run
  history under `ops/swamp/.swamp/` (thousands of generated YAML files) is
  never checked; `bunx biome check .` is clean and should stay that way.
- **Imports**: Organized by Biome with specific grouping (SvelteKit first,
  then external libs, then `#lib/...` groups). `bun run format` does NOT
  apply import grouping: it is an assist, so it needs
  `bunx biome check --write`.
- **Dependency pins**: core framework and toolchain packages (kit, svelte,
  vite, vite-plugin-svelte, adapter-vercel, svelte-check, unocss, biome,
  sentry, varlock trio, @vercel/config, yaml, mcp-handler, vitest) are pinned
  exactly so upgrades are deliberate commits; leaf libraries keep carets.
  Same policy as slx-web.
- **Types**: Strict TypeScript; type definitions in `src/lib/types/`
- **Svelte**: Runes mode only (`$state`, `$derived`, `$effect` instead of stores)

## Testing

**Vitest** (config: `vitest.config.ts`), 426 tests in `tests/*.test.ts`.

```bash
bun run test                         # Run all tests
bun run test tests/slugify.test.ts   # Run a single file
bun run test:coverage                # v8 coverage
```

**Important: use `bun run test`, not `bun test`.** Bare `bun test` invokes
Bun's built-in runner instead of Vitest. It silently half-works: it ignores
`vitest.config.ts` and the `// @vitest-environment` docblock, so the DOM
suite loses its globals (measured: 184 pass / 12 fail). Same gotcha as
slx-web.

- `vitest.config.ts` is standalone and does NOT load the `sveltekit()`
  plugin: there are no `.svelte` component tests here, so pulling Kit,
  varlock, Sentry and the adapter into every run would cost startup and buy
  nothing. Tests still resolve modules through Vite, which is the point of
  being on Vitest: `#lib/*` resolves exactly as it does in dev and build.
- Default environment is `node`. The only DOM-dependent suite
  (`visibilityTimer.test.ts`) opts in with a `// @vitest-environment
  happy-dom` docblock on line 1.
- Tests import explicitly from `"vitest"` (no `globals: true`).
- Bun-only test APIs are gone and must not come back: no `bun:test`
  imports, no `Bun.*` (use `node:crypto` etc.), no `import.meta.dir` (use
  `import.meta.dirname`), and no Bun matchers like `toStartWith`.
- `scripts/` still run under Bun via swamp and legitimately use `Bun.spawn`
  and `import.meta.main`; that is why `@types/bun` and the `bun` tsconfig
  type stay.

### Accessibility audit (`bun run test:a11y`)

Playwright + `@axe-core/playwright` (config: `playwright.config.ts`, spec:
`e2e/a11y.spec.ts`). It loads every static route plus the first detail page
behind each content index, runs axe with the WCAG 2.0/2.1/2.2 A and AA tags,
and fails on `serious` or `critical` violations; `minor`/`moderate` ones are
attached as annotations. Separate from Vitest (`e2e/` is outside its
`include`) and not a CI gate: CI has no secrets and the pages fetch CMS
content at request time. Run it locally before a UI change goes up: it
reuses a dev server on 5193 or starts `bun dev`. To audit a deployment,
set `A11Y_BASE_URL` (for production, run under varlock so `SMOKETEST_TOKEN`
is set; the spec sends it to www.lightningjar.com only). Needs Playwright's
Chromium once per machine: `bunx playwright install chromium`.

- A new route needs adding to `STATIC_ROUTES`; a new `[slug]` template
  needs its index in `DETAIL_INDEXES`.
- Card links: don't put `aria-labelledby` on an `<a>` whose visible text is
  more than the referenced heading (a meta line plus a title). The
  accessible name must contain the visible text (WCAG 2.5.3, axe
  `label-content-name-mismatch`); let the name come from the content.

## Environment Variables

Env vars are managed by **varlock**, not SvelteKit's `$env/*`. Source of truth is `.env.schema` (committed) with decorators like `@required`, `@sensitive`, `@type`, `@example`.

- **Reading vars**: `import { ENV } from "varlock/env"` then `ENV.VAR_NAME`. Do not use `$env/static/private`, `process.env.*`, or `import.meta.env.*`.
- **Adding a var**: add it to `.env.schema` with decorators, set its value in `.env.local` (gitignored) for dev or in Vercel for deploys.
- **Types**: `src/env.d.ts` is auto-generated by `varlock codegen` (wired into `prepare` / `check`) and gitignored.
- **Vite plugin order**: `varlockVitePlugin()` must come before `sentrySvelteKit()` and `sveltekit()` in `vite.config.ts`.

## Deployment

Deployed to Vercel. Configuration in `vercel.ts` (typed via `@vercel/config`) includes:
- CSP headers for security
- 301 redirects for legacy URLs
- No trailing slashes
- Build/install commands and output directory

**Weekly dependency updates (automated, straight to production).** The
swamp `deps-update` workflow (`ops/swamp/workflows/`, Tuesdays 14:00 UTC)
runs `scripts/deps-update.ts`. It moves exact pins, `^` ranges and
bare-major ranges (`^7`, lockfile only) to the newest same-line release
(same major; same minor under 0.x) that has been on npm at least 7 days.
**It runs no updated package code on this VM**: in its own worktree
(`~/projects/.worktrees/lj-website-deps`) it only rewrites `package.json`
and resolves `bun.lock` with `bun install --lockfile-only` under a scrubbed
environment. It then opens a `chore/deps-weekly-<date>` PR into production
that merges itself only when typecheck, biome and vitest
(`.github/workflows/ci.yml`), Socket's PR alerts and the Vercel preview all
end in success, and fast-forwards dev. Otherwise the PR stays open and the
email says why; the next run won't start while it's open. Majors and
too-new releases are listed in the email, never applied: do those by hand.
`bunfig.toml` sets the same 7-day `minimumReleaseAge` for every install
(Bun lets exact pins bypass it, which is why the script checks pins
itself). Dry run: `bun scripts/deps-update.ts --dry-run [--base <ref>]`.

**Branch protection.** Since 2026-11-10 the `project-production` ruleset
requires a pull request into `production` with typecheck, vitest, biome and
Vercel green. The repo admin role can bypass it, and Kevin keeps that bypass
on purpose for small direct fixes (a Sentry filter, a doc or content tweak,
a one-line bug fix with check and tests green locally): push those directly,
as before, and say in the report that the push bypassed the ruleset.
Anything larger (features, dependency changes, refactors) goes through a PR.

**A fourth CI job, `fallow audit`, is advisory.** On a pull request it runs Fallow over the changed files and shows what it finds in the job's log; it never fails the run. The gates are typecheck, biome and vitest.

**Vercel CI pilot (beta, since 2026-12-02), not a gate.** The same three
checks also run on Vercel CI, alongside GitHub Actions, to see whether it
can replace them. Turborepo (`turbo.json`, tasks tagged `ci`) runs the
`typecheck`, `lint:ci` and `test:ci` scripts, which mirror the jobs in
`ci.yml` and set `SKIP_VARLOCK=1` themselves. Run them locally with
`bunx turbo run typecheck lint:ci test:ci`. Fallow stays on GitHub only (it
needs the base branch and full history); builds stay on Vercel's normal
deploy. GitHub Actions remains the required check. Decided 2026-12-16: keep
both (Vercel CI as a second signal, not a gate); do not add Vercel CI to
the ruleset, or remove `ci.yml`, until adoption is revisited (triggers in
the doc). **`docs/vercel-ci-pilot.md` has the setup, results, findings
and the decision to make; add notable runs there.** `vercel ci` commands
fail in this checkout (the proxy remote is not GitHub to the CLI); that
document shows the workaround.

**CI has no secrets.** `.github/workflows/ci.yml` sets `SKIP_VARLOCK=1`,
which drops the varlock Vite plugin (`vite.config.ts`, the same switch as
stem-shovel), and runs `svelte-kit sync && svelte-check` rather than
`bun run check` (whose `varlock codegen` needs 1Password). A compromised
dependency running in CI therefore has no credentials to take. Never set
`SKIP_VARLOCK` for a build; Vercel builds always run varlock.

**Firewall bypass for probes.** Vercel's Security Checkpoint sometimes
challenges plain requests from this VM (403/429 with
`x-vercel-mitigated: challenge`), which looks like an outage but is not.
`scripts/smoke-prod.ts` sends the smoketest token (`SMOKETEST_TOKEN`, from the
1Password environment via varlock) as an `x-smoketest-token` header, and
only to `https://www.lightningjar.com`. A WAF custom rule ("Smoketest
bypass", action `bypass`, header equals the token AND method GET, first in
the list) lets it through. Same pattern as slx-web, but with a separate
token. When checking a deploy by hand, send that header, or check the
deployment in Vercel instead of polling the public domain in a loop.

Server runtime pinned to `nodejs24.x` via the adapter's `runtime` option in
`vite.config.ts`. Do not move this to a `config` export in
`src/hooks.server.ts`: adapters only read `config` from route files, so a
hooks export is silently ignored and the runtime falls back to whatever Node
version ran the build.

## Agent tooling

What an agent gets in this repository is declared here, not in anyone's
personal Claude Code settings (the rule is in `~/projects/CLAUDE.md`,
"Agent tooling"):

- `.claude/settings.json`: the plugins this project uses: Playwright (browser checks of pages); and the approval of the servers in `.mcp.json`
- `.mcp.json`: MCP servers: `replicator` (the blog CMS at replicator.lj.dev); `svelte` (Svelte's documentation and autofixer); `vercel` (where the site is deployed); `varlock-docs-mcp` (Varlock's documentation: read it before changing `.env.schema` or how the environment is loaded)

A plugin named there is enabled for the project but not downloaded: run
`claude plugin install <name>@<marketplace> --scope project` once per clone
(it re-indents `.claude/settings.json`: `git checkout -- .claude/settings.json`).

Add or remove a tool by editing these files in a pull request. Never install
one at user level for this project's sake.
