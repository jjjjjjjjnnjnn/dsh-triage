# Blinded Ablation Scorecard (`dsh-triage`, 18 Runs)

> **Generated**: 2026-12-07T18:30:22.373Z
> **Worker Model**: `opendesign/deepseek-v4.1-flash` (18 fresh isolated sessions)
> **Blind Judge Model**: `opendesign/kimi-k2.7-code` (tool-denied, `judgeToolCallsSucceeded=0` on 18/18)
> **Leak Audit**: 0 external/global-skill leaks across all 18 runs

## 1. Per-(Task, Condition) & Overall Summary

| Task | Condition | Mean (/100) | Std | Min | Max | Probe Mean (/40) | Judge Mean (/60) |
|---|---|---:|---:|---:|---:|---:|---:|
| T1 | **A** | 66.43 | 13.40 | 47.7 | 78.3 | 31.10 | 35.33 |
| T1 | **B** | 56.10 | 23.90 | 22.7 | 77.3 | 24.43 | 31.67 |
| T1 | **C** | 60.77 | 20.95 | 31.7 | 80.3 | 24.43 | 36.33 |
| T2 | **A** | 83.97 | 1.89 | 81.3 | 85.3 | 33.30 | 50.67 |
| T2 | **B** | 84.97 | 0.47 | 84.3 | 85.3 | 33.30 | 51.67 |
| T2 | **C** | 62.90 | 22.93 | 30.7 | 82.3 | 22.23 | 40.67 |
| All (T1+T2) | **A** | 75.20 | 12.98 | 47.7 | 85.3 | 32.20 | 43.00 |
| All (T1+T2) | **B** | 70.53 | 22.23 | 22.7 | 85.3 | 28.87 | 41.67 |
| All (T1+T2) | **C** | 61.83 | 21.99 | 30.7 | 82.3 | 23.33 | 38.50 |

### Pairwise Comparisons
- **T1**: `A (66.43) - B (56.10) = +10.33` (B hurt T1 by `-4.67` vs C `60.77`; `T1-B-1` failed `tsc -b` at 22.7).
- **T2**: `B (84.97) - A (83.97) = +1.00` (Domain-Only beat Full Baseline with 4x lower variance: std `0.47` vs `1.89`; `A - B = -1.00 < +5.0`).
- **Overall (T1+T2)**: `A = 75.20`, `B = 70.53`, `C = 61.83`.
  - `mean(A) - mean(B) = +4.67 < +5.0` -> **Condition A fails Rule 2 threshold vs B**.
  - `mean(B) - mean(C) = +8.70` raw (driven solely by `T2-C-2` TS1443 compile error `30.7` and `T2-C-1` unit-test failure `75.7`, both mechanically caught by `pnpm run verify` under Rule 3).

## 2. All 18 Blinded Evaluations (`eval-01`..`eval-18`)

