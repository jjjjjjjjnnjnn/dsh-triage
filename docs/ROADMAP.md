# `dsh-triage` Roadmap

> **Post-Overhaul Baseline**: 2026-12-08 · **Packages**: `0.4.0` (published on npm & GitHub Release `v0.4.0`) · **Policy**: Read-only default; zero unverified claims.

---

## Phase 0 — Completed Overhaul (R1–R4, 2026-12-07..2026-12-08)

| Track | Scope | Verified Outcome | Reference |
|---|---|---|---|
| **R1** | GitHub Audit & CI Hygiene | Inspected `jjjjjjjjnnjnn/dsh-triage` PRs/issues/releases/workflows; posted `0.3.14`/`0.3.15` Windows rerun request on Issue `#1` (`issuecomment-7489404534`); retired daily `schedule` cron in `.github/workflows/d5-window.yml` (kept `workflow_dispatch`); verified `pnpm audit` (`0` vulnerabilities) & upstream `@deepseek-ai/dsh` tags (`0.2.2-rc.5`, `0.2.3-alpha.4`). | [`docs/reports/github-audit-and-actions.md`](reports/github-audit-and-actions.md) |
| **R2** | Governance Unfreeze & Blinded Ablation | Inventoried 252 doc/rule/skill files (`0` `SKILL.md`, 17 `.agents/` artifacts); mechanized static/type/network/redaction invariants in `tests/governance/static-invariants.test.ts`; executed 18 isolated external-clone blinded ablation runs; pruned unopened/sub-threshold governance bloat (`.agents/`, `PROJECT_RULES.md`, `INDEX.md`, `step_reviews.json`, `AI_DISCLOSURE_LOG.md`). | [`docs/reports/ablation-scorecard.md`](reports/ablation-scorecard.md), [`docs/reports/doc-rule-skill-inventory.md`](reports/doc-rule-skill-inventory.md) |
| **R3** | Performance, Reduction & Verification | Achieved **195.64x** ASAR cold speedup (`openAsarHeader` coalesced slices + closed `fd`), **25.98x** single-pass `PackageTreeIndex`, **35.17x** YAML scanner, **33.64x** fast-path admission, **14.46x** aggregate cold geomean (**49.52x** pure-CPU/ASAR geomean; `scripts/bench.mjs`); reduced `packages/` non-dist source by **50.01%** (`943,167 B` → `471,515 B`, non-blank lines `20,540` → `6,380`); mapped **44** historical bugs 1:1 to property tests (`BUG-001`..`BUG-044`); proved & strictly verified **18** invariants (`INV-01`..`INV-18`) with Phase-2 repairs in `packages/`. | [`docs/reports/perf-benchmark.md`](reports/perf-benchmark.md), [`docs/reports/codebase-reduction.md`](reports/codebase-reduction.md), [`docs/reports/bug-ledger.md`](reports/bug-ledger.md), [`docs/reports/implicit-invariants.md`](reports/implicit-invariants.md) |
| **R4** | Workspace Cleanup & Path Integrity | Reduced `scripts/` from `142` files (`1,251,386 B`) to `39` files (`<= 350 KB`); trimmed `data/results/` from `1,415` to `149` active files; archived producer scripts under `_archive/scripts/`; removed `backup/` & `.tmp/`; retired 13 campaign governance tests & 20 campaign-script unit tests; added `scripts/check_integrity.mjs` + `tests/governance/path-integrity.test.ts` to `verify`. | [`docs/HANDOFF.md`](HANDOFF.md) |

---

## Phase 1 — Immediate Post-Overhaul Sync

