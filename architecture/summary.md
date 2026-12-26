# Architecture as code (ADR-027) — 2026-12-26

**7 / 17** active repositories in sync with `main` · **101** drift items · homes: 6 ok, 6 missing, 0 invalid.

Drift by kind: undocumented 95, phantom 0, reached 0, gone 0, missing 6, invalid 0. Read from krizaka/.github at `088a49b`, LikeC4 1.61.1, @krizaka/org 1.15.0.

| repository | commit | verdict | why |
| :-- | :-- | :-- | :-- |
| .github | `088a49b` | pass |  |
| folioviv | `3b21d7c` | fail | undocumented: folioviv is on main and no current element binds it; undocumented: folioviv/apps/desktop is on main and no current element binds it; undocumented: folioviv/apps/mobile is on main and no current element binds it (+2) |
| kridoc | `549786a` | pass |  |
| krizaka-agents-site | `e939441` | fail | undocumented: krizaka-agents-site is on main and no current element binds it |
| krizaka-blog | `20544e4` | fail | undocumented: krizaka-blog is on main and no current element binds it; missing: krizaka-blog is the home of blog and has no docs/architecture/*.c4 |
| krizaka-com | `0fe4ea5` | fail | undocumented: krizaka-com is on main and no current element binds it; missing: krizaka-com is the home of krizaka and has no docs/architecture/*.c4 |
| krizaka-java | `0ea1faa` | fail | undocumented: krizaka-java is on main and no current element binds it; undocumented: krizaka-java/krizaka-billing is on main and no current element binds it; undocumented: krizaka-java/krizaka-bom is on main and no current element binds it (+8) |
| krizaka-lab | `3a01e14` | fail | undocumented: krizaka-lab is on main and no current element binds it |
| krizaka-rust | `16a3cef` | pass |  |
| krizaka-ts | `83f2b87` | fail | undocumented: krizaka-ts is on main and no current element binds it; undocumented: krizaka-ts/packages/api-keys is on main and no current element binds it; undocumented: krizaka-ts/packages/architecture is on main and no current element binds it (+29) |
| krizaka-ui | `2064886` | fail | undocumented: krizaka-ui/apps/site is on main and no current element binds it; undocumented: krizaka-ui/apps/storybook is on main and no current element binds it; undocumented: krizaka-ui/packages/a11y-audit is on main and no current element binds it (+20) |
| krizaka-ui-builder | `79d0dd8` | fail | undocumented: krizaka-ui-builder is on main and no current element binds it; undocumented: krizaka-ui-builder/packages/core is on main and no current element binds it |
| sovkora | `0ea257a` | pass |  |
| verikora | `12ef986` | pass |  |

| system | home | model | repositories bound |
| :-- | :-- | :-- | --: |
| Blog | krizaka-blog | missing | 0 |
| Folioviv | folioviv | missing | 0 |
| Krizaka Java | krizaka-java | missing | 0 |
| Kridoc | kridoc | ok | 1 |
| Krizaka | krizaka-com | missing | 0 |
| Krizaka platform | .github | ok | 2 |
| Krizaka Rust | krizaka-rust | ok | 1 |
| Sovkora | sovkora | ok | 2 |
| Krizaka TypeScript | krizaka-ts | missing | 0 |
| Krizaka UI | krizaka-ui | missing | 0 |
| Verikora | verikora | ok | 1 |
