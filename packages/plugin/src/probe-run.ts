/** Real Node deps for probe. */

import { existsSync, readFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  PROFILE_DECLARATION_FILES, applySandboxBuildPolicy, bootAndSampleHost, copyProfileDeclarations,
  danglingLocalDependencies, findBrowser, localDependencyTargets, probeHttp, readNodeLayout,
  readProfileManifest, readRuntimeVersion, removeSandbox, runInstall, runProfileInstall, scrubbedEnv,
  type ProbeExecDeps,
} from '@dsh-triage/probe'

const J = join
export const probeHookSource = (): S => J(dirname(fileURLToPath(import.meta.resolve('@dsh-triage/probe'))), '..', 'hooks', 'inventory-hook.mjs')
type S = string
export type RealProbeDepsOptions = Readonly<{
  scratchRoot?: S; hookSource?: S; baseEnv?: NodeJS.ProcessEnv; browser?: S | null
  renderTimeoutMs?: number; readinessTimeoutMs?: number; unsettledReadinessMs?: number; hookConfig?: Readonly<Record<S, unknown>>
}>

export function realProbeDeps(opts: RealProbeDepsOptions = {}): ProbeExecDeps {
  const hookSource = opts.hookSource ?? probeHookSource(), scratchRoot = opts.scratchRoot ?? probeScratchRoot(), baseEnv = opts.baseEnv ?? process.env
  const browser = opts.browser === undefined ? findBrowser({ env: baseEnv }) : opts.browser, envFor = (d?: S) => scrubbedEnv(baseEnv, d === undefined ? {} : { DSH_HOME: d })
  return {
    now: () => Date.now(),
    readRuntimeVersion: async ({ dshMain, timeoutMs }) => readRuntimeVersion({ dshMain, timeoutMs, env: envFor() }),
    install: async ({ dshMain, dshHome, profile, candidate, timeoutMs }) => runInstall({ dshMain, dshHome, profile, candidate, timeoutMs, env: envFor(dshHome) }),
    bootAndSample: async ({ plan, dshMain, timeoutMs }) => {
      const b = await bootAndSampleHost({
        dshMain, dshHome: plan.sandboxHome, profile: plan.profile, profileDir: plan.sandboxProfileDir, hookSource, scratchRoot, timeoutMs,
        env: envFor(plan.sandboxHome), config: opts.hookConfig, appArgs: ['--port', String(plan.port), '--no-open'], readinessPort: plan.port,
        readinessTimeoutMs: opts.readinessTimeoutMs, unsettledReadinessMs: opts.unsettledReadinessMs, render: { browser, timeoutMs: opts.renderTimeoutMs },
      })
      const h = b.host
      return {
        sample: b.payload, seconds: h.seconds, finalSeconds: b.finalSeconds,
        detail: b.error === null ? `sampled in ${h.seconds}s (${h.status})` : `${b.error} · url_printed=${String(h.url_printed)} · first line: ${h.first_line}`,
        http: b.http, readiness: b.readiness, render: b.render, renderSkipped: b.renderSkipped,
        urlPrinted: h.url_printed, firstLine: h.first_line, errorTail: h.error_tail,
        startupFailed: h.startup_failed, bindFailedPorts: h.bind_failed_ports, segments: b.segments,
        replacement: b.replacement, setupError: b.setupError ?? null, scratchCleanupError: b.scratchCleanupError ?? null,
      }
    },
    probeHttp: async ({ port, timeoutMs }) => probeHttp(port, timeoutMs),
    profileBundles: ({ profileDir }) => sandboxBundles(profileDir),
    readNodeLayout: ({ dir }) => readNodeLayout(dir),
    prepareProfile: async ({ plan, dshMain, timeoutMs }) => {
      const src = plan.profileSource
      if (src === null) throw new Error('prepareProfile called without a profile source')
      const cp = copyProfileDeclarations({ sourceDir: src.dir, targetDir: plan.sandboxProfileDir, files: PROFILE_DECLARATION_FILES })
      const pnpmPolicy = applySandboxBuildPolicy({ targetDir: plan.sandboxProfileDir, copiedFiles: cp.copied })
      const dang = danglingLocalDependencies(localDependencyTargets(readProfileManifest(plan.sandboxProfileDir), plan.sandboxProfileDir))
      const inst = runProfileInstall({ dshMain, dshHome: plan.sandboxHome, profile: plan.profile, timeoutMs, env: envFor(plan.sandboxHome) })
      return { copied: cp.copied, missing: cp.missing, install: { exitCode: inst.exitCode, detail: inst.detail, code: inst.diagnosis.code }, danglingLinks: dang.map(({ name, spec, target }) => ({ name, spec, target })), pnpmPolicy }
    },
    cleanup: async ({ dshHome, port, extraPorts, timeoutMs }) => {
      const rem = removeSandbox(dshHome), ports = [port, ...(extraPorts ?? [])]
      const rds = await Promise.all(ports.map((p) => probeHttp(p, Math.min(timeoutMs, 2000))))
      const open = rds.map((r, i) => ({ port: ports[i], status: r.status })).filter((e) => e.status !== null), closed = open.length === 0
      return { removed: rem.removed, portClosed: closed, detail: `${rem.removed ? 'sandbox removed' : 'sandbox kept'} · port ${closed ? 'closed' : `open ${open.map((e) => `${e.port}:${e.status}`).join(', ')}`}` }
    },
  }
}

const readJsonFile = (p: S): unknown => JSON.parse(readFileSync(p, 'utf8').replace(/^\uFEFF/, ''))

export function candidatePackageName(spec: S): S | null {
  const t = spec.trim()
  if (t === '') return null
  if (!looksLikePath(t)) return packageNameOfNpmSpec(t)
  const f = J(t.startsWith('file:') ? fileURLToPath(t) : resolve(t), 'package.json')
  if (!existsSync(f)) return null
  try {
    const m = readJsonFile(f) as Record<S, unknown> | null
    return typeof m?.['name'] === 'string' && m['name'] !== '' ? m['name'] : null
  } catch { return null }
}

export function packageNameOfNpmSpec(spec: S): S | null {
  const t = spec.trim(), at = t === '' ? -1 : t.indexOf('@', t.startsWith('@') ? 1 : 0)
  return t === '' ? null : (at === -1 ? t : t.slice(0, at)) || null
}

const looksLikePath = (s: S): boolean => /^(?:file:|\.|\/|\\|[A-Za-z]:[\\/])/.test(s) || /\.(?:tgz|tar\.gz)$/.test(s) || (s.includes('/') && !s.startsWith('@'))
export const probeScratchRoot = (): S => J(tmpdir(), 'dsh-triage-probe')
export const realDshHomeOf = (override: S | null): S => override !== null ? (isAbsolute(override) ? override : resolve(override)) : (process.env['DSH_HOME'] || J(homedir(), '.dsh'))
export function sandboxBundles(profileDir: S): readonly S[] {
  try {
    const b = (readJsonFile(J(profileDir, 'package.json')) as { dsh?: { profile?: { bundles?: unknown } } } | null)?.dsh?.profile?.bundles
    return Array.isArray(b) ? b.filter((i): i is S => typeof i === 'string') : []
  } catch { return [] }
}
export const sandboxProfileDir = (sandboxHome: S, profile: S): S => J(sandboxHome, 'profiles', profile)
export const normalizeCandidateSpec = (spec: S): S => {
  const t = spec.trim()
  return !looksLikePath(t) || t.startsWith('file:') || isAbsolute(t) ? t : resolve(t)
}
export const candidateSlug = (spec: S): S => basename(resolve(spec))
