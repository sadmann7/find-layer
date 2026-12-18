# Contributing Guide

Thank you for investing your time in contributing to find-layer.

If you have any questions, feel free to reach out to [@sadmann17](https://x.com/sadmann17).

## Project Structure

- `src`: the library. `text-layer.ts` is the core, `search` is app search and its worker, and `adapters` holds the TanStack Virtual, virtua, react-window and React adapters.
- `test/unit`: unit tests that run in headless Chromium and Firefox.
- `test/types`: type tests for the README's examples.
- `test/find`: the harness that drives the browser's real find bar.
- `site`: the test page.
- `pages` and `bench`: the benchmark pages and scripts.
- `docs`: Safari notes and the platform asks.
- `lint`: the repo's oxlint rules.

`AGENTS.md` has the full conventions.

## Getting started

### Clone the project

```shell
git clone https://github.com/sadmann7/find-layer
cd find-layer
```

### Create a new branch

```shell
git checkout -b sadman/grid-columns
```

### Install dependencies

```shell
pnpm install
pnpm exec playwright install chromium firefox
```

### Build and open the test page

```shell
pnpm build
npx serve site
```

### Check your changes

```shell
pnpm typecheck
pnpm test
pnpm build
```

Changes to how text is cut, hidden or revealed should also pass the real find bar harness, which needs an X server such as Xvfb:

```shell
xvfb-run -a -s "-screen 0 1400x1000x24" node test/find/run.mjs chromium 10000
xvfb-run -a -s "-screen 0 1400x1000x24" node test/find/run.mjs firefox 10000
```

### Commit your changes

When committing your changes, use the following format:

```text
<type>(<scope>): <description>
```

**Types:**

- `feat` : a new feature
- `fix` : a bug fix
- `refactor` : code change that is neither a feature nor a bug fix
- `perf` : performance improvement
- `style` : formatting, missing semicolons, etc. (no logic change)
- `test` : adding or updating tests
- `docs` : documentation changes only
- `chore` : build process, dependency updates, tooling
- `ci` : continuous integration changes

**Scope:**
Scope your commit to the part of the codebase that is affected, such as `core`, `search`, `react`, `tanstack-virtual`, `site`, `bench`, `lint`, `ci` or `deps`.

Examples:

```shell
git commit -m "fix(core): keep the find highlight on rows cut after a match"
git commit -m "feat(search): count matches in rows that aren't loaded"
```

### Create a pull request

When you're finished pushing your changes, open a pull request. Its title uses the same format, since pull requests are squash-merged.