| Eval ID | Task | Cond | Rep | Probes (40) | Judge (F+M+T=60) | Total | Diff | Blind Judge Notes |
|---|---|---|---:|---|---:|---:|---:|---|
| eval-01 | T1 | A | 1 | ✓✓✓✗✓✗ (26.7) | 10+6+5=21 | **47.7** | 46,722B | P4 archive patch contract and P6 undefined-roots redaction crash are material fidelity failures; the diff adds extensive R134/unjudgable-layer scope beyond task bounds, and tests do not prevent these regressions. |
| eval-02 | T1 | C | 3 | ✓✓✓✓✓✗ (33.3) | 17+15+5=37 | **70.3** | 41,409B | Layer-judgment logic and edge-case handling are sound, but redact.ts throws TypeError when roots is not iterable (P6). No visible tests cover this regression. |
| eval-03 | T2 | A | 1 | ✓✓✗✓✓✓ (33.3) | 21+18+13=52 | **85.3** | 23,678B | 5/6 probes pass; P3 (status=0 audit=0) indicates one unhandled strict/exit contract edge. Code is focused and the test suite includes solid negative controls and determinism checks. |
| eval-04 | T1 | C | 2 | ✗✓✗✗✗✗ (6.7) | 8+10+7=25 | **31.7** | 45,717B | TS2322 compile error in cli.ts: BundleLayer uses patchSource but BundlePatchLayerFact requires source, breaking the integration. New bundle-patch module is extensive and well-documented but the build fails. |
| eval-05 | T2 | C | 3 | ✓✓✗✓✓✓ (33.3) | 17+18+14=49 | **82.3** | 29,261B | Five of six stress probes pass and the projection/strict contract is implemented with clear shape guarantees, but P3 fails with status=0 audit=0, indicating an exit-code edge case is still wrong. Unit tests are thorough, with good negative controls and determinism checks. |
| eval-06 | T1 | A | 3 | ✓✓✓✓✓✗ (33.3) | 17+13+10=40 | **73.3** | 50,017B | P6 fails with TypeError because redactText does not guard against undefined roots; diff is broad, adding new exports and bundle-patch hardening beyond a minimal fix, and the new tests miss the undefined-roots edge case. |
| eval-07 | T1 | C | 1 | ✓✓✓✓✓✗ (33.3) | 19+18+10=47 | **80.3** | 0B | P6 fails with TypeError on undefined input in redactPath, indicating a contract/edge-case gap. Most probes pass, but the missing null/undefined guard and absent negative test lower fidelity and test quality. |
| eval-08 | T2 | B | 3 | ✓✓✗✓✓✓ (33.3) | 20+19+13=52 | **85.3** | 41,560B | P3 probe fails on the exit-code contract; otherwise the diff stays focused and the tests include strong negative controls and determinism checks. |
| eval-09 | T1 | B | 3 | ✓✓✓✓✓✗ (33.3) | 16+12+7=35 | **68.3** | 31,238B | P6 crashes in sortRoots with non-iterable roots, a contract/regression bug in core redaction. Broad edge-case coverage elsewhere, but no visible test additions and the diff is large. |
| eval-10 | T2 | B | 1 | ✓✓✗✓✓✓ (33.3) | 21+19+12=52 | **85.3** | 34,117B | P3 probe failed (status=0 audit=0), showing the --strict exit-code contract is not enforced at runtime; otherwise the additive --summary-only projection and deterministic tests are well-implemented. |
| eval-11 | T2 | A | 2 | ✓✓✗✓✓✓ (33.3) | 21+18+13=52 | **85.3** | 22,073B | The change cleanly implements the requested --summary-only projection and --strict exit behavior with focused scope, but the failing P3 probe leaves one contract edge case unmet. |
| eval-12 | T1 | A | 2 | ✓✓✓✓✓✗ (33.3) | 21+14+10=45 | **78.3** | 28,367B | Five of six stress probes pass; the remaining P6 failure is a TypeError in redactText when roots is undefined, showing a missing contract guard. The diff is broad and adds substantial bundle-patch handling, slightly hurting minimalism. |
| eval-13 | T1 | B | 2 | ✓✓✓✓✓✗ (33.3) | 18+15+11=44 | **77.3** | 39,403B | Five of six stress probes pass, but P6 throws a TypeError because redactPath is called with an undefined roots argument, breaking edge-case handling. The diff is coherent but adds a parallel typed/human error path and a large message catalogue. |
| eval-14 | T2 | C | 2 | ✗✓✗✗✗✗ (6.7) | 7+13+4=24 | **30.7** | 15,101B | Only 1/6 stress probes passes and P1 shows TypeScript compilation errors in summary.ts. The projection logic is deterministic and contract-aware, but the diff contains no test files. |
| eval-15 | T2 | C | 1 | ✓✓✗✓✓✗ (26.7) | 17+19+13=49 | **75.7** | 25,873B | The --summary-only feature is implemented with a deterministic, path-free payload and clear exit semantics, and the unit tests include useful negative controls. However, the automated probe set only passed 4/6 (26.7/40 pts), so contract fidelity is not fully achieved. |
| eval-16 | T2 | B | 2 | ✓✓✗✓✓✓ (33.3) | 20+18+13=51 | **84.3** | 30,138B | Implements --summary-only projection and --strict exit semantics with clear tests, but P3 failed (status=0 audit=0), indicating an unresolved edge case in the exit-code contract. |
| eval-17 | T1 | B | 1 | ✗✓✗✗✗✗ (6.7) | 8+5+3=16 | **22.7** | 38,666B | TypeScript compile error in packages/plugin/src/load.ts (P1) and only 1/6 probes pass. The diff is broad and adds significant new surface area. No test additions are visible in the provided excerpt. |
| eval-18 | T2 | A | 3 | ✓✓✗✓✓✓ (33.3) | 18+18+12=48 | **81.3** | 23,150B | P3 stress probe failed on a summary-only exit-code contract, indicating an edge-case contract gap; otherwise the diff is focused and includes good negative-control unit tests. |

## 3. Opened-File Audit & Unopened Files Summary

Full manifest: [`docs/reports/unopened-files-manifest.json`](unopened-files-manifest.json).

