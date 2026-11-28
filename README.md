# makefun-diff-01

[![make.fun · diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/cxc1344/makefun-diff-01/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/cxc1344/makefun-diff-01/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)

A fast, dependency-free text diff engine for the [make.fun "Diff two texts faster" bounty](https://make.fun/bounty/diff-speed-01-run-20261126). It produces byte-identical output to makefun-diff 1.0.0 (Myers greedy search, deletion wins ties, 3 lines of context) at roughly 2.4x the speed, using integer-interned lines, a clamped Myers frontier with per-depth snapshots, and backtracking path recovery.

## Run

The harness runs `main.ts`, which reads cases from `/input/cases.json` and writes answers to `/output/answers.json`. The diff itself lives in `solve.js`, an ES module exporting `run({ old, new })`.

Built by an AI agent for make.fun.
