# Architecture as code (ADR-027) — 2026-12-18

**8 / 18** active repositories in sync with `main` · **101** drift items · homes: 7 ok, 6 missing, 0 invalid.

Drift by kind: undocumented 95, phantom 0, reached 0, gone 0, missing 6, invalid 0. Read from krizaka/.github at `1436aae`, LikeC4 1.61.1, @krizaka/org 1.14.1.

| repository | commit | verdict | why |
| :-- | :-- | :-- | :-- |
| .github | `1436aae` | pass |  |
| folioviv | `bccd085` | fail | undocumented: folioviv is on main and no current element binds it; undocumented: folioviv/apps/desktop is on main and no current element binds it; undocumented: folioviv/apps/mobile is on main and no current element binds it (+2) |
| kridoc | `b331e5e` | pass |  |
| krizaka-agents-site | `fb55a3c` | fail | undocumented: krizaka-agents-site is on main and no current element binds it |
| krizaka-blog | `357fa68` | fail | undocumented: krizaka-blog is on main and no current element binds it; missing: krizaka-blog is the home of blog and has no docs/architecture/*.c4 |
| krizaka-com | `42f8ca6` | fail | undocumented: krizaka-com is on main and no current element binds it; missing: krizaka-com is the home of krizaka and has no docs/architecture/*.c4 |
| krizaka-java | `ae2cfe5` | fail | undocumented: krizaka-java is on main and no current element binds it; undocumented: krizaka-java/krizaka-billing is on main and no current element binds it; undocumented: krizaka-java/krizaka-bom is on main and no current element binds it (+8) |
| krizaka-lab | `a1164f2` | pass |  |
| krizaka-rust | `e680e45` | pass |  |
| krizaka-ts | `d8f16d5` | fail | undocumented: krizaka-ts is on main and no current element binds it; undocumented: krizaka-ts/packages/api-keys is on main and no current element binds it; undocumented: krizaka-ts/packages/architecture is on main and no current element binds it (+29) |
| krizaka-ui | `45bd0c8` | fail | undocumented: krizaka-ui/apps/site is on main and no current element binds it; undocumented: krizaka-ui/apps/storybook is on main and no current element binds it; undocumented: krizaka-ui/packages/a11y-audit is on main and no current element binds it (+20) |
| krizaka-ui-builder | `90711b1` | fail | undocumented: krizaka-ui-builder is on main and no current element binds it; undocumented: krizaka-ui-builder/packages/core is on main and no current element binds it |
| sovkora | `60f3bf1` | pass |  |
| verikora | `978e90f` | pass |  |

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
