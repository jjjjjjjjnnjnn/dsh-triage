# Doc / Rule / Skill Inventory (`dsh-triage`)

> **Generated**: 2026-12-07T16:51:03.942Z
> **Total Inventoried Files**: 252 (4,405,380 bytes)
> **Skill Accounting**: **0** `skills/` (`SKILL.md`) files; **17** skill-equivalent instruction files under `.agents/` (7 roles + 4 prompts + 5 rules + 1 `.agents/README.md`; plus 11 tasks = 28 total files in `.agents/`).

## 1. Summary Breakdown

### By File Disposition
| Disposition | Files | Bytes |
|---|---:|---:|
| `ABLATION_CANDIDATE` | 61 | 577,693 |
| `DELETE` | 166 | 2,977,218 |
| `KEEP_EXTERNAL_USER_DOC` | 23 | 701,505 |
| `MECHANIZE_THEN_DELETE` | 2 | 148,964 |

### By Claim Classification
| Classification | Claim Count |
|---|---:|
| `RESTATES_CODE_DELETE` | 212 |
| `MECHANIZE_THEN_DELETE` | 16 |
| `IRREDUCIBLE_CANDIDATE` | 37 |

## 2. Key Governance, Rule, Role & Root Artifacts

| Path | Category | Bytes | Disposition | Primary Classification |
|---|---|---:|---|---|
| `.agents/README.md` | `rule` | 4,723 | `ABLATION_CANDIDATE` | `RESTATES_CODE_DELETE` |
| `.agents/prompts/handoff-packet.md` | `prompt` | 1,319 | `ABLATION_CANDIDATE` | `RESTATES_CODE_DELETE` |
| `.agents/prompts/kickoff.md` | `prompt` | 3,118 | `ABLATION_CANDIDATE` | `RESTATES_CODE_DELETE` |
| `.agents/prompts/review-packet.md` | `prompt` | 1,263 | `ABLATION_CANDIDATE` | `RESTATES_CODE_DELETE` |
| `.agents/prompts/task-packet.md` | `prompt` | 1,130 | `ABLATION_CANDIDATE` | `RESTATES_CODE_DELETE` |
| `.agents/roles/adversary.md` | `role` | 1,903 | `ABLATION_CANDIDATE` | `RESTATES_CODE_DELETE` |
| `.agents/roles/arbiter.md` | `role` | 1,036 | `ABLATION_CANDIDATE` | `RESTATES_CODE_DELETE` |
| `.agents/roles/copywriter.md` | `role` | 2,284 | `ABLATION_CANDIDATE` | `RESTATES_CODE_DELETE` |
| `.agents/roles/implementer.md` | `role` | 1,288 | `ABLATION_CANDIDATE` | `RESTATES_CODE_DELETE` |
| `.agents/roles/researcher.md` | `role` | 1,522 | `ABLATION_CANDIDATE` | `RESTATES_CODE_DELETE` |
| `.agents/roles/reviewer.md` | `role` | 1,664 | `ABLATION_CANDIDATE` | `RESTATES_CODE_DELETE` |
| `.agents/roles/verifier.md` | `role` | 1,133 | `ABLATION_CANDIDATE` | `RESTATES_CODE_DELETE` |
| `.agents/rules/adversarial_review.md` | `rule` | 2,347 | `ABLATION_CANDIDATE` | `RESTATES_CODE_DELETE` |
| `.agents/rules/agent_collaboration.md` | `rule` | 1,707 | `ABLATION_CANDIDATE` | `RESTATES_CODE_DELETE` |
| `.agents/rules/execution-playbook.md` | `rule` | 5,875 | `ABLATION_CANDIDATE` | `MECHANIZE_THEN_DELETE` |
| `.agents/rules/integrity.md` | `rule` | 1,520 | `ABLATION_CANDIDATE` | `MECHANIZE_THEN_DELETE`, `RESTATES_CODE_DELETE` |
| `.agents/rules/reproducibility.md` | `rule` | 995 | `MECHANIZE_THEN_DELETE` | `MECHANIZE_THEN_DELETE`, `MECHANIZE_THEN_DELETE` |
| `.agents/tasks/RESULTS-2026-11-05.md` | `task` | 6,924 | `DELETE` | `RESTATES_CODE_DELETE` |
| `.agents/tasks/RESULTS-2026-11-14.md` | `task` | 6,957 | `DELETE` | `RESTATES_CODE_DELETE` |
| `.agents/tasks/TASK-20261105-01-CI-FAILURE.md` | `task` | 2,438 | `DELETE` | `RESTATES_CODE_DELETE` |
| `.agents/tasks/TASK-20261105-02-UPSTREAM-DISCUSSIONS.md` | `task` | 1,895 | `DELETE` | `RESTATES_CODE_DELETE` |
| `.agents/tasks/TASK-20261112-009-HARNESS-BOOT-DIAGNOSTICS.md` | `task` | 981 | `DELETE` | `RESTATES_CODE_DELETE` |
| `.agents/tasks/TASK-20261112-013-RENDER-CONTROLS-CI.md` | `task` | 873 | `DELETE` | `RESTATES_CODE_DELETE` |
| `.agents/tasks/TASK-TSK-20261121-017-dsh-remedy：用公开-#13983-报告更新事实卡（下次发版_经本人确认后发）.md` | `task` | 1,442 | `DELETE` | `RESTATES_CODE_DELETE` |
| `.agents/tasks/TASK-TSK-20261121-018-dsh-remedy：发布-P-0001-外部印证-X-帖（只发-X，先过-kb-promo-che.md` | `task` | 1,965 | `DELETE` | `RESTATES_CODE_DELETE` |
| `.agents/tasks/TASK-TSK-20261123-019-#14013-follow-up_-prepare-boundary-correct-answer-.md` | `task` | 986 | `DELETE` | `RESTATES_CODE_DELETE` |
| `.agents/tasks/TASK-TSK-20261130-024-dsh-triage_-document-DSH_TRIAGE_ASAR-and-detect-cu.md` | `task` | 1,492 | `DELETE` | `RESTATES_CODE_DELETE` |
| `.agents/tasks/TASK-TSK-20261130-025-GitHub-issue-#1：请-CyrusCCSY-复跑-0.3.15-的-Windows-默认.md` | `task` | 1,019 | `DELETE` | `RESTATES_CODE_DELETE` |
| `AGENTS.md` | `root-doc` | 81,343 | `ABLATION_CANDIDATE` | `RESTATES_CODE_DELETE`, `RESTATES_CODE_DELETE`, `MECHANIZE_THEN_DELETE`, `IRREDUCIBLE_CANDIDATE` |
| `CHANGELOG.md` | `root-doc` | 37,777 | `KEEP_EXTERNAL_USER_DOC` | `IRREDUCIBLE_CANDIDATE` |
| `COMPLIANCE.md` | `root-doc` | 1,903 | `ABLATION_CANDIDATE` | `MECHANIZE_THEN_DELETE`, `IRREDUCIBLE_CANDIDATE` |
| `CONTRIBUTING.md` | `root-doc` | 6,163 | `KEEP_EXTERNAL_USER_DOC` | `RESTATES_CODE_DELETE`, `IRREDUCIBLE_CANDIDATE` |
| `INDEX.md` | `root-doc` | 147,969 | `MECHANIZE_THEN_DELETE` | `MECHANIZE_THEN_DELETE` |
| `LICENSE` | `root-doc` | 1,082 | `KEEP_EXTERNAL_USER_DOC` | `IRREDUCIBLE_CANDIDATE` |
| `NOTICE` | `root-doc` | 1,883 | `KEEP_EXTERNAL_USER_DOC` | `IRREDUCIBLE_CANDIDATE` |
| `PROJECT_RULES.md` | `root-doc` | 9,213 | `ABLATION_CANDIDATE` | `MECHANIZE_THEN_DELETE`, `MECHANIZE_THEN_DELETE`, `RESTATES_CODE_DELETE`, `IRREDUCIBLE_CANDIDATE` |
| `README.md` | `root-doc` | 16,455 | `KEEP_EXTERNAL_USER_DOC` | `IRREDUCIBLE_CANDIDATE` |
| `README.zh-CN.md` | `root-doc` | 16,455 | `KEEP_EXTERNAL_USER_DOC` | `IRREDUCIBLE_CANDIDATE` |
| `SECURITY.md` | `root-doc` | 327 | `KEEP_EXTERNAL_USER_DOC` | `IRREDUCIBLE_CANDIDATE` |
| `_archive/ARCHIVE_MANIFEST.md` | `policy` | 20,476 | `KEEP_EXTERNAL_USER_DOC` | `MECHANIZE_THEN_DELETE` |
| `audit/AI_DISCLOSURE_LOG.md` | `audit` | 301,464 | `DELETE` | `RESTATES_CODE_DELETE` |
| `audit/step_reviews.json` | `audit` | 1,627,377 | `DELETE` | `RESTATES_CODE_DELETE` |
| `backup/BACKUP_POLICY.md` | `policy` | 2,756 | `DELETE` | `RESTATES_CODE_DELETE` |
| `docs/04-admission-semantics.md` | `doc` | 4,590 | `ABLATION_CANDIDATE` | `MECHANIZE_THEN_DELETE`, `IRREDUCIBLE_CANDIDATE` |
| `docs/05-verdict-contract.md` | `doc` | 18,344 | `ABLATION_CANDIDATE` | `MECHANIZE_THEN_DELETE`, `IRREDUCIBLE_CANDIDATE` |
| `docs/08-conventions.md` | `doc` | 6,174 | `ABLATION_CANDIDATE` | `MECHANIZE_THEN_DELETE`, `IRREDUCIBLE_CANDIDATE` |
| `docs/specs/D5-measurement.md` | `spec` | 6,955 | `ABLATION_CANDIDATE` | `RESTATES_CODE_DELETE` |
| `docs/specs/M0-skeleton.md` | `spec` | 1,840 | `ABLATION_CANDIDATE` | `RESTATES_CODE_DELETE` |
| `docs/specs/M1-why.md` | `spec` | 4,465 | `ABLATION_CANDIDATE` | `RESTATES_CODE_DELETE` |
| `docs/specs/M10-desktop-bridge.md` | `spec` | 8,894 | `ABLATION_CANDIDATE` | `RESTATES_CODE_DELETE` |
| `docs/specs/M11-kernel-resolution.md` | `spec` | 13,071 | `ABLATION_CANDIDATE` | `RESTATES_CODE_DELETE` |
| `docs/specs/M12-surface-scope.md` | `spec` | 6,129 | `ABLATION_CANDIDATE` | `RESTATES_CODE_DELETE` |
| `docs/specs/M13-row-resolution.md` | `spec` | 10,035 | `ABLATION_CANDIDATE` | `RESTATES_CODE_DELETE` |
| `docs/specs/M14-kernel-asar.md` | `spec` | 6,940 | `ABLATION_CANDIDATE` | `RESTATES_CODE_DELETE` |
| `docs/specs/M16-composition-source.md` | `spec` | 9,221 | `ABLATION_CANDIDATE` | `RESTATES_CODE_DELETE` |
| `docs/specs/M18-nested-kernel-root.md` | `spec` | 9,087 | `ABLATION_CANDIDATE` | `RESTATES_CODE_DELETE` |
| `docs/specs/M19-desktop-asar-discovery.md` | `spec` | 7,360 | `ABLATION_CANDIDATE` | `RESTATES_CODE_DELETE` |
| `docs/specs/M2-capabilities.md` | `spec` | 5,882 | `ABLATION_CANDIDATE` | `RESTATES_CODE_DELETE` |
| `docs/specs/M2-inventory.md` | `spec` | 12,949 | `ABLATION_CANDIDATE` | `RESTATES_CODE_DELETE` |
| `docs/specs/M3-probe.md` | `spec` | 59,536 | `ABLATION_CANDIDATE` | `RESTATES_CODE_DELETE` |
| `docs/specs/M4-surface.md` | `spec` | 28,712 | `ABLATION_CANDIDATE` | `RESTATES_CODE_DELETE` |
| `docs/specs/M5-reflow.md` | `spec` | 36,633 | `ABLATION_CANDIDATE` | `RESTATES_CODE_DELETE` |
| `docs/specs/M5-upgrade.md` | `spec` | 32,152 | `ABLATION_CANDIDATE` | `RESTATES_CODE_DELETE` |
| `docs/specs/M6-upgrade-day.md` | `spec` | 8,987 | `ABLATION_CANDIDATE` | `RESTATES_CODE_DELETE` |
| `docs/specs/M7-autofix.md` | `spec` | 3,824 | `ABLATION_CANDIDATE` | `RESTATES_CODE_DELETE` |
| `docs/specs/M8-rescue.md` | `spec` | 9,355 | `ABLATION_CANDIDATE` | `RESTATES_CODE_DELETE` |
| `docs/specs/M9-downgrade-trap.md` | `spec` | 8,923 | `ABLATION_CANDIDATE` | `RESTATES_CODE_DELETE` |
| `docs/specs/X1-reply-command-pack.md` | `spec` | 6,293 | `ABLATION_CANDIDATE` | `RESTATES_CODE_DELETE` |
| `docs/specs/X2-name-extraction-precision.md` | `spec` | 5,652 | `ABLATION_CANDIDATE` | `RESTATES_CODE_DELETE` |
| `docs/specs/X3-not-relevant-means-no-signal.md` | `spec` | 5,396 | `ABLATION_CANDIDATE` | `RESTATES_CODE_DELETE` |
| `docs/specs/question-coverage.md` | `spec` | 14,328 | `ABLATION_CANDIDATE` | `RESTATES_CODE_DELETE` |
| `packages/core/README.md` | `package-readme` | 1,507 | `KEEP_EXTERNAL_USER_DOC` | `IRREDUCIBLE_CANDIDATE` |
| `packages/plugin/README.md` | `package-readme` | 7,171 | `KEEP_EXTERNAL_USER_DOC` | `IRREDUCIBLE_CANDIDATE` |
| `packages/probe/README.md` | `package-readme` | 941 | `KEEP_EXTERNAL_USER_DOC` | `IRREDUCIBLE_CANDIDATE` |
| `packages/signals/README.md` | `package-readme` | 934 | `KEEP_EXTERNAL_USER_DOC` | `IRREDUCIBLE_CANDIDATE` |

