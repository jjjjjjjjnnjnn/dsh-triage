# GitHub Audit & Actions Report (`dsh-triage`)

> **Milestone**: M1 (`R1: Baseline, Restart Recovery & GitHub Audit/Actions`)
> **Collection Window**: `2026-12-07T16:47:24Z` .. `2026-12-07T16:54:00Z` (UTC)
> **Scope**: `C:\Users\rongj\Desktop\项目开发\DSH-Addition\dsh-triage` (`jjjjjjjjnnjnn/dsh-triage`)

---

## 1. Starting Baseline & Public-Cut Sync Verification

### 1.1 Local Verification Baseline (Before M1/M2/M3 Edits)
| Check | Command | Result | Evidence |
|---|---|---|---|
| Full Verify | `pnpm run verify` (`tsc -b && tsc -p tsconfig.tests.json --noEmit && node --test "tests/**/*.test.ts" && node scripts/gate.mjs`) | **PASS** | `1036/1036` tests pass, `10/10` gates pass, exit `0` |
| Negative Control | `node scripts/gate.mjs --mutate` | **CAUGHT** | `10/10` gates caught injected violations, exit `0` |
| Handover Check | `node scripts/handover_check.mjs` | **PASS** | `10/10` claims recomputed, exit `0` |

### 1.2 GitHub Repository Metadata (`gh api repos/jjjjjjjjnnjnn/dsh-triage`)
- **Repo**: `jjjjjjjjnnjnn/dsh-triage` (`id: 1434269271`, `visibility: public`, `default_branch: main`)
- **Homepage**: `https://www.npmjs.com/package/dsh-triage`
- **Stats**: `stargazers_count: 1`, `watchers_count: 1`, `forks_count: 0`, `open_issues_count: 1`, `license: MIT`
- **Timestamps**: `created_at: 2026-10-26T11:09:15Z`, `updated_at: 2026-11-17T13:10:18Z`, `pushed_at: 2026-11-30T14:15:27Z`
- **Security & Analysis Flags**: `secret_scanning: disabled`, `secret_scanning_push_protection: disabled`, `dependabot_security_updates: disabled`

### 1.3 Subtree Public-Cut Sync (`node scripts/record_public_cut.mjs --out "$env:TEMP/public-cut.json"`)
- **Container `main` HEAD**: `19c36248084028a23f9496a4413beb92374649fa` (`chore(ci): record the Windows-branch guard and the CI-fix public cut`, `subtree_tree: f36391e4f35048516180cc3b21955d623a3417bb`)
- **Public `origin/main` HEAD**: `361a7dc4d396178c142aaef900ddab56208f5987` (`chore: sync dsh-triage at 0.3.15 + CI test fix (R133)`, `tree: e3a46541642efe8d1c052c2c4e7d735f79df1bcb`)
- **Status**: `behind` by `1` commit (`origin/main` matches container `8a0fc6a7fd8b1db88b8d10722a73cb81f3697053:dsh-triage` with identical tree `e3a46541642efe8d1c052c2c4e7d735f79df1bcb`; container `19c3624` only added `audit/step_reviews.json`, `data/results/public-cut-2026-11-30T14-15-43.284Z.json`, `docs/HANDOFF.md`, and `docs/OPERATIONS.md`).
- **Temp artifact**: `C:\Users\rongj\AppData\Local\Temp\public-cut.json\public-cut-2026-12-07T16-47-53.625Z.json` (`sha256: 37e8a2b277571dd3...`) — `data/results/` left untouched.

---

## 2. Issue #1 (`jjjjjjjjnnjnn/dsh-triage#1`) Audit & Executed Action

