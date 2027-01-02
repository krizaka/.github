# Architecture as code (ADR-027) — 2027-01-02

**7 / 16** active repositories in sync with `main` · **102** drift items · homes: 6 ok, 6 missing, 0 invalid.

Drift by kind: undocumented 96, phantom 0, reached 0, gone 0, missing 6, invalid 0. Read from krizaka/.github at `1b2124d`, LikeC4 1.62.0, @krizaka/org 2.2.0.

| repository | commit | verdict | why |
| :-- | :-- | :-- | :-- |
| .github | `1b2124d` | pass |  |
| folioviv | `7f58215` | fail | undocumented: folioviv is on main and no current element binds it; undocumented: folioviv/apps/desktop is on main and no current element binds it; undocumented: folioviv/apps/mobile is on main and no current element binds it (+2) |
| kridoc | `b278369` | pass |  |
| krizaka-agents-site | `61eb1a7` | fail | undocumented: krizaka-agents-site is on main and no current element binds it |
| krizaka-blog | `bccc1eb` | fail | undocumented: krizaka-blog is on main and no current element binds it; missing: krizaka-blog is the home of blog and has no docs/architecture/*.c4 |
| krizaka-com | `ee54d86` | fail | undocumented: krizaka-com is on main and no current element binds it; missing: krizaka-com is the home of krizaka and has no docs/architecture/*.c4 |
| krizaka-java | `92d03d7` | fail | undocumented: krizaka-java is on main and no current element binds it; undocumented: krizaka-java/krizaka-billing is on main and no current element binds it; undocumented: krizaka-java/krizaka-bom is on main and no current element binds it (+8) |
| krizaka-rust | `0b44445` | pass |  |
| krizaka-ts | `4122fba` | fail | undocumented: krizaka-ts is on main and no current element binds it; undocumented: krizaka-ts/packages/api-keys is on main and no current element binds it; undocumented: krizaka-ts/packages/architecture is on main and no current element binds it (+30) |
| krizaka-ui | `19f3efd` | fail | undocumented: krizaka-ui/apps/site is on main and no current element binds it; undocumented: krizaka-ui/apps/storybook is on main and no current element binds it; undocumented: krizaka-ui/packages/a11y-audit is on main and no current element binds it (+20) |
| krizaka-ui-builder | `039c2bb` | fail | undocumented: krizaka-ui-builder is on main and no current element binds it; undocumented: krizaka-ui-builder/packages/core is on main and no current element binds it |
| sovkora | `3963edb` | pass |  |
| verikora | `c3b9b80` | pass |  |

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
