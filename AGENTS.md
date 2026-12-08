# dsh-triage Agents Guide

- **Boundary**: Work strictly inside `dsh-triage/` (never modify `../dsh-remedy/` or container root files).
- **Platform**: Windows PowerShell uses UTF-8 (`chcp 65001`). Run full verification outside the sandbox (`BypassSandbox: true` on Windows for `%TEMP%`/symlink tests).
- **Verification**: Run before finishing:
  - `pnpm run verify` (build, typecheck, all tests, active gates)
  - `node scripts/gate.mjs --mutate` (negative controls must catch all active gates)