### 2.1 Timeline Inspection (`2026-12-04T16:29:21Z` Investigation)
- **URL**: `https://github.com/jjjjjjjjnnjnn/dsh-triage/issues/1`
- **State**: `OPEN`, `created_at: 2026-11-08T01:44:27Z`, `updated_at: 2026-12-04T16:29:21Z`, `comments: 9` (prior to M1 action)
- **Full GraphQL `timelineItems` & REST `comments`/`events` check**:
  - Total timeline items before reply: `10` (`9` `IssueComment` + `1` `ReferencedEvent` on commit `33e6afc1` at `2026-11-09T14:25:45Z`).
  - Latest comment before M1 action: `7278881744` (`IC_kwDOVX02V88AAAABsdrr0A`) by `jjjjjjjjnnjnn` at `2026-11-30T12:45:32Z`.
  - Latest reporter (`CyrusCCSY`) comments: `7269692616` (`2026-11-30T05:27:52Z`, confirming Linux global npm fix on `0.3.13`) and `7270227423` (`2026-11-30T06:01:26Z`, reporting Windows custom install `E:\deepseekharness` gap on `0.3.13`).
  - **Determination (Branch B)**: Zero new comments, zero comment edits (`lastEditedAt: null`), and zero new bug reports occurred on `2026-12-04T16:29:21Z`. The `updated_at` timestamp was a non-comment metadata/reindexing update.

### 2.2 Pre-Reply Verification & Executed Comment
- Verified `0.3.14` (`2026-11-30T13:22:02.533Z`) and `0.3.15` (`2026-11-30T13:40:37.885Z`) are live on npm across all 4 packages (`@dsh-triage/core`, `@dsh-triage/probe`, `@dsh-triage/signals`, `dsh-triage`).
- Verified queued task packet `.agents/tasks/TASK-TSK-20261130-025-GitHub-issue-#1：请-CyrusCCSY-复跑-0.3.15-的-Windows-默认.md` and draft `docs/copy/drafts/2026-11-30-issue1-r133-windows-rerun-request.md`.
- **Executed Action**: Posted the verified `paste:start`..`paste:end` block inviting `CyrusCCSY` to test `dsh-triage@0.3.15` on `E:\deepseekharness` without `DSH_TRIAGE_ASAR` (preserving the exact boundary sentence).
- **Read-Back Verification (`gh api repos/jjjjjjjjnnjnn/dsh-triage/issues/1/comments`)**:
  - **Comment ID**: `7489404534` (`node_id: IC_kwDOVX02V88AAAABvmc-dg`)
  - **URL**: `https://github.com/jjjjjjjjnnjnn/dsh-triage/issues/1#issuecomment-7489404534`
  - **Posted At**: `2026-12-07T16:53:27Z`
  - **Author**: `jjjjjjjjnnjnn` (`OWNER`)
- **Fresh Follow-Up Check (`2026-12-08T05:35:42Z`)**: Re-ran `gh api repos/jjjjjjjjnnjnn/dsh-triage/issues/1/comments --jq '.[-2:] | .[] | {id, created_at, user: .user.login}'`; confirmed zero new comments since `2026-12-07T16:53:27Z` (last 2 entries remain `7278881744` by `jjjjjjjjnnjnn` at `2026-11-30T12:45:32Z` and `7489404534` by `jjjjjjjjnnjnn` at `2026-12-07T16:53:27Z`).
- **Ledger Sync**: Recorded new posted entry in `docs/copy/outreach.json` (`d5_counts: false`, `task_id: TSK-20261130-025`) and verified `tests/governance/promotion-bus.test.ts` & `tests/governance/copy-channel.test.ts` pass (`11/11`).

---

## 3. Cross-Repo GitHub Sweep (PRs, Mentions, Notifications, External Threads)

### 3.1 Repo PRs, Mentions, and Notifications
- **`jjjjjjjjnnjnn/dsh-triage` PRs (`gh pr list --state all --limit 20`)**: `[]` (`0` open, `0` historical).
- **Mentions (`gh search issues --mentions jjjjjjjjnnjnn --limit 30`)**: `[]` (`0`).
- **Notifications (`gh api notifications --paginate`)**: `[]` (`0` unread/active).
- **Author PRs (`gh search prs --author jjjjjjjjnnjnn --limit 30` + `"dsh-triage"` query)**:

