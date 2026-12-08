# `dsh-triage` Handoff

> **Last Verified**: 2026-12-08 · **Workspace Version**: `0.4.0` (npm `latest`: `0.4.0`) · **Scope**: Strictly inside `dsh-triage/` (never edit `../dsh-remedy/` or container root files).

---

## 1. Verified Baseline Commands

Run in Windows PowerShell (`chcp 65001 > $null`) outside sandbox (`BypassSandbox: true` required for `%TEMP%` symlink / CWD-lock tests):

```powershell
pnpm run verify                 # build + typecheck + all tests + 9 gates + check_integrity
node scripts/gate.mjs --mutate  # negative controls: 9/9 gates must catch injected violations
node scripts/check_integrity.mjs
node scripts/handover_check.mjs
node scripts/bench.mjs --json   # reproducible B1..B5 hot-path benchmark
```

- **Codebase Footprint**: `packages/` non-dist source = `54` files / `471,515 B` (`6,380` non-blank lines, `6,327` non-comment lines; `-50.01%` bytes vs `943,167 B` baseline); `scripts/` = `39` files (`<= 350 KB`); `data/results/` = `149` files.
- **Hot-Path Speedup**: `195.64x` on 213 MiB ASAR (`B1`), `25.98x` on 250-pkg audit (`B2`), `35.17x` YAML scanner (`B5_yaml_500rows`), `33.64x` admission (`B3`), `14.46x` aggregate cold geomean (`49.52x` pure-CPU/ASAR geomean) ([`docs/reports/perf-benchmark.md`](reports/perf-benchmark.md)).

---

## 2. Package & Workspace Architecture

| Path | Responsibility | Key Entrypoints / Notes |
|---|---|---|
| [`packages/core/`](../packages/core/README.md) | Pure offline judgment engine (`semver`, `yaml` only; zero network) | `admission`, `asar` (`openAsarHeader`), `env`, `exemption`, `inventory`, `kernel-probe`, `ledger`, `messages`, `outcome`, `redact`, `upgrade`, `verdict` |
| [`packages/signals/`](../packages/signals/README.md) | External & local signal adapters (never emits `measured-local`) | `npm`, `dshso` (CC BY 4.0 attribution), `local` |
| [`packages/probe/`](../packages/probe/README.md) | Isolated sandbox installer, host boot sampler, CDP render probe | `plan`, `profile-copy`, `host`, `render`, `exec` (dry-run by default; refuses overlapping `$DSH_HOME`) |
| [`packages/plugin/`](../packages/plugin/README.md) | Distribution surface: CLI (`cli-spec.ts` + lazy handlers), panel (`serve.ts`), DSH host (`host.ts`) & `client.js` | Bins: `dsh-triage`, `dsht`; writable only on explicit `--apply` (`fix` -> `compatibility.json`, `rescue` -> `dsh.profile.bundles`) |
| `scripts/` | `gate.mjs` + 9 zero-dep gates, `bench.mjs`, `check_integrity.mjs`, CI/release helpers | Active helpers in `scripts/lib/`; archived producers in `_archive/scripts/` |
| `tests/` | `contract/` (`overhaul-acceptance`), `e2e/`, `property/` (44 bugs + 18 invariants), `unit/`, `governance/` | `tests/governance/static-invariants.test.ts` + `path-integrity.test.ts` |
| `data/` | `gold/admission-cases.json` (27 cases), `cases/`, `fixtures/`, `results/` (hash-locked SSOT) | Validated by `gate_ssot`, `gate_verdict_contract`, `gate_inventory_contract` |

---

## 3. Active Contracts & Mechanized Guards

- **9 Gates (`audit/gate_ledger.json`)**: `admission-parity`, `verdict-contract`, `ssot`, `governance`, `namespace`, `release`, `release-pack`, `inventory-contract`, `clean-home` — all 9 pass and catch `--mutate`.
- **Static & Path Invariants**: `tests/governance/static-invariants.test.ts` enforces core `node:fs` boundaries, zero `Date.now()`/`Math.random()` in core, zero `localeCompare` (ASCII-only `compareAscii`), `erasableSyntaxOnly`, zero `any`/`@ts-ignore`, zero network in `core`/`outcomes`, and zero 3rd-party deps in gates. `scripts/check_integrity.mjs` validates all `package.json`, `tsconfig*.json`, `.github/workflows/*.yml`, and markdown links.
- **Historical Defects & Invariants**: `44` historical bugs mapped 1:1 to property tests ([`docs/reports/bug-ledger.md`](reports/bug-ledger.md)); `18` invariants (`INV-01`..`INV-18`) formally proved & verified ([`docs/reports/implicit-invariants.md`](reports/implicit-invariants.md)).
- **Security & Public Boundaries**: [`docs/SECURITY.md`](SECURITY.md), [`CONTRIBUTING.md`](../CONTRIBUTING.md), [`CHANGELOG.md`](../CHANGELOG.md).

---

## 4. External GitHub Status & Immediate Next Actions

- **npm `latest`**: `0.4.0` across all 4 packages (verified via `data/results/publish-2026-12-08T10-28-23.053Z.json`); upstream `@deepseek-ai/dsh`: `latest = next = 0.2.2-rc.5`, `alpha = 0.2.3-alpha.4` (covered by `engines.dsh: >=0.2.0-rc.1 <0.3.0-0`).
- **Subtree Public Cut (`record_public_cut.mjs`)**: `origin/main` (`7b1bf97`, tree `2bb03e6`) matches container `d123efa:dsh-triage` (`in-sync`, GitHub Actions run `48022281438` all 5 jobs green, tagged `v0.4.0`; `public_equals_container_root: false`).
- **Pending Actions** (see [`docs/ROADMAP.md`](ROADMAP.md) for exact commands):
  1. **Done (2026-12-08)**: Backfilled GitHub Releases `v0.3.12`–`v0.3.15` on verified `origin/main` subtree SHAs.
  2. **Done (2026-12-08)**: Pushed R1–R5 overhaul + POSIX CI parity fix `7b1bf97` (`d123efa:dsh-triage`) to `jjjjjjjjnnjnn/dsh-triage` (`origin/main`, CI `48022281438` green).
  3. **Done (2026-12-08)**: Published `0.4.0` across all 4 npm packages (`data/results/publish-2026-12-08T10-28-23.053Z.json`) and created GitHub Release `v0.4.0` (`Latest`).
  4. Watch Issue `#1` (`comment 7489404534`) for `CyrusCCSY`'s Windows rerun and track upstream `@deepseek-ai/dsh` releases (`watch-upstream.yml`).
