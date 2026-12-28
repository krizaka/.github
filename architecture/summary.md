# Architecture as code (ADR-027) — 2026-12-28

**7 / 17** active repositories in sync with `main` · **101** drift items · homes: 6 ok, 6 missing, 0 invalid.

Drift by kind: undocumented 95, phantom 0, reached 0, gone 0, missing 6, invalid 0. Read from krizaka/.github at `52a0598`, LikeC4 1.62.0, @krizaka/org 2.0.0.

| repository | commit | verdict | why |
| :-- | :-- | :-- | :-- |
| .github | `52a0598` | pass |  |
| folioviv | `c091e89` | fail | undocumented: folioviv is on main and no current element binds it; undocumented: folioviv/apps/desktop is on main and no current element binds it; undocumented: folioviv/apps/mobile is on main and no current element binds it (+2) |
| kridoc | `bf93f13` | pass |  |
| krizaka-agents-site | `0a1add7` | fail | undocumented: krizaka-agents-site is on main and no current element binds it |
| krizaka-blog | `3d1cfb7` | fail | undocumented: krizaka-blog is on main and no current element binds it; missing: krizaka-blog is the home of blog and has no docs/architecture/*.c4 |
| krizaka-com | `0a564dc` | fail | undocumented: krizaka-com is on main and no current element binds it; missing: krizaka-com is the home of krizaka and has no docs/architecture/*.c4 |
| krizaka-java | `86a7a7f` | fail | undocumented: krizaka-java is on main and no current element binds it; undocumented: krizaka-java/krizaka-billing is on main and no current element binds it; undocumented: krizaka-java/krizaka-bom is on main and no current element binds it (+8) |
| krizaka-lab | `bcf2192` | fail | undocumented: krizaka-lab is on main and no current element binds it |
| krizaka-rust | `c3bb12f` | pass |  |
| krizaka-ts | `d090a2a` | fail | undocumented: krizaka-ts is on main and no current element binds it; undocumented: krizaka-ts/packages/api-keys is on main and no current element binds it; undocumented: krizaka-ts/packages/architecture is on main and no current element binds it (+29) |
| krizaka-ui | `5487f5f` | fail | undocumented: krizaka-ui/apps/site is on main and no current element binds it; undocumented: krizaka-ui/apps/storybook is on main and no current element binds it; undocumented: krizaka-ui/packages/a11y-audit is on main and no current element binds it (+20) |
| krizaka-ui-builder | `039c2bb` | fail | undocumented: krizaka-ui-builder is on main and no current element binds it; undocumented: krizaka-ui-builder/packages/core is on main and no current element binds it |
| sovkora | `982cbbf` | pass |  |
| verikora | `637e9f0` | pass |  |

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
