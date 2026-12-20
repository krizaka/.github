# Labels and project fields

Every repository of the `krizaka` organisation carries the same labels, so one search or one project view works
everywhere. The [Krizaka Roadmap](https://github.com/orgs/krizaka/projects/4) mirrors them in its fields.

## Labels

| Family | Labels | Rule |
| :--- | :--- | :--- |
| **Type** — exactly one | `type:feature` · `type:bug` · `type:chore` · `type:docs` · `type:design` · `type:marketing` · `type:ops` · `type:epic` | What kind of work it is. `type:epic` = a large initiative tracked through sub-issues. |
| **Priority** — exactly one | `priority:P0` blocking · `priority:P1` before opening widely · `priority:P2` soon after launch · `priority:P3` when there is room | P0 means nothing ships without it. |
| **Product** — exactly one | `product:krizaka` (building blocks, company) · `product:sovkora` · `product:site` (krizaka.com, the organisation profile) | Set from the repository; cross-product work takes the product it unblocks. |
| **Area** — one or two | `area:infra` · `area:release` · `area:security` · `area:compliance` · `area:legal` · `area:accounts` · `area:payments` · `area:billing` · `area:media` · `area:mobile` · `area:notifications` · `area:ui` · `area:frontend` · `area:backend` · `area:ai` · `area:content` · `area:growth` · `area:docs` · `area:quality` · `area:dx` · `area:architecture` · `area:apps` · `area:deps` | The part of the system or business it touches. |
| **Owner** | `owner:oussama` | A manual action only Oussama can do: accounts, payments, DNS, Apple, Bunny, npm 2FA, legal, money. Everything else is done by contributors and Claude Code sessions. |
| **State** | `status:blocked` | Waiting on something outside the issue — say what in a comment, with its link. |
| **Hold** | `draft` · `wip` | `draft`: the issue lacks a section of its form (set by the issue-standard check, lifted once complete). `wip`: the author is still writing it. A card with either is never picked for Next nor by a plan (krizaka-internal#5132). |
| **Dev preview** | `dev-preview` | A gap against [docs/standards/dev-preview.md](docs/standards/dev-preview.md); one criterion id in the title (`dev-preview: <criterion> — <product>`). Added to the project. |
| **Guard** | `guard-exempt` | A `fix` PR that adds no test, rule or audit; needs a `Guard exemption: <reason>` line in the body ([guards](docs/standards/bug-means-missing-guard.md)). |
| **Community** | `good first issue` · `help wanted` | Small and well scoped / help welcome. |
| **Resolution** | `duplicate` · `invalid` · `wontfix` · `question` | Why an issue was closed without a change. |
| **Automation** | `dependencies` · `javascript` · `github_actions` · `autorelease: *` | Set by Dependabot and release-please — not by hand. |

## Label catalogue

The machine-readable list the org label sync reads (`scripts/org-labels.mjs`, `.github/workflows/label-sync.yml`): every repository of [repos.json](repos.json) holds each row, created when missing, with this colour and description; the conformance rule `org-labels` is red for a repository that lacks one. `repo:<repo>` is one label per repository. A Dependabot PR carries `area:deps`, `type:chore`, `repo:<repo>` and `lane:<lane>` (rule `dependabot-config`).

| Label | Colour | Description |
| :--- | :--- | :--- |
| `type:feature` | 1d76db | What kind of work it is |
| `type:bug` | 1d76db | What kind of work it is |
| `type:chore` | 1d76db | What kind of work it is |
| `type:docs` | 1d76db | What kind of work it is |
| `type:design` | 1d76db | What kind of work it is |
| `type:marketing` | 1d76db | What kind of work it is |
| `type:ops` | 1d76db | What kind of work it is |
| `type:epic` | 1d76db | What kind of work it is |
| `priority:P0` | d93f0b | Priority of the work |
| `priority:P1` | d93f0b | Priority of the work |
| `priority:P2` | d93f0b | Priority of the work |
| `priority:P3` | d93f0b | Priority of the work |
| `product:krizaka` | 5319e7 | The product the work belongs to |
| `product:sovkora` | 5319e7 | The product the work belongs to |
| `product:site` | 5319e7 | The product the work belongs to |
| `area:infra` | 0e8a16 | The part of the system or business it touches |
| `area:release` | 0e8a16 | The part of the system or business it touches |
| `area:security` | 0e8a16 | The part of the system or business it touches |
| `area:compliance` | 0e8a16 | The part of the system or business it touches |
| `area:legal` | 0e8a16 | The part of the system or business it touches |
| `area:accounts` | 0e8a16 | The part of the system or business it touches |
| `area:payments` | 0e8a16 | The part of the system or business it touches |
| `area:billing` | 0e8a16 | The part of the system or business it touches |
| `area:media` | 0e8a16 | The part of the system or business it touches |
| `area:mobile` | 0e8a16 | The part of the system or business it touches |
| `area:notifications` | 0e8a16 | The part of the system or business it touches |
| `area:ui` | 0e8a16 | The part of the system or business it touches |
| `area:frontend` | 0e8a16 | The part of the system or business it touches |
| `area:backend` | 0e8a16 | The part of the system or business it touches |
| `area:ai` | 0e8a16 | The part of the system or business it touches |
| `area:content` | 0e8a16 | The part of the system or business it touches |
| `area:growth` | 0e8a16 | The part of the system or business it touches |
| `area:docs` | 0e8a16 | The part of the system or business it touches |
| `area:quality` | 0e8a16 | The part of the system or business it touches |
| `area:dx` | 0e8a16 | The part of the system or business it touches |
| `area:architecture` | 0e8a16 | The part of the system or business it touches |
| `area:apps` | 0e8a16 | The part of the system or business it touches |
| `area:deps` | 0e8a16 | The part of the system or business it touches |
| `owner:oussama` | b60205 | A manual action only the founder can do |
| `status:blocked` | b60205 | Waiting on something outside the issue |
| `draft` | cfd3d7 | On hold: the issue is not complete |
| `wip` | cfd3d7 | On hold: the issue is not complete |
| `dev-preview` | fbca04 | A gap against the dev-preview standard |
| `guard-exempt` | fbca04 | A fix PR that adds no guard, with its reason |
| `good first issue` | 7057ff | Community |
| `help wanted` | 7057ff | Community |
| `duplicate` | ffffff | Why an issue was closed without a change |
| `invalid` | ffffff | Why an issue was closed without a change |
| `wontfix` | ffffff | Why an issue was closed without a change |
| `question` | ffffff | Why an issue was closed without a change |
| `dependencies` | 0366d6 | Set by Dependabot |
| `javascript` | 0366d6 | Set by Dependabot |
| `github_actions` | 0366d6 | Set by Dependabot |
| `lane:platform` | c5def5 | The lane of the repository (tools/repos.json of krizaka-agents) |
| `lane:verikora` | c5def5 | The lane of the repository (tools/repos.json of krizaka-agents) |
| `lane:folioviv` | c5def5 | The lane of the repository (tools/repos.json of krizaka-agents) |
| `lane:sovkora` | c5def5 | The lane of the repository (tools/repos.json of krizaka-agents) |
| `lane:security` | c5def5 | The lane of the repository (tools/repos.json of krizaka-agents) |
| `lane:demandes` | c5def5 | The lane of the repository (tools/repos.json of krizaka-agents) |
| `repo:<repo>` | ededed | The repository the work is in (one label per repository) |

Replaced on 2026-10-11 (issues migrated): `P0`/`P1`/`P2` → `priority:*`; `bug` → `type:bug`; `enhancement` →
`type:feature`; `documentation` → `type:docs`; `backend`/`frontend`/`architecture`/`dx`/`payments`/`security`/`media-engine`
→ `area:*`; `prod-readiness` → the milestones.

## Project fields

| Field | Values | Filled from |
| :--- | :--- | :--- |
| Status | Backlog · Next · In progress · In review · Done | The weekly review (closed issues and merged PRs move to Done automatically) |
| Priority · Product · Area · Work type | as the labels | The labels |
| Owner | Claude session · Oussama | `owner:oussama` |
| Size | XS (< 1 h) · S (≤ ½ day) · M (≤ 2 days) · L (≤ 1 week) · XL (epic) | Triage |
| Milestone | the repository milestone | The issue |
| Quarter · Start date · Target date | 2026-Q4 … · dates | The milestone (an issue may override its target) |

## Milestones

Same title in every repository a milestone spans: `M0 · Société & comptes`,
`M2 · Lancement public & marketing`, `M3 · Sovkora hors phase locale`, `Krizaka UI · W1–W5`, `Mobile · iOS TestFlight`,
`Novembre · Maven 0.2.0 (users, notifications, billing)`. Dates and scope: [ROADMAP.md](ROADMAP.md).

## Opening an issue

Use the templates (feature, bug, epic, manual action). Add it to the project:

```bash
gh project item-add 4 --owner krizaka --url <issue-url>
```