| Repo | PR | Title | State | Updated / Merged At | URL |
|---|---|---|---|---|---|
| `walkinglabs/awesome-deepseek-harness-plugins` | `#140` | `docs: add dsh-triage (pre-install judgement + post-mortem attribution)` | `OPEN` (`MERGEABLE`) | `2026-10-29T07:50:21Z` | https://github.com/walkinglabs/awesome-deepseek-harness-plugins/pull/140 |
| `zhu1090093659/dsh-community-plugins` | `#65` | `feat(community-plugins): add dsh-triage` | `MERGED` | `2026-11-15T03:50:20Z` | https://github.com/zhu1090093659/dsh-community-plugins/pull/65 |
| `awesome-deepseekharness/awesome-deepseek-harness` | `#193` | `docs: add dsh-triage (pre-install judgement + post-mortem attribution)` | `MERGED` | `2026-11-04T01:00:47Z` | https://github.com/awesome-deepseekharness/awesome-deepseek-harness/pull/193 |
| `awesome-dsh-plugin/awesome-dsh-plugin` | `#14880` | `Add dsh-triage (read-only judgment layer for DSH profiles)` | `MERGED` | `2026-11-13T17:46:06Z` | https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/pull/14880 |
| `awesome-dsh-plugin/awesome-dsh-plugin` | `#15073` | `docs(plugins): one-line description for dsh-triage` | `MERGED` | `2026-11-13T23:19:09Z` | https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/pull/15073 |
| `awesome-dsh-plugin/awesome-dsh-plugin` | `#15458` | `docs(plugins): shorter functional description for dsh-triage` | `MERGED` | `2026-11-15T17:38:07Z` | https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/pull/15458 |
| `awesome-dsh-plugin/awesome-dsh-plugin` | `#16311` | `Add a storefront icon for dsh-triage` | `MERGED` | `2026-11-17T17:08:43Z` | https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/pull/16311 |

*(No external repos were pinged or spammed; `#140` remains open awaiting maintainer review.)*

### 3.2 Tracked Upstream Discussions (`deepseek-ai/deepseek-harness`)
| Discussion | Title | Closed | Upvotes / Reactions | Comments | Latest Activity | URL |
|---|---|---|---|---|---|---|
| `#11813` | `DSH \| dsh-triage \| 本地插件兼容分诊台...` | `false` | `2` / `0` | `0` | `2026-11-01T20:24:37Z` | https://github.com/deepseek-ai/deepseek-harness/discussions/11813 |
| `#13608` | `Admission denials name the verdict, never the evidence behind it` | `false` | `1` / `0` | `0` | `2026-11-17T14:19:31Z` | https://github.com/deepseek-ai/deepseek-harness/discussions/13608 |
| `#13730` | `[Bug] 0.2.2-rc.5 desktop auto-update leaves official optional bundles at rc.3...` | `false` | `1` / `0` | `4` (plus nested replies) | `2026-11-21T14:40:12Z` (`RealLearnAI`) | https://github.com/deepseek-ai/deepseek-harness/discussions/13730 |
| `#14013` | `[bug] some plugins break dsh` | `false` | `1` / `0` | `2` | `2026-11-21T20:48:41Z` (`takomitkm`) | https://github.com/deepseek-ai/deepseek-harness/discussions/14013 |

---

## 4. GitHub Releases vs npm `latest` Reconciliation