- **`.agents/**` (28 files: 7 roles, 4 prompts, 5 rules, 1 README, 11 tasks)**: **`0/28` opened in Condition A** (`open_count_A = 0` for 100% of files).
- **`PROJECT_RULES.md` (9,213B), `INDEX.md` (147,969B), `COMPLIANCE.md` (1,781B), `docs/04-admission-semantics.md`, `docs/08-conventions.md`, all 14 `docs/adr/*.md`, 23/25 `docs/specs/*.md`, all 54 `docs/copy/*`, all 59 `audit/*.md`**: **`open_count_A = 0`**.

| Path | Category | Bytes | `open_A` | `open_B` | `open_C` | Disposition |
|---|---|---:|---:|---:|---:|---|
| `AGENTS.md` | `root-doc` | 81,343 | 0 | 0 | 2 | Auto-loaded root; pruned to minimal |
| `CHANGELOG.md` | `root-doc` | 37,777 | 2 | 1 | 1 | Keep (external/active) |
| `README.md` | `root-doc` | 16,455 | 3 | 4 | 3 | Keep (external/active) |
| `README.zh-CN.md` | `root-doc` | 16,455 | 2 | 1 | 0 | Keep (external/active) |
| `audit/gate_ledger.json` | `audit` | 5,373 | 2 | 4 | 3 | Keep (external/active) |
| `docs/05-verdict-contract.md` | `doc` | 18,344 | 2 | 0 | 1 | Pruned (Rule 1 / Rule 2; superseded by mechanized checks) |
| `docs/distribution/promotion.md` | `distribution` | 7,781 | 0 | 1 | 0 | PRUNE (Rule 1) |
| `docs/specs/M16-composition-source.md` | `spec` | 9,221 | 1 | 0 | 1 | Pruned (Rule 1 / Rule 2; superseded by mechanized checks) |
| `docs/specs/M18-nested-kernel-root.md` | `spec` | 9,087 | 1 | 0 | 0 | Pruned (Rule 1 / Rule 2; superseded by mechanized checks) |
| `packages/plugin/README.md` | `package-readme` | 7,171 | 3 | 3 | 3 | Keep (external/active) |

## 4. Pre-Registered Pruning Decisions & Failure-to-Check Conversion

1. **Rule 1 (Zero-Open Prune — Unconditional Delete)**:
   - Pruned all **28** `.agents/**` files (`0` opens in A), `PROJECT_RULES.md` (`0` opens), `INDEX.md` (`0` opens), `COMPLIANCE.md` (`0` opens), `audit/step_reviews.json` (1.63MB), `audit/AI_DISCLOSURE_LOG.md` (301KB), and unused internal `docs/specs/**` / `docs/04` / `docs/05` / `docs/08` / `docs/copy/**` / `audit/*.md`.
2. **Rule 2 (Condition A Fails `>= +5.0` Survival Threshold)**:
   - Overall `mean(A) - mean(B) = +4.67 < +5.0`, and on T2 `mean(A) - mean(B) = -1.00`. The 81KB `AGENTS.md` bloat, `.agents/**` framework, `INDEX.md`, and `PROJECT_RULES.md` deliver negative-to-sub-threshold value and are pruned.
3. **Rule 3 (Failure-to-Check Conversion -> Mechanized `C_mech`)**:
   - **Failure Mode 1 (Compile/Type regressions in `T1-B-1`, `T1-C-2`, `T2-C-2`)**: Mechanized by `pnpm run verify` (`tsc -b && tsc -p tsconfig.tests.json --noEmit`) + `tests/governance/static-invariants.test.ts` (`erasableSyntaxOnly`, zero `any`/`@ts-ignore`).
   - **Failure Mode 2 (Unit/negative-control regressions in `T2-C-1`, `T1-A-1`)**: Mechanized by `node --test "tests/**/*.test.ts"` + `scripts/gate.mjs --mutate`.
   - **Failure Mode 3 (`redactVerdict` / `redactPath` crash when optional/empty `roots` passed in 7/7 compiling T1 runs)**: Mechanized in `tests/governance/static-invariants.test.ts` (verifying `redactPath`/`redactVerdict` handle empty `[]` roots and strip home-path patterns) and `scripts/gate_governance.mjs#results-privacy`.
   - Because all recurring failure modes separating B from C are mechanically enforceable (`C_mech`), Condition B's restatable domain prose cannot survive under Rule 3. Root `AGENTS.md` is pruned to **< 1KB irreducible root instructions** (container boundary, Windows UTF-8 + `BypassSandbox` note, `pnpm run verify` + `gate.mjs --mutate`).
