# Large lists

Build the baseline commit on `origin/main` with `pnpm --filter=find-layer build` and copy
`bench/fixtures/lib` to `bench/fixtures/lib-base`. Build the candidate, then
run this from the package directory on Linux with Xvfb and XTEST.

```sh
xvfb-run -a -s "-screen 0 1400x1000x24" node bench/scale.ts results/scale.jsonl 4
node bench/scale-table.ts results/scale.jsonl
```

Use a fresh output path. The script appends one JSON line per fresh browser.
Each round alternates which build runs first. Both builds use the same fixture
and three searchable cells. Fixed rows are 16 px. Variable rows alternate
between 14 and 18 px, keeping a million rows below the native Find limit
on a 1x display.

- `buildMs` excludes data generation. `nodes` counts group elements and
  their child nodes before scrolling. `scroll` samples 2,000 ms from the midpoint at 80 px per frame.
- `first` and `next` measure milliseconds to the expected block's
  `beforematch` after typing `mangotrio` or pressing Enter. The script waits
  for the expected row to come into view. Native counting can still be in
  progress when Enter arrives.
- `ready` and `searching` sample resident memory before scrolling and after the
  second match. The largest process can be the browser itself. Summed RSS
  includes shared pages more than once.
- After Escape, `edit` averages 500 updates to one note 50 rows past 90% of the list.
  `append`, `drop` and `insert` time the layer calls for 1,000 rows at the
  end of a partially filled group, then an insertion at that same note. Times exclude the array splice and include
  synchronous layout.

Compare medians and ranges within each browser, size and height model.

Set `ROWS=1000000`, `BROWSERS=chromium` or `FIXED_ONLY=1` to narrow the
matrix. With `NOTES_ONLY=1`, both arms load the candidate build and only the second configuration uses
`searchable: [false, false, true]`. This compares two product choices.
The fixture draws the other columns in the visible rows. Native Find cannot search
their offscreen values.

With `ARIA_HIDDEN=1`, both builds hide the layer from screen readers, which lets
Chromium leave the rows in view uncut.

Each line includes the bundle SHA-256. `firstFrame` and `nextFrame` include
the time until an animation frame sees the expected row in the viewport.
They do not wait for the count to settle or measure display hardware.

The first matching prefix can trigger `beforematch` before the browser
processes the last key. Keys use zero inter-character delay. The offscreen
edit excludes visible spacer measurement. Firefox rounds short operations to
whole milliseconds here, so treat small differences at 10,000 rows as noise.
`contentMiB` estimates the largest renderer or content process using the
command-line filter in `memory.ts`. The native count can still be changing at
the second memory sample.

`bench/dense.ts` takes the same two builds and searches for a word in every row.
It times a search typed over an older one, then far jumps, scrolling, Next and
Previous with the matches open.

```sh
xvfb-run -a -s "-screen 0 1400x1000x24" node bench/dense.ts results/dense.jsonl 4 chromium 100000
```

# Wrapped text

`bench/chat.ts` times a plain chat with `wrapText` against the build in
`lib-base`, where every message is its own one-row block. `bench/chat-find.ts`
searches the React chat with the real find bar and fails when the highlight's
pixels aren't on the app's word.

```sh
xvfb-run -a -s "-screen 0 1400x1000x24" node bench/chat.ts chromium results/chat.jsonl 4 "main=variant=main&n=10000" "wrap=variant=wrap&n=10000"
xvfb-run -a -s "-screen 0 1400x1000x24" node bench/chat-find.ts chromium results/chat steps tall known stream
```

## Wide grids

After building the package, run `node bench/wide.ts` from the package directory.
It compares 3 and 200 searchable columns over 10,000 rows in headless Chromium
and Firefox. Each case jumps down the grid in 40 frames,
scrolling sideways when the columns overflow. It checks that the last cell's
text is in view. Each JSON line includes the bundle hash, frame intervals and
node counts before and after scrolling. Chromium can finish splitting rows
during the run. Compare builds on the same machine and browser version.

## Everyday sizes

`bench/everyday` mounts a React list, a six-column grid and a chat with and
without the published package, and times mounting, one edit, scrolling, memory
and the first match in the real find bar. `chat` draws Markdown and `text` draws
the same messages as plain text.

```sh
mkdir -p bench/tmp/npm && npm pack find-layer@0.8.1 --pack-destination bench/tmp/npm
tar xzf bench/tmp/npm/find-layer-0.8.1.tgz -C bench/tmp/npm
node bench/everyday/build.ts npm bench/tmp/npm/package
xvfb-run -a -s "-screen 0 1400x1000x24" node bench/everyday/run.ts results/everyday.jsonl chromium:npm:grid:2000:1:1 chromium:npm:grid:2000:0:1
node bench/everyday/table.ts results/everyday.jsonl
```

A case is `browser:build:app:rows:layer:cpu`. A CPU of 4 slows Chromium's main
thread 4 times. Alternate which side runs first, and run nothing else beside it.
Mount, edit and scroll times are main-thread work, with layout and paint but
without the wait for the next frame.