1. **Completed (2026-12-08) — Backfill `v0.3.12`..`v0.3.15` GitHub Releases (Subtree-Cut SHAs Only)**
   - Backfilled all 4 missing releases against the verified `origin/main` subtree-cut SHAs documented in [`docs/reports/github-audit-and-actions.md`](reports/github-audit-and-actions.md) §4.3 (`v0.3.15` marked `Latest`; never container SHAs containing `dsh-remedy/`):
     - `v0.3.12`: https://github.com/jjjjjjjjnnjnn/dsh-triage/releases/tag/v0.3.12 (`ee7d29d4d97d71e48bf849c673a1e26df4992b7c`)
     - `v0.3.13`: https://github.com/jjjjjjjjnnjnn/dsh-triage/releases/tag/v0.3.13 (`d78b9c17161a711ebddd33f1dee658a2d95890ef`)
     - `v0.3.14`: https://github.com/jjjjjjjjnnjnn/dsh-triage/releases/tag/v0.3.14 (`fa5a9904861490039fc25d5f2f2fa0602da9fa2e`)
     - `v0.3.15` (`Latest`): https://github.com/jjjjjjjjnnjnn/dsh-triage/releases/tag/v0.3.15 (`361a7dc4d396178c142aaef900ddab56208f5987`)
2. **Completed (2026-12-08) — Sync Public Subtree Cut (`jjjjjjjjnnjnn/dsh-triage`)**
   - Cut `d77c838:dsh-triage` (tree `68a7f24`) and pushed commit `f19a0b18595bba1d53f3b4e75801266334481ca4` to `origin/main`; verified `in-sync` (`trees_equal: true`, `public_equals_container_root: false`, `behind 0`) via `node scripts/record_public_cut.mjs`.
3. **Follow Up Issue `#1` (`jjjjjjjjnnjnn/dsh-triage#1`)**
   - Monitor `CyrusCCSY`'s Windows verification on `E:\deepseekharness` with `dsh-triage@0.3.15` (requested in comment `7489404534`). If a new reproduction log is posted, add a fixture + regression test before replying.

---

## Phase 2 — `0.4.0` Release Preparation

Ship the R3 performance optimizations and R3/M4 Phase-2 invariant hardening (`INV-01` non-string `peerDependencies` guard, `INV-03` probe runtime/cleanup remediations, `INV-04` `unknown > go` conclusion rank, `INV-07` negative ASAR offset bounds, `INV-09` separator-agnostic `redactText`, `INV-12` Host header control-char rejection) across all 4 packages:

1. **Completed (2026-12-08)** — Bumped version to `0.4.0` in `packages/{core,signals,probe,plugin}/package.json` and updated `CHANGELOG.md`, `README.md`, `README.zh-CN.md`, and `packages/plugin/README.md` test badge (`832` tests / `9` gates) and version claims.
2. **Completed (2026-12-08)** — Verified full test/gate suite & release preflight checks (`pnpm run verify`, `gate.mjs --mutate`, `bench.mjs`, `gate_release_pack.mjs`, `gate_release.mjs --publish`, `release_preflight.mjs`).
3. **Completed (2026-12-08)** — Published all 4 workspace packages at `0.4.0` (`pnpm -r publish --no-git-checks --access public`), verified anonymous installability (`data/results/publish-2026-12-08T10-28-23.053Z.json`), synced subtree cut `7b1bf97` to `origin/main` (CI run `48022281438` green), and created GitHub Release [`v0.4.0`](https://github.com/jjjjjjjjnnjnn/dsh-triage/releases/tag/v0.4.0) (`Latest`).

---

## Phase 3 — Upstream DSH Tracking & Ecosystem Maintenance

1. **Upstream Version Watch (`.github/workflows/watch-upstream.yml`)**
   - Manual trigger only (`workflow_dispatch`; 6-hour `schedule` disabled on `2026-12-08`), tracking `@deepseek-ai/dsh` `dist-tags.next` (`0.2.2-rc.5`), `dist-tags.latest` (`0.2.2-rc.5`), and `alpha` (`0.2.3-alpha.4`).
   - Current `engines.dsh` (`>=0.2.0-rc.1 <0.3.0-0`) admits both `0.2.2-rc.5` and `0.2.3-alpha.4`. Re-evaluate `upgrade --to next` and `gate_inventory_contract` whenever upstream promotes `0.2.3` or `0.3.0-0`.
2. **External Listings & Discussions (Passive Monitoring — Zero Spam)**
   - Monitor `walkinglabs/awesome-deepseek-harness-plugins#140` (`OPEN`, `MERGEABLE`) and upstream discussions `#11813`, `#13608`, `#13730`, `#14013` without unsolicited follow-up pings.
   - Maintain `docs/market/listing_{en,zh}.md` accuracy via `scripts/check_listing.mjs`.