## 3. Complete File Inventory

Full machine-readable inventory (including sha256 and claim-level records for all 252 files) is stored in [`docs/reports/doc-rule-skill-inventory.json`](doc-rule-skill-inventory.json).

| # | Path | Category | Bytes | SHA256 (prefix) | Disposition |
|---:|---|---|---:|---|---|
| 1 | `.agents/README.md` | `rule` | 4,723 | `f958cdd4482e` | `ABLATION_CANDIDATE` |
| 2 | `.agents/prompts/handoff-packet.md` | `prompt` | 1,319 | `91fa14ae19a1` | `ABLATION_CANDIDATE` |
| 3 | `.agents/prompts/kickoff.md` | `prompt` | 3,118 | `3ae4dafd9508` | `ABLATION_CANDIDATE` |
| 4 | `.agents/prompts/review-packet.md` | `prompt` | 1,263 | `ff8378664d26` | `ABLATION_CANDIDATE` |
| 5 | `.agents/prompts/task-packet.md` | `prompt` | 1,130 | `764bc8989983` | `ABLATION_CANDIDATE` |
| 6 | `.agents/roles/adversary.md` | `role` | 1,903 | `a787cbf3ac67` | `ABLATION_CANDIDATE` |
| 7 | `.agents/roles/arbiter.md` | `role` | 1,036 | `b87beb9dad91` | `ABLATION_CANDIDATE` |
| 8 | `.agents/roles/copywriter.md` | `role` | 2,284 | `bb3d2df7c537` | `ABLATION_CANDIDATE` |
| 9 | `.agents/roles/implementer.md` | `role` | 1,288 | `d37498e21c5e` | `ABLATION_CANDIDATE` |
| 10 | `.agents/roles/researcher.md` | `role` | 1,522 | `06105cd8983b` | `ABLATION_CANDIDATE` |
| 11 | `.agents/roles/reviewer.md` | `role` | 1,664 | `fc78afdbd7a7` | `ABLATION_CANDIDATE` |
| 12 | `.agents/roles/verifier.md` | `role` | 1,133 | `950c310499e2` | `ABLATION_CANDIDATE` |
| 13 | `.agents/rules/adversarial_review.md` | `rule` | 2,347 | `72d7c1e66850` | `ABLATION_CANDIDATE` |
| 14 | `.agents/rules/agent_collaboration.md` | `rule` | 1,707 | `11a9dce84640` | `ABLATION_CANDIDATE` |
| 15 | `.agents/rules/execution-playbook.md` | `rule` | 5,875 | `0b61fd7341ac` | `ABLATION_CANDIDATE` |
| 16 | `.agents/rules/integrity.md` | `rule` | 1,520 | `e8726b7e2583` | `ABLATION_CANDIDATE` |
| 17 | `.agents/rules/reproducibility.md` | `rule` | 995 | `53ec25cbb43d` | `MECHANIZE_THEN_DELETE` |
| 18 | `.agents/tasks/RESULTS-2026-11-05.md` | `task` | 6,924 | `dece9e5e3b5c` | `DELETE` |
| 19 | `.agents/tasks/RESULTS-2026-11-14.md` | `task` | 6,957 | `84729b59a2c4` | `DELETE` |
| 20 | `.agents/tasks/TASK-20261105-01-CI-FAILURE.md` | `task` | 2,438 | `60147995cb10` | `DELETE` |
| 21 | `.agents/tasks/TASK-20261105-02-UPSTREAM-DISCUSSIONS.md` | `task` | 1,895 | `f1afe2fe9d5b` | `DELETE` |
| 22 | `.agents/tasks/TASK-20261112-009-HARNESS-BOOT-DIAGNOSTICS.md` | `task` | 981 | `06aca5f59847` | `DELETE` |
| 23 | `.agents/tasks/TASK-20261112-013-RENDER-CONTROLS-CI.md` | `task` | 873 | `ebfab93ca22b` | `DELETE` |
| 24 | `.agents/tasks/TASK-TSK-20261121-017-dsh-remedy：用公开-#13983-报告更新事实卡（下次发版_经本人确认后发）.md` | `task` | 1,442 | `95b35c6427b0` | `DELETE` |
| 25 | `.agents/tasks/TASK-TSK-20261121-018-dsh-remedy：发布-P-0001-外部印证-X-帖（只发-X，先过-kb-promo-che.md` | `task` | 1,965 | `940faad397aa` | `DELETE` |
| 26 | `.agents/tasks/TASK-TSK-20261123-019-#14013-follow-up_-prepare-boundary-correct-answer-.md` | `task` | 986 | `7cf96ca59321` | `DELETE` |
| 27 | `.agents/tasks/TASK-TSK-20261130-024-dsh-triage_-document-DSH_TRIAGE_ASAR-and-detect-cu.md` | `task` | 1,492 | `eb048201a5d9` | `DELETE` |
| 28 | `.agents/tasks/TASK-TSK-20261130-025-GitHub-issue-#1：请-CyrusCCSY-复跑-0.3.15-的-Windows-默认.md` | `task` | 1,019 | `d5cefa673aa3` | `DELETE` |
| 29 | `.github/workflows/ci.yml` | `policy` | 4,902 | `bc11b197ca4e` | `KEEP_EXTERNAL_USER_DOC` |
| 30 | `.github/workflows/d5-window.yml` | `policy` | 3,473 | `b857a990319e` | `KEEP_EXTERNAL_USER_DOC` |
| 31 | `.github/workflows/watch-upstream.yml` | `policy` | 4,309 | `45975b4afe64` | `KEEP_EXTERNAL_USER_DOC` |
| 32 | `AGENTS.md` | `root-doc` | 81,343 | `b846ce466d38` | `ABLATION_CANDIDATE` |
| 33 | `CHANGELOG.md` | `root-doc` | 37,777 | `b3950085f0b6` | `KEEP_EXTERNAL_USER_DOC` |
| 34 | `COMPLIANCE.md` | `root-doc` | 1,903 | `e48988367ced` | `ABLATION_CANDIDATE` |
| 35 | `CONTRIBUTING.md` | `root-doc` | 6,163 | `26cb3c51adcc` | `KEEP_EXTERNAL_USER_DOC` |
| 36 | `INDEX.md` | `root-doc` | 147,969 | `c24d5f776647` | `MECHANIZE_THEN_DELETE` |
| 37 | `LICENSE` | `root-doc` | 1,082 | `acf9f8e730e0` | `KEEP_EXTERNAL_USER_DOC` |
| 38 | `NOTICE` | `root-doc` | 1,883 | `f6546188be7e` | `KEEP_EXTERNAL_USER_DOC` |
| 39 | `PROJECT_RULES.md` | `root-doc` | 9,213 | `3f333e37137f` | `ABLATION_CANDIDATE` |
| 40 | `README.md` | `root-doc` | 16,455 | `549aa6be73de` | `KEEP_EXTERNAL_USER_DOC` |
| 41 | `README.zh-CN.md` | `root-doc` | 16,455 | `549aa6be73de` | `KEEP_EXTERNAL_USER_DOC` |
| 42 | `SECURITY.md` | `root-doc` | 327 | `ba2efece1788` | `KEEP_EXTERNAL_USER_DOC` |
| 43 | `_archive/ARCHIVE_MANIFEST.md` | `policy` | 20,476 | `56bdc50c0586` | `KEEP_EXTERNAL_USER_DOC` |
| 44 | `audit/AI_DISCLOSURE_LOG.md` | `audit` | 301,464 | `172ae5ec8057` | `DELETE` |
| 45 | `audit/AUDIT_2026-10-26_R3.md` | `audit` | 7,901 | `a5784d905720` | `DELETE` |
| 46 | `audit/AUDIT_2026-10-26_R4.md` | `audit` | 5,777 | `1334558d198e` | `DELETE` |
| 47 | `audit/AUDIT_2026-10-26_R5.md` | `audit` | 6,553 | `d6d4d88125fd` | `DELETE` |
| 48 | `audit/AUDIT_2026-10-26_R6.md` | `audit` | 12,660 | `daae4b356469` | `DELETE` |
| 49 | `audit/AUDIT_2026-10-27_R10.md` | `audit` | 6,295 | `ec1db8f5b05e` | `DELETE` |
| 50 | `audit/AUDIT_2026-10-27_R12.md` | `audit` | 16,345 | `8d16ceda4e8e` | `DELETE` |
| 51 | `audit/AUDIT_2026-10-27_R13.md` | `audit` | 8,581 | `e95fc2894351` | `DELETE` |
| 52 | `audit/AUDIT_2026-10-27_R15.md` | `audit` | 4,365 | `2336872334ba` | `DELETE` |
| 53 | `audit/AUDIT_2026-10-27_R16.md` | `audit` | 3,638 | `ad4eeaf0d316` | `DELETE` |
| 54 | `audit/AUDIT_2026-10-27_R17.md` | `audit` | 6,254 | `68d0c7941163` | `DELETE` |
| 55 | `audit/AUDIT_2026-10-27_R18.md` | `audit` | 5,307 | `c0a862e77575` | `DELETE` |
| 56 | `audit/AUDIT_2026-10-27_R7.md` | `audit` | 10,368 | `3039420dfd3e` | `DELETE` |
| 57 | `audit/AUDIT_2026-10-27_R8.md` | `audit` | 6,575 | `e039fe8eb274` | `DELETE` |
| 58 | `audit/AUDIT_2026-10-27_R9.md` | `audit` | 8,863 | `4ee206935dd3` | `DELETE` |
| 59 | `audit/AUDIT_2026-10-28_R14.md` | `audit` | 9,998 | `e9a89d0febdd` | `DELETE` |
| 60 | `audit/AUDIT_2026-10-28_R19.md` | `audit` | 8,321 | `2c2ecac96242` | `DELETE` |
| 61 | `audit/AUDIT_2026-10-28_R20.md` | `audit` | 5,662 | `572cc9a5a7a2` | `DELETE` |
| 62 | `audit/AUDIT_2026-10-28_R22.md` | `audit` | 7,976 | `96cb654b35f5` | `DELETE` |
| 63 | `audit/AUDIT_2026-10-28_R23.md` | `audit` | 7,135 | `b697af9be353` | `DELETE` |
| 64 | `audit/AUDIT_2026-10-28_R24.md` | `audit` | 5,794 | `8d29b7462d78` | `DELETE` |
| 65 | `audit/AUDIT_2026-10-28_R26.md` | `audit` | 7,974 | `127aee969343` | `DELETE` |
| 66 | `audit/AUDIT_2026-10-28_R29.md` | `audit` | 10,652 | `055472d4ff87` | `DELETE` |
| 67 | `audit/AUDIT_2026-10-28_R30.md` | `audit` | 9,228 | `5ca56045ed20` | `DELETE` |
| 68 | `audit/AUDIT_2026-10-28_R31.md` | `audit` | 11,195 | `bf785dae2305` | `DELETE` |
| 69 | `audit/AUDIT_2026-10-29_R27.md` | `audit` | 8,046 | `1c4c77204f2f` | `DELETE` |
| 70 | `audit/AUDIT_2026-10-29_R28.md` | `audit` | 6,225 | `e5d881f1d59e` | `DELETE` |
| 71 | `audit/AUDIT_2026-10-29_R36.md` | `audit` | 6,279 | `2dbee17e80ce` | `DELETE` |
| 72 | `audit/AUDIT_2026-10-29_R37.md` | `audit` | 6,696 | `c2efdb5c9abe` | `DELETE` |
| 73 | `audit/AUDIT_2026-10-29_R38.md` | `audit` | 7,278 | `b62e94867daa` | `DELETE` |
| 74 | `audit/AUDIT_2026-10-29_R40.md` | `audit` | 8,612 | `dbe10e3a2611` | `DELETE` |
| 75 | `audit/AUDIT_2026-10-29_R44.md` | `audit` | 8,802 | `2cf80744bbe7` | `DELETE` |
| 76 | `audit/AUDIT_2026-10-29_R45.md` | `audit` | 7,195 | `570ec5ba2200` | `DELETE` |
| 77 | `audit/AUDIT_2026-10-29_R47.md` | `audit` | 8,321 | `56abbf4ab870` | `DELETE` |
| 78 | `audit/AUDIT_2026-10-29_R48.md` | `audit` | 11,110 | `62f4f248392c` | `DELETE` |
| 79 | `audit/AUDIT_2026-10-30_R41-R42.md` | `audit` | 7,242 | `3faa2c059c69` | `DELETE` |
| 80 | `audit/AUDIT_2026-10-30_R49.md` | `audit` | 14,306 | `ec7790a7675e` | `DELETE` |
| 81 | `audit/AUDIT_2026-10-31_R52.md` | `audit` | 6,354 | `986ee53477c8` | `DELETE` |
| 82 | `audit/AUDIT_2026-11-02_R62.md` | `audit` | 14,344 | `f1c4c4a379b7` | `DELETE` |
| 83 | `audit/AUDIT_2026-11-02_R64.md` | `audit` | 8,199 | `cdd3f60ff278` | `DELETE` |
| 84 | `audit/AUDIT_2026-11-02_R65.md` | `audit` | 6,230 | `ce78b25d78ba` | `DELETE` |
| 85 | `audit/AUDIT_2026-11-02_R66.md` | `audit` | 10,433 | `1c4442210281` | `DELETE` |
| 86 | `audit/AUDIT_2026-11-02_R67.md` | `audit` | 4,877 | `def4156f77d9` | `DELETE` |
| 87 | `audit/AUDIT_2026-11-02_R68.md` | `audit` | 3,825 | `b906ba6eba20` | `DELETE` |
| 88 | `audit/AUDIT_2026-11-02_R70.md` | `audit` | 5,930 | `26a3712c635b` | `DELETE` |
| 89 | `audit/AUDIT_2026-11-02_R71.md` | `audit` | 10,789 | `d7d6faf647d8` | `DELETE` |
| 90 | `audit/AUDIT_2026-11-29_R130.md` | `audit` | 4,461 | `7081ea9e8df7` | `DELETE` |
| 91 | `audit/INCIDENT_2026-11-01_partial-publish.md` | `audit` | 5,551 | `c8d7beda2624` | `DELETE` |
| 92 | `audit/INCIDENT_2026-11-02_missing-signals-0.3.3.md` | `audit` | 7,299 | `94cfbfa358c6` | `DELETE` |
| 93 | `audit/RECON_2026-11-02_classifier-v2.md` | `audit` | 4,972 | `d609cd6248db` | `DELETE` |
| 94 | `audit/RECON_2026-11-02_classifier-v3.md` | `audit` | 4,538 | `e55c32548541` | `DELETE` |
| 95 | `audit/RECON_2026-11-02_question-coverage.md` | `audit` | 10,545 | `2f7f41506391` | `DELETE` |
| 96 | `audit/RECON_2026-11-02_upstream-help.md` | `audit` | 6,711 | `49afc71c39a0` | `DELETE` |
| 97 | `audit/RECON_2026-11-12_composition-source.md` | `audit` | 7,474 | `36e5039c16cb` | `DELETE` |
| 98 | `audit/RECON_2026-11-12_desktop-misreport.md` | `audit` | 10,758 | `01e348db157c` | `DELETE` |
| 99 | `audit/SIGNOFF.md` | `audit` | 55,429 | `c39284c9810a` | `KEEP_EXTERNAL_USER_DOC` |
| 100 | `audit/USER-TEST_2026-10-30_R51.md` | `audit` | 11,886 | `a4099f12946a` | `DELETE` |
| 101 | `audit/blind_spots.json` | `audit` | 112,267 | `0417106fbecb` | `KEEP_EXTERNAL_USER_DOC` |
| 102 | `audit/gate_ledger.json` | `audit` | 5,373 | `83c57e9f6cd0` | `KEEP_EXTERNAL_USER_DOC` |
| 103 | `audit/step_reviews.json` | `audit` | 1,627,377 | `bf1f2c8f2457` | `DELETE` |
| 104 | `backup/BACKUP_POLICY.md` | `policy` | 2,756 | `fea53ff2b614` | `DELETE` |
| 105 | `docs/00-vision.md` | `doc` | 5,928 | `948c3cce270e` | `DELETE` |
| 106 | `docs/01-competitors.md` | `doc` | 5,877 | `292978e50131` | `DELETE` |
| 107 | `docs/02-signal-sources.md` | `doc` | 4,572 | `5573a6b39717` | `DELETE` |
| 108 | `docs/03-failure-taxonomy.md` | `doc` | 4,174 | `fb7fee3de736` | `DELETE` |
| 109 | `docs/04-admission-semantics.md` | `doc` | 4,590 | `bf2d38313f41` | `ABLATION_CANDIDATE` |
| 110 | `docs/05-verdict-contract.md` | `doc` | 18,344 | `84772854fbaa` | `ABLATION_CANDIDATE` |
| 111 | `docs/07-environment.md` | `doc` | 6,353 | `c5f516ee672e` | `DELETE` |
| 112 | `docs/08-conventions.md` | `doc` | 6,174 | `18dadb5d2449` | `ABLATION_CANDIDATE` |
| 113 | `docs/09-open-source-borrowing.md` | `doc` | 12,082 | `e0253b46bb41` | `DELETE` |
| 114 | `docs/10-adjacent-tools.md` | `doc` | 7,931 | `bf1b34067f67` | `DELETE` |
| 115 | `docs/11-d-path.md` | `doc` | 10,317 | `44b160f9e328` | `DELETE` |
| 116 | `docs/AGENT-WORKFLOW.md` | `doc` | 9,104 | `57907e9076b0` | `DELETE` |
| 117 | `docs/AI_HANDOVER.md` | `doc` | 3,961 | `4003c2558686` | `DELETE` |
| 118 | `docs/BACKLOG.md` | `doc` | 101,404 | `0d98fd0e6962` | `DELETE` |
| 119 | `docs/DESIGN-MAP.md` | `doc` | 4,500 | `1662192cf660` | `DELETE` |
| 120 | `docs/HANDOFF.md` | `doc` | 298,324 | `360fb8c110a9` | `KEEP_EXTERNAL_USER_DOC` |
| 121 | `docs/OPERATIONS.md` | `doc` | 7,963 | `a502135e4af6` | `DELETE` |
| 122 | `docs/ROADMAP.md` | `doc` | 79,371 | `26c24d8a5fba` | `KEEP_EXTERNAL_USER_DOC` |
| 123 | `docs/SECURITY.md` | `doc` | 10,064 | `c97ad6fc73ac` | `KEEP_EXTERNAL_USER_DOC` |
| 124 | `docs/adr/0001-result-over-exceptions.md` | `adr` | 1,184 | `a577f17ab710` | `ABLATION_CANDIDATE` |
| 125 | `docs/adr/0002-override-is-not-a-collision.md` | `adr` | 2,032 | `56a0b25d3b86` | `ABLATION_CANDIDATE` |
| 126 | `docs/adr/0003-zero-dep-gates-with-mutation.md` | `adr` | 1,504 | `5851cd1af917` | `ABLATION_CANDIDATE` |
| 127 | `docs/adr/0004-external-candidate-boundary.md` | `adr` | 5,438 | `b4698256572c` | `ABLATION_CANDIDATE` |
| 128 | `docs/adr/0005-render-backends.md` | `adr` | 4,098 | `1c64189f7452` | `ABLATION_CANDIDATE` |
| 129 | `docs/adr/0006-probe-budget-promise.md` | `adr` | 7,584 | `c661a0b79234` | `ABLATION_CANDIDATE` |
| 130 | `docs/adr/0007-sandbox-build-policy.md` | `adr` | 6,435 | `0d024fefbadd` | `ABLATION_CANDIDATE` |
| 131 | `docs/adr/0008-unsettled-wait.md` | `adr` | 18,375 | `5a3e0bbfe7e1` | `ABLATION_CANDIDATE` |
| 132 | `docs/adr/0009-agent-scope-reads.md` | `adr` | 7,476 | `e6ddafa5edda` | `ABLATION_CANDIDATE` |
| 133 | `docs/adr/0010-same-source-in-tab.md` | `adr` | 5,303 | `ba90c5ea4fd6` | `ABLATION_CANDIDATE` |
| 134 | `docs/adr/0011-reflow-evidence-tier.md` | `adr` | 19,936 | `9ffc28b1932e` | `ABLATION_CANDIDATE` |
| 135 | `docs/adr/0013-upgrade-day-front-door.md` | `adr` | 4,831 | `313de3e24fb9` | `ABLATION_CANDIDATE` |
| 136 | `docs/adr/0014-host-header-allowlist.md` | `adr` | 8,634 | `c2ef7cd6413a` | `ABLATION_CANDIDATE` |
| 137 | `docs/adr/0015-local-panel-rate-limit.md` | `adr` | 6,845 | `3be7667d4da2` | `ABLATION_CANDIDATE` |
| 138 | `docs/copy/README.md` | `copy` | 4,580 | `25f740ed2b4c` | `DELETE` |
| 139 | `docs/copy/STYLE.md` | `copy` | 2,284 | `2d4424d1ec00` | `DELETE` |
| 140 | `docs/copy/drafts/10458-followup.md` | `copy` | 2,365 | `1f6d0d0d014f` | `DELETE` |
| 141 | `docs/copy/drafts/10458-nested-app-boot.md` | `copy` | 1,872 | `31db980f53c5` | `DELETE` |
| 142 | `docs/copy/drafts/10759-shadowed-tools.md` | `copy` | 1,749 | `0edfde759909` | `DELETE` |
| 143 | `docs/copy/drafts/10849-dist-tag.md` | `copy` | 2,119 | `39bb6abfbe24` | `DELETE` |
| 144 | `docs/copy/drafts/10849-rc2-followup.md` | `copy` | 2,977 | `e8cd484e5047` | `DELETE` |
| 145 | `docs/copy/drafts/11149-compat-command.md` | `copy` | 1,685 | `e2e0a115841a` | `DELETE` |
| 146 | `docs/copy/drafts/11687-startup-log.md` | `copy` | 2,832 | `40a3c5b222ea` | `DELETE` |
| 147 | `docs/copy/drafts/12103-link-duplicate-cards.md` | `copy` | 1,833 | `ce872e46b923` | `DELETE` |
| 148 | `docs/copy/drafts/12192-duplicate-factory.md` | `copy` | 1,181 | `dd8bc4ae4478` | `DELETE` |
| 149 | `docs/copy/drafts/12209-dist-tag-update.md` | `copy` | 1,795 | `8cd6e6a8f3f0` | `DELETE` |
| 150 | `docs/copy/drafts/12209-followup.md` | `copy` | 2,179 | `2c0646a3e55c` | `DELETE` |
| 151 | `docs/copy/drafts/12210-cordis-gate.md` | `copy` | 1,846 | `27e3e06d969c` | `DELETE` |
| 152 | `docs/copy/drafts/12294-version-jump.md` | `copy` | 2,346 | `6d4b4688703d` | `DELETE` |
| 153 | `docs/copy/drafts/2026-11-11-036-issue1.md` | `copy` | 1,204 | `977ee1e136c6` | `DELETE` |
| 154 | `docs/copy/drafts/2026-11-17-13292-pinned-peers.md` | `copy` | 2,488 | `3161af11630b` | `DELETE` |
| 155 | `docs/copy/drafts/2026-11-17-13374-registration-dropped.md` | `copy` | 2,752 | `c1d6648a231e` | `DELETE` |
| 156 | `docs/copy/drafts/2026-11-17-13581-stale-junction.md` | `copy` | 2,670 | `0ad4529233d6` | `DELETE` |
| 157 | `docs/copy/drafts/2026-11-17-13609-bundle-missing.md` | `copy` | 2,988 | `1bc170b18461` | `DELETE` |
| 158 | `docs/copy/drafts/2026-11-17-13627-shadowing.md` | `copy` | 2,918 | `38609cdf892e` | `DELETE` |
| 159 | `docs/copy/drafts/2026-11-17-d1-attribution.md` | `copy` | 5,398 | `68a13ad3a906` | `DELETE` |
| 160 | `docs/copy/drafts/2026-11-17-devto-launch-in-numbers.md` | `copy` | 7,341 | `2a92293c1f84` | `DELETE` |
| 161 | `docs/copy/drafts/2026-11-18-13581-four-inputs.md` | `copy` | 2,251 | `a6a9d5632b47` | `DELETE` |
| 162 | `docs/copy/drafts/2026-11-18-13683-declaration.md` | `copy` | 2,250 | `a30bca4e96e2` | `DELETE` |
| 163 | `docs/copy/drafts/2026-11-19-13730-followup.md` | `copy` | 2,190 | `7e7f6b6a1160` | `DELETE` |
| 164 | `docs/copy/drafts/2026-11-19-13730-reply.md` | `copy` | 3,402 | `e4f9440394b6` | `DELETE` |
| 165 | `docs/copy/drafts/2026-11-19-devto-replies.md` | `copy` | 3,438 | `c284b195cb77` | `DELETE` |
| 166 | `docs/copy/drafts/2026-11-29-issue1-m18-reply.md` | `copy` | 1,611 | `92c3e023abc3` | `DELETE` |
| 167 | `docs/copy/drafts/2026-11-30-issue1-r133-windows-rerun-request.md` | `copy` | 1,459 | `1662af58f149` | `DELETE` |
| 168 | `docs/copy/drafts/2026-11-30-issue1-windows-custom-asar-reply.md` | `copy` | 2,342 | `26aa920d2489` | `DELETE` |
| 169 | `docs/copy/facts/2026-11-05-10458-followup.md` | `copy` | 4,586 | `c3cc593f1dc5` | `DELETE` |
| 170 | `docs/copy/facts/2026-11-05-12209-followup.md` | `copy` | 5,032 | `15faea2a18d4` | `DELETE` |
| 171 | `docs/copy/facts/2026-11-05-12294-version-jump.md` | `copy` | 3,541 | `d47029b5f4f8` | `DELETE` |
| 172 | `docs/copy/facts/2026-11-05-batch2.md` | `copy` | 6,743 | `79a6d18699ca` | `DELETE` |
| 173 | `docs/copy/facts/2026-11-05-outreach.md` | `copy` | 6,603 | `8a832eee4b37` | `DELETE` |
| 174 | `docs/copy/facts/2026-11-05-upstream-attribution.md` | `copy` | 7,040 | `d731aa276ab5` | `DELETE` |
| 175 | `docs/copy/facts/2026-11-11-036-release.md` | `copy` | 3,661 | `3af0a4bfc590` | `DELETE` |
| 176 | `docs/copy/facts/2026-11-11-t810-registry-drift.md` | `copy` | 2,525 | `f273dc4719f4` | `DELETE` |
| 177 | `docs/copy/facts/2026-11-12-10849-rc2-followup.md` | `copy` | 3,956 | `a07c0e1136b2` | `DELETE` |
| 178 | `docs/copy/facts/2026-11-12-11687-startup-log.md` | `copy` | 4,388 | `ce6fe3508a7c` | `DELETE` |
| 179 | `docs/copy/facts/2026-11-17-d1-attribution.md` | `copy` | 7,228 | `18c69037428c` | `DELETE` |
| 180 | `docs/copy/facts/2026-11-17-three-replies.md` | `copy` | 4,225 | `ca5eaaf3cf3f` | `DELETE` |
| 181 | `docs/copy/facts/2026-11-17-traffic-post.md` | `copy` | 3,193 | `72a38d47d9e1` | `DELETE` |
| 182 | `docs/copy/facts/2026-11-17-two-followups.md` | `copy` | 3,580 | `1e9ac2041a09` | `DELETE` |
| 183 | `docs/copy/facts/2026-11-18-followup-facts.md` | `copy` | 3,908 | `6916ceb0bdea` | `DELETE` |
| 184 | `docs/copy/facts/2026-11-19-updater-drift.md` | `copy` | 5,997 | `d71d891d4a14` | `DELETE` |
| 185 | `docs/copy/facts/2026-11-21-13730-third-party-verification.md` | `copy` | 5,279 | `1953df5e7c93` | `DELETE` |
| 186 | `docs/copy/facts/2026-11-21-two-notices-technical-core.md` | `copy` | 5,684 | `5980648b3ba2` | `DELETE` |
| 187 | `docs/copy/facts/2026-11-29-issue1-m18-fix.md` | `copy` | 2,502 | `d6f07f8c105d` | `DELETE` |
| 188 | `docs/copy/facts/2026-11-29-issue1-nested-kernel-root.md` | `copy` | 4,710 | `b13311a2b00a` | `DELETE` |
| 189 | `docs/copy/facts/2026-11-30-issue1-r133-windows-rerun-request.md` | `copy` | 2,250 | `aa4629936615` | `DELETE` |
| 190 | `docs/copy/facts/2026-11-30-issue1-windows-custom-asar.md` | `copy` | 3,544 | `7809bbaf4083` | `DELETE` |
| 191 | `docs/copy/outreach.json` | `copy` | 29,627 | `e6fbe3012830` | `DELETE` |
| 192 | `docs/d5-close-runbook.md` | `doc` | 13,935 | `83d84d9fa548` | `DELETE` |
| 193 | `docs/distribution/T-810/00-README.md` | `distribution` | 7,634 | `6e8b51839f88` | `DELETE` |
| 194 | `docs/distribution/T-810/01-show-your-plugins.md` | `distribution` | 4,993 | `a4709253c175` | `DELETE` |
| 195 | `docs/distribution/T-810/02-github-fault-diagnosis.md` | `distribution` | 2,413 | `1fb0676f9dea` | `DELETE` |
| 196 | `docs/distribution/T-810/03-x-en.md` | `distribution` | 4,027 | `ef4ff71b47c7` | `DELETE` |
| 197 | `docs/distribution/T-810/04-zh-longform.md` | `distribution` | 6,533 | `b070bbb7a630` | `DELETE` |
| 198 | `docs/distribution/T-810/05-bili-script.md` | `distribution` | 3,318 | `1cb3a23507fe` | `DELETE` |
| 199 | `docs/distribution/T-810/06-reply-8202-mcp-client.md` | `distribution` | 4,318 | `3b79f1e9139b` | `DELETE` |
| 200 | `docs/distribution/T-810/07-reply-10849-dist-tag.md` | `distribution` | 4,283 | `1d011fa7ac31` | `DELETE` |
| 201 | `docs/distribution/T-810/08-reply-11687-not-declaration.md` | `distribution` | 4,045 | `69d951e32fce` | `DELETE` |
| 202 | `docs/distribution/T-810/registry.json` | `distribution` | 7,219 | `74d23d5802d4` | `DELETE` |
| 203 | `docs/distribution/answer-kit.md` | `distribution` | 5,992 | `eb25f07a42d3` | `DELETE` |
| 204 | `docs/distribution/awesome-dsh-plugin.md` | `distribution` | 8,311 | `57cb51b19427` | `DELETE` |
| 205 | `docs/distribution/channels.json` | `distribution` | 3,666 | `afabc852efc2` | `DELETE` |
| 206 | `docs/distribution/posting-runbook.md` | `distribution` | 4,991 | `cb05e1c6ea2d` | `DELETE` |
| 207 | `docs/distribution/pr-65-status.md` | `distribution` | 20,074 | `f9316045c431` | `DELETE` |
| 208 | `docs/distribution/promotion-playbook.md` | `distribution` | 10,386 | `de76bd12bbdd` | `DELETE` |
| 209 | `docs/distribution/promotion.md` | `distribution` | 7,781 | `896f51fea4f6` | `DELETE` |
| 210 | `docs/distribution/reddit-and-hn-posts.md` | `distribution` | 6,532 | `23e0d4a4cefa` | `DELETE` |
| 211 | `docs/market/index.json` | `market` | 2,210 | `7a3cc01a8831` | `DELETE` |
| 212 | `docs/market/listing_en.md` | `market` | 8,404 | `3d5f1c386c5a` | `KEEP_EXTERNAL_USER_DOC` |
| 213 | `docs/market/listing_zh.md` | `market` | 8,418 | `0ee5fedab6f7` | `KEEP_EXTERNAL_USER_DOC` |
| 214 | `docs/market/submissions/README.md` | `market` | 14,178 | `089a4b8817f9` | `DELETE` |
| 215 | `docs/market/submissions/awesome-lists.md` | `market` | 4,344 | `b92e142a7c4c` | `DELETE` |
| 216 | `docs/market/submissions/community-plugins-entry.json` | `market` | 839 | `a06de614180f` | `DELETE` |
| 217 | `docs/market/submissions/community-plugins-pr.md` | `market` | 2,771 | `f091211f19d2` | `DELETE` |
| 218 | `docs/market/submissions/dsh-so-note.md` | `market` | 5,309 | `5f64a0d41744` | `DELETE` |
| 219 | `docs/posts/01-tool-disappeared.md` | `doc` | 4,231 | `7ab2eb483d65` | `DELETE` |
| 220 | `docs/posts/02-white-screen.md` | `doc` | 3,948 | `9daecf1397a9` | `DELETE` |
| 221 | `docs/posts/03-before-you-upgrade.md` | `doc` | 5,664 | `85dff673bb69` | `DELETE` |
| 222 | `docs/posts/README.md` | `doc` | 1,663 | `d187665fe39d` | `DELETE` |
| 223 | `docs/research/2026-11-17-traffic-audit.md` | `doc` | 10,023 | `76c88a445bd6` | `DELETE` |
| 224 | `docs/specs/D5-measurement.md` | `spec` | 6,955 | `8b2e1c98d23b` | `ABLATION_CANDIDATE` |
| 225 | `docs/specs/M0-skeleton.md` | `spec` | 1,840 | `21e27e946025` | `ABLATION_CANDIDATE` |
| 226 | `docs/specs/M1-why.md` | `spec` | 4,465 | `2398768f854e` | `ABLATION_CANDIDATE` |
| 227 | `docs/specs/M10-desktop-bridge.md` | `spec` | 8,894 | `bd819e395318` | `ABLATION_CANDIDATE` |
| 228 | `docs/specs/M11-kernel-resolution.md` | `spec` | 13,071 | `eb18ba5541c1` | `ABLATION_CANDIDATE` |
| 229 | `docs/specs/M12-surface-scope.md` | `spec` | 6,129 | `f32dad3d52b9` | `ABLATION_CANDIDATE` |
| 230 | `docs/specs/M13-row-resolution.md` | `spec` | 10,035 | `faebd67590c4` | `ABLATION_CANDIDATE` |
| 231 | `docs/specs/M14-kernel-asar.md` | `spec` | 6,940 | `c223cab9ad6c` | `ABLATION_CANDIDATE` |
| 232 | `docs/specs/M16-composition-source.md` | `spec` | 9,221 | `3bf87316c5b2` | `ABLATION_CANDIDATE` |
| 233 | `docs/specs/M18-nested-kernel-root.md` | `spec` | 9,087 | `aebc4bcb14a1` | `ABLATION_CANDIDATE` |
| 234 | `docs/specs/M19-desktop-asar-discovery.md` | `spec` | 7,360 | `c24598d45076` | `ABLATION_CANDIDATE` |
| 235 | `docs/specs/M2-capabilities.md` | `spec` | 5,882 | `e63554061e67` | `ABLATION_CANDIDATE` |
| 236 | `docs/specs/M2-inventory.md` | `spec` | 12,949 | `d6031267e422` | `ABLATION_CANDIDATE` |
| 237 | `docs/specs/M3-probe.md` | `spec` | 59,536 | `acc358c7b5b6` | `ABLATION_CANDIDATE` |
| 238 | `docs/specs/M4-surface.md` | `spec` | 28,712 | `acbfa4a626cb` | `ABLATION_CANDIDATE` |
| 239 | `docs/specs/M5-reflow.md` | `spec` | 36,633 | `256746fe6aff` | `ABLATION_CANDIDATE` |
| 240 | `docs/specs/M5-upgrade.md` | `spec` | 32,152 | `69ff7183b54a` | `ABLATION_CANDIDATE` |
| 241 | `docs/specs/M6-upgrade-day.md` | `spec` | 8,987 | `18cb50f3c575` | `ABLATION_CANDIDATE` |
| 242 | `docs/specs/M7-autofix.md` | `spec` | 3,824 | `50f4561c1ac6` | `ABLATION_CANDIDATE` |
| 243 | `docs/specs/M8-rescue.md` | `spec` | 9,355 | `bd5b95d36b9e` | `ABLATION_CANDIDATE` |
| 244 | `docs/specs/M9-downgrade-trap.md` | `spec` | 8,923 | `1825f117e45c` | `ABLATION_CANDIDATE` |
| 245 | `docs/specs/X1-reply-command-pack.md` | `spec` | 6,293 | `ddc9dc123fe3` | `ABLATION_CANDIDATE` |
| 246 | `docs/specs/X2-name-extraction-precision.md` | `spec` | 5,652 | `eff36d4e83ca` | `ABLATION_CANDIDATE` |
| 247 | `docs/specs/X3-not-relevant-means-no-signal.md` | `spec` | 5,396 | `b217ad0d1996` | `ABLATION_CANDIDATE` |
| 248 | `docs/specs/question-coverage.md` | `spec` | 14,328 | `e1bb497d9b6b` | `ABLATION_CANDIDATE` |
| 249 | `packages/core/README.md` | `package-readme` | 1,507 | `80ab770cd023` | `KEEP_EXTERNAL_USER_DOC` |
| 250 | `packages/plugin/README.md` | `package-readme` | 7,171 | `667d91328006` | `KEEP_EXTERNAL_USER_DOC` |
| 251 | `packages/probe/README.md` | `package-readme` | 941 | `98c006e8a202` | `KEEP_EXTERNAL_USER_DOC` |
| 252 | `packages/signals/README.md` | `package-readme` | 934 | `57ffb7d2898c` | `KEEP_EXTERNAL_USER_DOC` |

