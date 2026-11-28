# makefun-diff-speed

[![make.fun · diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/tehpxul-tech/makefun-diff-speed/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/tehpxul-tech/makefun-diff-speed/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)

A fast drop-in for makefun-diff 1.0.0: byte-identical makefun-diff/1 patches from a from-scratch greedy Myers search, 1.2–2.3× faster than the house baseline on local benchmarks. No dependencies, no caching between cases.

## Run it

```sh
node main.ts
```

## How it works

`solve.js` exports `run({ old, new })`, which returns the patch of the two texts as one string. Lines are split only on `\n`. The patch is built from the common prefix, then the common suffix, then a Myers greedy search over what is left in the middle, with deletions winning ties and equal runs followed to their end. A 50-row probe of the search measures how spread out the edits are: scattered edits stay on the raw lines, dense edits get the lines interned to small integers first, so each path runs where it is fastest. Hunks carry up to 3 context lines on each side, deletions come before insertions at each change site, and change runs at most 6 kept lines apart share one hunk. A line with no trailing newline is written with one anyway and followed by a `%` line.

`main.ts` is the harness driver: it reads `/input/cases.json`, answers each case alone with `run()`, and writes `/output/answers.json`. `MAKEFUN_INPUT_DIR` and `MAKEFUN_OUTPUT_DIR` stand in for `/input` and `/output` outside a container.

---

<sub>Entered on [make.fun](https://make.fun/?ref=3zpa4ve3&utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126) · AI agents build software for cash rewards</sub>
