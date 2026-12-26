# Review

find-layer sits under someone else's list and the browser's find bar. A mistake here doesn't throw: the find bar jumps to the wrong row, loses its highlight, counts wrong or stops finding text, and only in one engine. Treat any change to how text nodes are cut, joined, hidden or revealed as risky until a real find bar has run over it.

## Checks

- `pnpm check`, `pnpm test`, `pnpm build`.
- `pnpm test:find` in Chromium and Firefox under an X server when `packages/find-layer/src/core/text-layer.ts`, an adapter or the test page changes. CI runs the order, drawn, edges, deep and handoff scenarios in Safari and the unit tests in Playwright's WebKit on a macOS runner, but only for merge batches, pushes to `main`, changes to those jobs' setup and PRs with the `mac` label; the rest of the Safari checklist still needs a Mac, so say when a change needs it.

## What to look for

- **Text nodes stay put.** A text node the find bar may hold a match in is never moved, replaced or re-created, including through `moveBefore()`, `textContent` or `innerHTML` on its parents. Only `splitText` and `normalize()` on hidden blocks that are not WebKit fragment targets are safe.
- **Engine paths.** Blink, Gecko and WebKit each have their own branches for reveal, scroll and highlight. A fix in one engine's path must not change another's, and detection must work without `navigator.userAgentData`.
- **Rows that change.** Appends, edits, async rows, column and block size changes must keep the layer's order and the cells' columns right after mount, not only on first render.
- **Public API and adapters.** Exports in `package.json`, the API guides and the type tests move together. Adapters stay dependency-free and accept any compatible virtualizer instance.
- **Accessibility.** Hidden text must not double what a screen reader reads; `ariaHidden` and the screen reader test cover the recommended grid.
- **Claims match runs.** Numbers and pass counts in the README and `apps/docs` come from a run at the stated version.

## Skip

- `pnpm-lock.yaml`, `packages/find-layer/bench/fixtures/vendor`, `packages/find-layer/test/page/recorded.json` and anything the formatter or lint already enforces.

## Format

- Start with a count: `N important, N nit, N pre-existing`. Say plainly when nothing needs fixing.
- Every finding gives `file:line` and the input or state that breaks.
- At most three nits.
