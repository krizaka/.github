# Architecture as code (ADR-027) — 2026-12-23

**8 / 18** active repositories in sync with `main` · **101** drift items · homes: 7 ok, 6 missing, 0 invalid.

Drift by kind: undocumented 95, phantom 0, reached 0, gone 0, missing 6, invalid 0. Read from krizaka/.github at `b5ed09f`, LikeC4 1.61.1, @krizaka/org 1.14.1.

| repository | commit | verdict | why |
| :-- | :-- | :-- | :-- |
| .github | `b5ed09f` | pass |  |
| folioviv | `f2c04ff` | fail | undocumented: folioviv is on main and no current element binds it; undocumented: folioviv/apps/desktop is on main and no current element binds it; undocumented: folioviv/apps/mobile is on main and no current element binds it (+2) |
| kridoc | `fb259a8` | pass |  |
| krizaka-agents-site | `cf8c137` | fail | undocumented: krizaka-agents-site is on main and no current element binds it |
| krizaka-blog | `03af5ff` | fail | undocumented: krizaka-blog is on main and no current element binds it; missing: krizaka-blog is the home of blog and has no docs/architecture/*.c4 |
| krizaka-com | `ee33e5b` | fail | undocumented: krizaka-com is on main and no current element binds it; missing: krizaka-com is the home of krizaka and has no docs/architecture/*.c4 |
| krizaka-java | `ca68f2b` | fail | undocumented: krizaka-java is on main and no current element binds it; undocumented: krizaka-java/krizaka-billing is on main and no current element binds it; undocumented: krizaka-java/krizaka-bom is on main and no current element binds it (+8) |
| krizaka-lab | `23c22c5` | pass |  |
| krizaka-rust | `698ef1f` | pass |  |
| krizaka-ts | `c40fc7f` | fail | undocumented: krizaka-ts is on main and no current element binds it; undocumented: krizaka-ts/packages/api-keys is on main and no current element binds it; undocumented: krizaka-ts/packages/architecture is on main and no current element binds it (+29) |
| krizaka-ui | `3854c5a` | fail | undocumented: krizaka-ui/apps/site is on main and no current element binds it; undocumented: krizaka-ui/apps/storybook is on main and no current element binds it; undocumented: krizaka-ui/packages/a11y-audit is on main and no current element binds it (+20) |
| krizaka-ui-builder | `76232ea` | fail | undocumented: krizaka-ui-builder is on main and no current element binds it; undocumented: krizaka-ui-builder/packages/core is on main and no current element binds it |
| sovkora | `4b77baf` | pass |  |
| verikora | `9e48048` | pass |  |

| system | home | model | repositories bound |
| :-- | :-- | :-- | --: |
| Blog | krizaka-blog | missing | 0 |
| Folioviv | folioviv | missing | 0 |
| Krizaka Java | krizaka-java | missing | 0 |
| Kridoc | kridoc | ok | 1 |
| Krizaka | krizaka-com | missing | 0 |
| Krizaka Lab | krizaka-lab | ok | 1 |
| Krizaka platform | .github | ok | 2 |
| Krizaka Rust | krizaka-rust | ok | 1 |
| Sovkora | sovkora | ok | 2 |
| Krizaka TypeScript | krizaka-ts | missing | 0 |
| Krizaka UI | krizaka-ui | missing | 0 |
| Verikora | verikora | ok | 1 |
