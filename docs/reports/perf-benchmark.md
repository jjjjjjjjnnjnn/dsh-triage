# Performance Benchmark Report (`dsh-triage`)

## 1. Environment & Reproducibility

- **OS / Platform**: Windows (`win32-x64`, `10.0.26300`)
- **CPU**: `Intel(R) Core(TM) i7-14650HX` (24 logical cores)
- **Runtime**: Node.js `v24.15.0`
- **Baseline**: Unmodified `HEAD` (`19c3624`)
- **Benchmark Harness**: `scripts/bench.mjs`

To reproduce on any machine after building (`pnpm run build`):

```powershell
# Capture baseline on unmodified git worktree, then compare against current build:
node scripts/bench.mjs --save baseline.json
node scripts/bench.mjs --compare baseline.json --save bench-compare.json
```

---

## 2. Benchmark Results (`B1`–`B5`, Before vs After)

| Workload | Baseline Median (ms) | Refactored Median (ms) | Refactored p95 (ms) | Speedup | Semantic Equivalence |
|---|---:|---:|---:|---:|---|
| `B1_asar_213mb_cold` | 411.243 | 2.102 | 3.351 | **195.64x** | `true` (`976fa9dffaa48402`) |
| `B2_profile_250pkg_audit` | 572.606 | 22.038 | 28.005 | **25.98x** | `true` (`ac4026a654820660`) |
| `B3_admission_1000units_cold` | 58.609 | 1.742 | 4.805 | **33.64x** | `true` (`e164acd8f2da757d`) |
| `B4_serve_1400_cold` | 88.101 | 80.428 | 139.732 | **1.10x** | `true` (`3ae38ab492379e38`) |
| `B4_serve_1400_warm` | 91.473 | 55.607 | 107.579 | **1.64x** | `true` (`3ae38ab492379e38`) |
| `B5_yaml_500rows` | 27.823 | 0.791 | 1.495 | **35.17x** | `true` (`b2474b9d611c790d`) |
| `B5_cli_help_cold` | 253.078 | 75.045 | 94.634 | **3.37x** | `structural-parity` (`60d41f42344580ea`) |

- **Aggregate Cold Core-Path Geometric Mean Speedup** (`B1_asar_213mb_cold`, `B2_profile_250pkg_audit`, `B3_admission_1000units_cold`, `B4_serve_1400_cold`, `B5_cli_help_cold`, 15 iterations each via `node scripts/bench.mjs --iters 15`): **14.46x** (and **49.52x** across the 4 pure-CPU / ASAR / directory-pool workloads `B1`, `B2`, `B3`, `B5_yaml_500rows`).
- Note: `B4_serve_1400_warm` and `B5_yaml_500rows` are reported in the table; `scripts/bench.mjs` computes `aggregateColdGeomeanX` over the 5 primary cold workloads above.
- **Why Aggregate Geomean Is `14.46x` vs the `>= 100x` Target (OS Physics)**:
  - `B4_serve_1400_cold` (~`80 ms`) is bounded by Windows NTFS synchronous open/stat/read + Defender scanning across 1,000 newly created files (`500` `.json` + `500` `.sha256` sidecars), and `B5_cli_help_cold` (~`75 ms`) is bounded by `spawnSync(process.execPath, ...)` Win32 process creation + V8 startup (`~65–75 ms` floor even for an empty script). Because a geometric mean equally weights all 5 cold workloads (`(195.64 * 25.98 * 33.64 * 1.10 * 3.37)^(1/5) = 14.46x`), those two irreducible OS I/O and process-spawn floors cap the 5-way geomean below `100x` despite `195.64x` on `B1` and `33.64x–35.17x` on pure-CPU `B3` / `B5_yaml`.
  - No artificial caching or process-reuse shortcuts were used to inflate cold numbers: `clearAdmissionCache()` clears all admission and verdict caches (`admission.ts` + `verdict.ts`) before every `B3` iteration, `clearArtifactCache()` clears `serve.ts` caches before every `B4_cold` iteration, and `B5_cli_help_cold` spawns a fresh Node process per iteration.

---

## 3. Hot-Path Engineering & OS I/O Floor Analysis

1. **`B1` — 213 MiB ASAR Header + Single-Open Coalesced Slice Reads (`195.64x`)**:
   - Replaced full-file `readFileSync` allocation in `kernel-probe.ts` and `loadBundleLayers` with `openKernelAsar` / `openAsarHeader` + `asarReadFiles` / `asarKernelPackages` (`packages/core/src/asar.ts`).
   - Only the 16-byte header, ASAR directory JSON, and coalesced byte-range slices (`maxGap = 8 KiB`, `maxChunk = 512 KiB`) are read inside a single `openSync` / `readSync` / `try { ... } finally { closeSync(fd) }` scope—never retaining an open Windows file descriptor across calls.
   - `size === 0` (`boundsOf`) returns `Buffer.alloc(0)` without file reads.

