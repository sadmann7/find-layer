# Agents

## Comments

Default to no comment. Write one only for a constraint, an external quirk, or an invariant the code can't show, in one line where you can and four at most. Don't restate names, narrate steps, record history, or explain the fix you just made; the PR carries that.

- Full sentences ending with a full stop, including notes after code on the same line.
- No required verb form, and no "we" or "our".
- JSDoc only on the public API (props, options, hooks and functions users import): one sentence, no types, no empty `@param` or `@returns`. Components and parts get none, and neither do internal helpers, even ones another file imports.
- A `TODO:` links the issue that tracks it. No bare `#123`.
- No section dividers, commented-out code, or test step labels.

`find-layer/comment-style` in `lint/comment-style.ts` enforces the mechanical parts.

## Project

find-layer makes the browser's own Cmd/Ctrl+F find text in virtual lists, grids, chat logs and canvas apps. It keeps every row's text in the page inside `hidden="until-found"` blocks and cuts only the rows in view into cells, so the virtualizer keeps drawing the chrome underneath.

The library, tests, and benchmarks live in `packages/find-layer`. Paths below are relative to that package.

- `src/core`: the text layer. `src/wrap`: the layer for text that wraps, in its own export so other apps don't load it. `src/search`: app search and its worker. `src/mouse-selection`: selecting text with the mouse. `src/app-text`: keeping the text an app draws itself. `src/adapters`: TanStack Virtual, virtua and react-window. React, Vue, Svelte, Solid and Angular each have a folder under `src`.
- `test/unit`: unit tests in headless Chromium and Firefox (`pnpm test`). `test/types`: type tests for the integration examples.
- `test/find/run.ts`: drives the real find bar through XTEST on an X server. `test/find/safari.ts`: drives Safari's find bar through System Events on a Mac. `test/find/home-chat.ts`: drives the find bar over the chat on the docs home page, and `home-chat-latest.ts` checks its Latest button right after a jump. `bench`: benchmarks and capture scripts.
- `test/page`: the test page, and `chat.html`, a React chat with Markdown and streaming. `bench/fixtures`: pages used by the benchmarks, including the Apache-2.0 UI SDK comparison in `bench/fixtures/vendor`.

Long browser sweeps can run on GitHub Actions: push a branch named `agent-jobs/<topic>` with an `.agent-jobs.json`, as `.github/workflows/agent-jobs.yml` describes. For Safari, add `"mac": true` to the job instead of changing `safari-ci.sh` on a PR. The run is green once every job has run, even with failed tests: those turn their own job red and are listed in its summary, so read the jobs, not the run. The branch and its logs are public. Timings don't belong there, because runner speed varies.

At the workspace root, `apps/docs` is the Next.js and Fumadocs site.

## Rules

- Never move or replace a text node the find bar may hold a match in. Cut with `splitText` and join with `normalize()` only in hidden blocks that are not WebKit fragment targets.
- The package has no runtime dependencies. Adapters read the instance they're given and import nothing from the virtualizers, not even types.
- Raw benchmark output and recordings go in `results/` or `bench/tmp/`, which stay out of git.
- A claim in the README about a browser needs a run behind it. Say which browser and version, and when a result is from before the current version.
- Never raise a size limit in `test/bundle-size.ts` on your own. `CONTRIBUTING.md` says what a raise takes.