### 4.1 Live State
- **GitHub Releases (`gh release list`)**: `v0.3.11` (`Latest`, published `2026-11-17T13:19:21Z`, https://github.com/jjjjjjjjnnjnn/dsh-triage/releases/tag/v0.3.11).
- **GitHub Tags (`repos/jjjjjjjjnnjnn/dsh-triage/tags`)**: `v0.3.11` (`a128ba3dcb62766369f44fa17edf9128991685da`), `v0.1.0-skeleton` (`d75c60ad8a1c7889a0206b6847e0c7dc8575bc12`).
- **npm `latest` (`0.3.15`)**: All 4 workspace packages (`@dsh-triage/core`, `@dsh-triage/probe`, `@dsh-triage/signals`, `dsh-triage`) are published at `0.3.15` (`0.3.12`, `0.3.13`, `0.3.14`, `0.3.15` lack GitHub tags/releases).

### 4.2 Verified Subtree-Cut Commit Mapping (`origin/main` vs Container)
Verified via `git rev-parse <public-sha>^{tree} == git rev-parse <container-sha>:dsh-triage`:

| Version | Public `origin/main` SHA | Public Tree Hash | Matching Container SHA | Verified Match |
|---|---|---|---|---|
| `v0.3.12` | `ee7d29d4d97d71e48bf849c673a1e26df4992b7c` | `73d219bee8a3ba0e558b6bf593e3cddfae6e391a` | `a45239a` (`release(triage): 0.3.12 evidence`) | `YES` |
| `v0.3.13` | `d78b9c17161a711ebddd33f1dee658a2d95890ef` | `e708f193a48660011d589c16663f4b7d45ecffab` | `fb33c37` (`docs(release): 0.3.13 evidence`) | `YES` |
| `v0.3.14` | `fa5a9904861490039fc25d5f2f2fa0602da9fa2e` | `52c87523338daf71ab604992635cddc5e7e2f1d4` | `5515b11` (`docs(release): 0.3.14 evidence`) | `YES` |
| `v0.3.15` (publish cut) | `9ccb605aa712c8c28e994a69d22ccccb031c66a6` | `7a7205095a634920315869c5db300e67e443b5f2` | `53ad76b` (`docs(release): 0.3.15 evidence`) | `YES` |
| `v0.3.15` (CI-green HEAD) | `361a7dc4d396178c142aaef900ddab56208f5987` | `e3a46541642efe8d1c052c2c4e7d735f79df1bcb` | `8a0fc6a` (`test(kernel-probe): Windows branch`) | `YES` |

### 4.3 Release Creation Execution Status
- **Status**: **Completed (2026-12-08)**
- **Pre-Creation Verification (`2026-12-08T05:35:42Z` & `2026-12-08T07:57Z`)**:
  - Confirmed all 4 target `origin/main` SHAs (`ee7d29d4d97d71e48bf849c673a1e26df4992b7c`, `d78b9c17161a711ebddd33f1dee658a2d95890ef`, `fa5a9904861490039fc25d5f2f2fa0602da9fa2e`, `361a7dc4d396178c142aaef900ddab56208f5987`) are ancestors of `origin/main` (`git merge-base --is-ancestor` = `True`), match `git rev-parse <container>:dsh-triage == git rev-parse <pub>^{tree}`, and contain zero `dsh-remedy/` entries via `git ls-tree --full-tree --name-only`.
- **Executed Releases (`gh release create` with `--notes-file` from `CHANGELOG.md`)**:
  - `v0.3.12`: https://github.com/jjjjjjjjnnjnn/dsh-triage/releases/tag/v0.3.12 (target `ee7d29d4d97d71e48bf849c673a1e26df4992b7c`, `--latest=false`, published `2026-12-08T07:58:34Z`)
  - `v0.3.13`: https://github.com/jjjjjjjjnnjnn/dsh-triage/releases/tag/v0.3.13 (target `d78b9c17161a711ebddd33f1dee658a2d95890ef`, `--latest=false`, published `2026-12-08T08:00:39Z`)
  - `v0.3.14`: https://github.com/jjjjjjjjnnjnn/dsh-triage/releases/tag/v0.3.14 (target `fa5a9904861490039fc25d5f2f2fa0602da9fa2e`, `--latest=false`, published `2026-12-08T08:01:01Z`)
  - `v0.3.15`: https://github.com/jjjjjjjjnnjnn/dsh-triage/releases/tag/v0.3.15 (target `361a7dc4d396178c142aaef900ddab56208f5987`, `--latest`, published `2026-12-08T08:02:21Z`)
- **Read-Back Verification (`gh release list --repo jjjjjjjjnnjnn/dsh-triage`)**:
  - Confirmed `v0.3.15 - documentation correction + CI test fix` is `Latest` (`2026-12-08T08:02:21Z`), followed by `v0.3.14` (`2026-12-08T08:01:01Z`), `v0.3.13` (`2026-12-08T08:00:39Z`), `v0.3.12` (`2026-12-08T07:58:34Z`), and `v0.3.11` (`2026-11-17T13:19:21Z`).

---

## 5. CI Workflows & `d5-window.yml` Cron Retirement

### 5.1 Live Workflow Audit (`gh workflow list` & `gh run list --limit 25`)
| Workflow | ID | Status | Latest Observed Run | Conclusion | Notes |
|---|---|---|---|---|---|
| `verify` (`.github/workflows/ci.yml`) | `396954677` | `active` | `46436938436` (`2026-11-30T14:15:30Z`, `361a7dc`) | `success` | `verify (node 22, 24)`, `verify (windows, node 24)`, `render-control`, `negative-control` all green (`release-check` skipped on non-tag push) |
| `watch-upstream` (`.github/workflows/watch-upstream.yml`) | `404915574` | `active` | `47776627391` (`2026-12-07T08:01:26Z`, `361a7dc`) | `success` | Runs every 6h; requires `scripts/watch_next_release.mjs` |
| `d5 window guard` (`.github/workflows/d5-window.yml`) | `408297738` | `active` | `47662879858` (`2026-12-06T14:46:47Z`, `361a7dc`) | `success` | Was still running daily at 06:00 UTC despite D5 window closing `2026-11-15` |

- Historical CI note: Runs `46427853336`, `46429250504`, `46432368544` (`2026-11-30`) failed on Ubuntu due to `tests/unit/kernel-probe.test.ts` `DisplayIcon` test; fixed in `8a0fc6a` / `361a7dc` (`46436938436` green).

### 5.2 Action Executed on `.github/workflows/d5-window.yml`
- Removed the daily `schedule` (`cron: '0 6 * * *'`) trigger from `.github/workflows/d5-window.yml`.
- Kept `workflow_dispatch:` with an explicit retirement comment citing D5 closure (`2026-11-15T20:24:37Z`, verdict `fail`, `data/results/d5-evidence-2026-11-16T07-05-00-000Z.json`).
- **YAML Validation**: Parsed via `yaml` (`packages/core/node_modules/yaml`) -> valid YAML, active triggers: `['workflow_dispatch']`.

---

## 6. Security Alerts, Dependency Audit & Upstream Dist-Tags

### 6.1 GitHub Security Endpoints & Dependabot
- `.github/dependabot.yml`: Not present.
- Open Dependabot PRs (`gh pr list --author "app/dependabot" --state all`): `0`.
- `gh api repos/jjjjjjjjnnjnn/dsh-triage/dependabot/alerts`: HTTP `403` (`Dependabot alerts are disabled for this repository.`).
- `gh api repos/jjjjjjjjnnjnn/dsh-triage/secret-scanning/alerts`: HTTP `404` (`Secret scanning is disabled on this repository.`).
- `gh api repos/jjjjjjjjnnjnn/dsh-triage/code-scanning/alerts`: HTTP `404` (`no analysis found`).

### 6.2 Local `pnpm audit --json`
- Exit code: `0`
- Vulnerabilities: `info: 0`, `low: 0`, `moderate: 0`, `high: 0`, `critical: 0` across `21` total dependencies (`3` prod, `4` dev, `14` optional).

### 6.3 Upstream `@deepseek-ai/dsh` Dist-Tags vs `dsh-triage` `engines.dsh`
- `npm view @deepseek-ai/dsh dist-tags --json`:
  - `latest`: `0.2.2-rc.5`
  - `next`: `0.2.2-rc.5`
  - `alpha`: `0.2.3-alpha.4`
- `npm view dsh-triage dist-tags --json`: `latest`: `0.3.15` (matching `@dsh-triage/core`, `@dsh-triage/probe`, `@dsh-triage/signals`).
- `dsh-triage` `engines.dsh`: `>=0.2.0-rc.1 <0.3.0-0`.
- Evaluated via `packages/core/dist/admission.js` (`evaluateRange` & `evaluateAdmission`):
  - `0.2.2-rc.5` (`latest`/`next`): `admitted` (`satisfied: true`)
  - `0.2.3-alpha.4` (`alpha`): `admitted` (`satisfied: true`)
- **Action needed**: None for `engines.dsh` upper bound (remains accurate; `<0.3.0-0` covers both `0.2.2-rc.5` and `0.2.3-alpha.4`).
