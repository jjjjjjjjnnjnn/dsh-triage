# Codebase Reduction Report (`dsh-triage`)

## 1. Summary Metrics (Non-`dist` `.ts` / `.js` / `.mjs` under `packages/`)

| Metric | Baseline (`HEAD 19c3624`) | Refactored (Gate-2 Repair Pass A) | Reduction | Target Ceiling (`<= 50%`) | Status |
|---|---:|---:|---:|---:|---|
| Files | 57 | 54 | -3 (-5.26%) | — | — |
| Total Bytes | 943,167 | **471,515** | **-471,652 (-50.01%)** | <= 471,583 | **PASS** |
| Total Lines | 21,897 | **6,991** | **-14,906 (-68.07%)** | — | — |
| Non-Blank Lines | 20,540 | **6,380** | **-14,160 (-68.94%)** | <= 10,270 | **PASS** |
| Non-Comment Lines | 15,830 | **6,327** | **-9,503 (-60.03%)** | <= 7,915 | **PASS** |

- Headroom under 50% ceiling (`471,583 B`): **68 B** (post Gate-2 Repair Pass A + POSIX `win32.dirname` CI parity fix in `packages/core/src/kernel-probe.ts`: SemVer parity fixes, `.sha256` sidecar cache coherence, `cmdFix --json` redaction, `B3` 2-slot `RtSlot`/`VerdictMemo` optimizations, and full comma-operator removal across `packages/*/src`).

---

## 2. Per-Package Breakdown (Post Gate-2 Repair Pass A)

| Package | Files | Bytes | Lines | Non-Blank Lines | Non-Comment Lines |
|---|---:|---:|---:|---:|---:|
| `@dsh-triage/core` | 15 | 164,215 | 2,455 | 2,235 | 2,220 |
| `@dsh-triage/plugin` | 28 | 216,364 | 3,153 | 2,894 | 2,869 |
| `@dsh-triage/probe` | 7 | 80,536 | 1,228 | 1,121 | 1,112 |
| `@dsh-triage/signals` | 4 | 10,400 | 155 | 130 | 126 |
| **Total** | **54** | **471,515** | **6,991** | **6,380** | **6,327** |

---

## 3. Anti-Golfing & Code-Quality AST Audit

Verified via TypeScript compiler AST walk (`ts.createSourceFile` across all `.ts` files) and source scan across all `.ts/.js/.mjs` files under `packages/`:

- **Packed statements on same line (`packed`)**: `0`
- **Explicit `any` type annotations (`anys`)**: `0`
- **TypeScript suppression directives (`@ts-ignore` / `@ts-nocheck` / `@ts-expect-error`)**: `0`
- **`localeCompare` occurrences**: `0` (all ordering uses `compareAscii`)
- **Comma-operator side-effect expressions (`commaCount`)**: `0` across all `.ts` files under `packages/*/src`

---

## 4. Structural Consolidations Implemented

1. **Declarative CLI Specification & Lazy Loading (`packages/plugin/src/cli-spec.ts`, `cli.ts`, `cli-commands.ts`, `cli-shared.ts`)**:
   - Replaced duplicated CLI command dispatch, help tables, and argument validation switches with single-source declarative `CLI_COMMANDS` and `CLI_FLAGS` metadata tables driving `buildHelpText` and `parseArgs`.
   - Split heavy command execution into lazy `import()` modules (`cli-commands.js`, `cli-upgrade.js`, `serve.js`, `fit.js`, `badge.js`, `index-source.js`, `@dsh-triage/probe`).
   - Factored shared backup/restore/journal/error helpers (`errMsg`, `isRec`, `undoSingleFile`) across `fix.ts`, `rescue.ts`, `audit-data.ts`, and `cli-shared.ts`.
2. **Core Module Consolidation (`packages/core/src/`)**:
   - Consolidated small helper modules (`compat-channel`, `duplicates`, `version-drift` into `verdict.ts`; `update-order`, `upgrade-target`, `upgrade-card` into `upgrade.ts`; `capabilities` into `inventory.ts`) while keeping `exemption.ts` separate to preserve the static `node:fs` import boundary governance invariant and keeping `index.ts` public exports 100% intact.
   - Unified `pushBucket`, `uniqSort`, `isRecord`, `errMsg`, `readSlices`, and `rowVerdictWithAdmission` across `core`, `probe`, and `plugin`.
   - Replaced verbose message tables in `messages.ts` with shared group/token dictionaries while preserving exact localized output strings.
3. **Host Route, Probe & UI Streamlining (`packages/probe/src/`, `packages/plugin/src/`)**:
   - Consolidated `host-summary-route.ts` and `host-upgrade-route.ts` route helpers into `host-audit-route.ts` with thin backward-compatible re-exports.
   - Consolidated shared `ProbeRun` / `BootSegments` / `HostReadiness` / `HttpProbeResult` types and step-abort flow in `probe/src/exec.ts` and `host.ts`.
   - Streamlined `plugin/src/serve.ts` panel HTML/CSS/JS DOM helpers, `client.js` view/dictionary helpers (removing a duplicate top-level constant block), `cli-commands.ts`, `cli-upgrade.ts`, `fix.ts`, and `outcomes/store.ts` while preserving every UI, bridge, redaction, and schema contract.

---

## 5. Reproduction Command

```powershell
# Walk packages/ excluding dist/ and node_modules/ for .ts/.js/.mjs files and run AST checks:
node -e "const fs=require('fs'),path=require('path'),ts=require('typescript');let bytes=0,files=0,packed=0,anys=0,ign=0,lc=0;function walk(d){for(const e of fs.readdirSync(d,{withFileTypes:true})){const p=path.join(d,e.name);if(e.isDirectory()){if(e.name!=='dist'&&e.name!=='node_modules')walk(p);continue;}if(!/\.(ts|js|mjs)$/.test(e.name))continue;files++;const s=fs.readFileSync(p,'utf8');bytes+=Buffer.byteLength(s);if(/localeCompare/.test(s))lc++;if(/@ts-(ignore|nocheck|expect-error)/.test(s))ign++;if(e.name.endsWith('.ts')){const sf=ts.createSourceFile(p,s,ts.ScriptTarget.Latest,true);const vis=(n)=>{if(n.kind===ts.SyntaxKind.AnyKeyword)anys++;if(ts.isBlock(n)||ts.isSourceFile(n)){let prev=-1;for(const st of n.statements){const l=sf.getLineAndCharacterOfPosition(st.getStart(sf)).line;if(l===prev)packed++;prev=l;}}ts.forEachChild(n,vis);};vis(sf);}}}walk('packages');console.log({files,bytes,packed,anys,ign,localeCompare:lc});"
```