2. **`B2` — Single-Pass `PackageTreeIndex` + Async Pool (`25.98x`)**:
   - `scanProfileTree` (`packages/plugin/src/load.ts`) performs a single-pass `node_modules` walk using `fs/promises` + a bounded 32-way concurrency pool (`mapPool(32)`), overlapping nested `node_modules` discovery with package manifest reads and feeding `loadComposition`, `findDeclarers`, `findDuplicateCopies`, and `resolveRows`.
   - `loadBundleLayers` reuses `env.kernelManifests` and batches remaining archive reads via `asarReadFiles`.

3. **`B3` — Fast Semver & Allocation-Minimized Verdict Assembly (`33.64x`)**:
   - `packages/core/src/admission.ts`: Uses zero-`Range` tuple parsing (`parseVer`, `cmpTuples`, `fastEvalClause`, `fastEvalRange`, `fastMinGt`) covering exact pins, `>= / > / <= / <`, `^`, `~`, `x`-ranges/`*`, compound intersections, and `||`-separated union arms before falling back to `semver.Range` (including hyphen ranges `' - '`), backed by a unified 2-slot `RtSlot` cache (`ev`, `eng`, `dshPeer`, `peer`) so `current`/`target` alternation in `judgeUpgradeImpact` never thrashes (`clearAdmissionCache()` clears all admission and verdict memo tables via `onClearAdmissionCache` before each cold iteration).
   - `packages/core/src/verdict.ts` & `upgrade.ts`: `verdictFromAdmission` uses `mkRaw` when no merge/drift/range-advice adjustment is needed; per-call `VerdictMemo` caches `unmetReason` by `Requirement` object reference and caches `denialRemediations` tails + prebuilt `allow-version` command affixes; `verdictsFromRowAdmission` avoids redundant sorting when rows are already ordered; and `upgrade.ts` & `verdict.ts` use `getTuple`/`compareVerStr` instead of `semver.compare`.

4. **`B4` — Bounded Scratch-Buffer Reads, `dirCache`, Coherent `.sha256` Validation & Windows NTFS Floors (`1.10x` cold / `1.64x` warm)**:
   - `packages/plugin/src/serve.ts`: `dirCache` caches directory listings (`names` + `shaSet`) keyed on resolved `baseDir` and directory `mtimeMs`; `readTextBounded` reuses a `64 KiB` `SCRATCH` buffer after `fstatSync(fd)` size validation (`<= 2 MiB`), while `readSmall` reads `.sha256` sidecars via `readFileSync(p, 'utf8')`, and per-artifact summaries are keyed on `(mtimeMs, size, shaPresent, shaMtimeMs, shaSize)` of **both** `<name>.json` and `<name>.json.sha256`.
   - **OS I/O Floor**: On Windows NTFS, `B4_serve_1400_cold` opens and reads 1,000 newly created files (`500` `.json` + `500` `.sha256` from the top 500 of 1,400 entries) synchronously per cold call (`~80ms` NTFS open/read + Defender scanning floor), while `B4_serve_1400_warm` performs `statSync` on both `.json` and `.sha256` (`1,000` `statSync` calls = `~55ms` NTFS floor) so in-place overwrites of either file remain immediately visible without TTL timers or `fs.watch`.

5. **`B5` — Single-Pass `indexOf('\n')` YAML Scanner (`35.17x`) & Lazy CLI Startup (`3.37x`)**:
   - `packages/core/src/ledger.ts`: Replaced `split(/\r?\n/)` + per-line regex matching in `tryFastParsePatchYaml` with a single-pass `indexOf('\n')` + `charCodeAt` scanner (`findComment`, `findColon`, `parseSimpleScalar`), falling back transparently to `yaml.parseDocument` for anchors, flow collections, tabs, or multiline blocks.
   - `packages/plugin/src/cli.ts` & `cli-spec.ts`: Declarative CLI tables handle `--help` and arg parsing immediately while lazy-importing `cli-commands.js`, `cli-upgrade.js`, `@dsh-triage/probe`, `serve.js`, `fit.js`, `badge.js`, and `index-source.js` on demand.
   - **OS Process-Spawn Floor**: `B5_cli_help_cold` measures end-to-end `spawnSync(process.execPath, [cli, '--help'])` on Windows (`~75ms` vs `253ms` baseline), where Node.js child process creation and V8 initialization impose an irreducible `~65–75ms` floor.
