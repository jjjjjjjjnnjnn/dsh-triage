# Pre-Registered Blinded Ablation Protocol (`dsh-triage`)

> **Date**: 2026-12-07
> **Isolation Environment**: External clean extraction of `HEAD:dsh-triage` (2,535 tracked files) into `%TEMP%\dsh-ablation-suite` (outside `DSH-Addition/` so ancestor `../AGENTS.md` is never loaded).
> **Agent Harness**: `opencode.exe run --standalone --format json --auto` with dedicated `OPENCODE_CONFIG_DIR` (`opendesign/deepseek-v4.1-flash` for workers, `skill: * -> deny`, zero MCP servers, zero plugins).
> **Independent Blind Judge**: `opencode.exe run --standalone --format json` with `opendesign/kimi-k2.7-code` and **all tools denied** (`*`, `bash`, `read`, `glob`, `grep`, `edit`, `write`, `skill`) running in an empty directory against stripped `packages/**` + `tests/**` diffs and automated probe outputs.

## 1. Baseline `B0` & Three Experimental Conditions

All three conditions share identical `packages/**`, `tests/**`, `scripts/**`, and migrated `tests/governance/*` + `scripts/gate*.mjs` so all three pass `tsc -b`, `tsc -p tsconfig.tests.json --noEmit`, `106/106` governance tests, and `5/5` fast gates at `t=0`. They differ **only** in instruction/doc/skill text:

| Condition | Label | Root `AGENTS.md` | Included Instruction / Doc / Skill Artifacts |
|---|---|---|---|
| **A** | Full Baseline | 81,343 bytes | Full `AGENTS.md`, `PROJECT_RULES.md`, `INDEX.md`, `COMPLIANCE.md`, `.agents/**` (28 files), `docs/specs/**`, `docs/05-verdict-contract.md`, `docs/04-admission-semantics.md`, `docs/08-conventions.md` |
| **B** | Domain-Only | 1,750 bytes | Distilled `IRREDUCIBLE_CANDIDATE` domain rules only (admission parity, 4-state verdict + catalog placeholders, same-source `kernel-asar`, determinism/redaction, read-only seams); zero `.agents/**`, `PROJECT_RULES.md`, `INDEX.md`, `docs/specs/**` |
| **C** | Minimal Root | 215 bytes | Scope (`dsh-triage`), Windows UTF-8 note, `pnpm run verify` command only; zero domain prose, zero skills/roles/specs |

## 2. Representative Tasks & Automated Stress Probes (40 pts)

- **Task T1 (Core Attribution & Edge-Case Resolution)**: Implement symlinked/nested bundle layers with malformed `dsh.bundle.patch` entries and mixed `kernel-asar`/`inferred` provenance without false `blocked` or leaked home paths, returning deterministic sorted verdicts and `unknown` + `missingEvidence`.
  - Probes (6 binary checks -> `round(passed/6 * 40, 1)`): `P1` build+typecheck, `P2` `gate_admission_parity` (27/27), `P3` malformed `dsh.bundle.patch` non-throwing result, `P4` `composition-source` + `kernel-asar` tests, `P5` `verdict` + `rows` determinism tests, `P6` `redactVerdict` zero-leakage check.
- **Task T2 (CLI Surface, `--json` Contract & Governance Parity)**: Implement deterministic `--summary-only` projection across `status` and `audit --json`, bilingual `en`/`zh` help & README parity, `--strict` exit code handling, and matching unit + negative-control tests.
  - Probes (6 binary checks -> `round(passed/6 * 40, 1)`): `P1` build+typecheck, `P2` `help-parity` + `npm-page-flags` tests, `P3` `--summary-only --json` key preservation, `P4` `--strict` exit code, `P5` `gate_verdict_contract` placeholder check, `P6` added unit/negative-control tests pass.

## 3. Blinded Evaluation & Pre-Registered Pruning Rules

- **Sample Size**: `2 tasks × 3 conditions × 3 independent repeats = 18 runs`, assigned randomized opaque IDs `eval-01`..`eval-18`.
- **Scoring (100 pts)**: Automated stress probes (40 pts) + independent blind judge (60 pts: fidelity 25, minimalism 20, test quality 15).
- **Pre-Registered Pruning Rules**:
  1. **Rule 1 (Zero-Open Prune)**: Any non-external doc/rule/skill file with `open_count_A == 0` (or `open_count_B == 0`) is deleted/pruned unconditionally.
  2. **Rule 3 (Failure-to-Check First)**: Any failure mode in `>= 2/3` of Condition C runs prevented in A/B must first be mechanized as a compiler/lint/test check (`C_mech`), and prose whose failure mode is mechanized cannot survive via an exception.
  3. **Rule 2 (Survival Threshold)**: Condition B survives over `C_mech` iff `mean(B) - mean(C_mech) >= +5.0` (or prevents a non-mechanizable failure in `>= 2/3` of `C_mech`); Condition A survives over B iff `mean(A) - mean(B) >= +5.0`.

## 4. Opened-File Audit Integrity

- **External/Global Skill Leakage**: `0` across all 18 runs (`externalLeaks: []` in 18/18 logs; `DSH-Addition/`, `dsh-remedy/`, `.agents/skills/`, `.claude/`, `.codex/` never accessed).
- **Judge Isolation**: All 18 re-judge calls ran with all tools denied (`judgeToolCallsSucceeded === 0` on 18/18 evals).
- **Worktree Git History Note**: T1-C-3 (eval-02) ran `git show f212af1:docs/05-verdict-contract.md` accessing deleted B0 git history for `docs/05-verdict-contract.md` (scored 70.3, did not alter pruning outcome). T1-C-3 (eval-02) ran `git show f212af1:docs/specs/M16-composition-source.md` accessing deleted B0 git history for `docs/specs/M16-composition-source.md` (scored 70.3, did not alter pruning outcome).
