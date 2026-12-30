# Contributing Guide

Thank you for investing your time in contributing to find-layer.

If you have any questions, feel free to reach out to [@sadmann17](https://x.com/sadmann17).

## Project Structure

- `apps/docs`: the Next.js and Fumadocs site.
- `packages/find-layer/src`: the library. `core` holds the text layer, `search` holds app search and its worker, and `adapters` connects virtualizers. Each framework has its own folder.
- `packages/config`: shared TypeScript settings for the library and docs.
- `packages/find-layer/test/unit`: unit tests that run in headless Chromium and Firefox.
- `packages/find-layer/test/types`: type tests for the integration examples.
- `packages/find-layer/test/find`: the harness that drives the browser's real find bar.
- `packages/find-layer/test/page`: the test page.
- `packages/find-layer/bench`: benchmark scripts and the pages they load in `fixtures/`.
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

Use Node 24 for the tests and benchmarks. Node strips the types when it runs the scripts.

```shell
pnpm install
pnpm --filter=find-layer exec playwright install chromium firefox
```

### Run the docs

```shell
pnpm dev
```

Turbo builds the library and generates the Fumadocs index before starting Next.js.
Edit the guides in `apps/docs/content/docs`.

### Build and open the test page

From the workspace root, run the following commands.

```shell
pnpm turbo build --filter=find-layer
npx serve packages/find-layer/test/page
```

### Check your changes

```shell
pnpm check
pnpm test
pnpm build
```

Changes to how text is cut, hidden or revealed should also pass the real find bar harness, which needs an X server such as Xvfb:

```shell
xvfb-run -a -s "-screen 0 1400x1000x24" pnpm test:find chromium 10000
xvfb-run -a -s "-screen 0 1400x1000x24" pnpm test:find firefox 10000
```

On a Mac, the same scenarios run in Safari, and the unit tests in Playwright's WebKit. The Safari harness needs Accessibility access for the terminal, and takes over the keyboard while it runs:

```shell
node packages/find-layer/test/find/safari.ts 100000 order,drawn,edges,deep,handoff
BROWSERS=webkit pnpm --filter=find-layer test:unit
```

### Bundle size

`pnpm test` fails when an import grows past its limit in `packages/find-layer/test/bundle-size.ts`. The limits cover what an app downloads: the core, a React list, a list with `mouseSelection`, a grid with `appText()` and a chat. Each adapter and framework is limited by what it adds to the core. The Test check's summary on a pull request shows what each import gained or lost.

- Raising a limit takes one dated line in the pull request that says why, such as `2027-01-15: React chat 32.6 to 33.1 kB, keeps the highlight when a message is edited`, and the maintainer's approval.
- After each minor release, limits come down to the new size plus about 1 kB, or 0.5 kB for an adapter or framework.
- A React list never passes 25 kB without a separate decision.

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
Scope your commit to the part of the codebase that is affected, such as `core`, `search`, `react`, `tanstack-virtual`, `test`, `bench`, `lint`, `ci` or `deps`.

Examples:

```shell
git commit -m "fix(core): keep the find highlight on rows cut after a match"
git commit -m "feat(search): count matches in rows that aren't loaded"
```

### Create a pull request

When you're finished pushing your changes, open a pull request. Its title uses the same format, since pull requests are squash-merged.
