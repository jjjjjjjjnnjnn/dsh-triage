/** Probe host I/O & sanitization. */

import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { isAbsolute, join } from 'node:path'
import { errMsg, isRecord } from '@dsh-triage/core'
import { delay, extractHostUrl, killBrowser, renderUrl, type HostUrl, type RenderCheck } from './render.js'

type S = string
export type ExtraPatchEntry = Readonly<{ id: S; name?: S; disabled?: boolean; config?: Readonly<Record<S, unknown>> }>
export type BootSampleOptions = Readonly<{
  dshMain: S; dshHome: S; profile: S; profileDir: S; hookSource: S; scratchRoot: S
  config?: Readonly<Record<S, unknown>>; extraPatch?: readonly ExtraPatchEntry[]; timeoutMs?: number; env?: NodeJS.ProcessEnv
  appArgs?: readonly S[]; readinessPort?: number; readinessTimeoutMs?: number; unsettledReadinessMs?: number
  sampleReplaceWindowMs?: number; sampleUpgradeWindowMs?: number; settleMs?: number
  render?: Readonly<{ browser: S | null; timeoutMs?: number }>
}>
export type HostReadiness = Readonly<{ source: 'host-url' | 'plan-port'; port: number; outcome: 'served' | 'timeout'; waited_ms: number; window_ms: number; url_seen: boolean }>
export type HostObservation = Readonly<{ status: 'sampled' | 'no-sample'; seconds: number; log_sha256: S; first_line: S; error_tail: S | null; url_printed: boolean; startup_failed: boolean; bind_failed_ports: readonly number[] }>
export type BootSampleResult = Readonly<{
  payload: unknown | null; host: HostObservation; error: S | null; seconds: number; finalSeconds: number
  http: Readonly<{ status: number | null; detail: S }> | null; readiness: HostReadiness | null
  render: RenderCheck | null; renderSkipped: S | null; segments: BootSegments; replacement: SampleReplacement
  setupError?: S | null; scratchCleanupError?: S | null
}>
export type NodeLayout = Readonly<{ linker: 'isolated' | 'hoisted' | 'absent'; declared: S | null; topLevel: number; topLevelSymlink: boolean | null; virtualStoreLinks: number; pnpmStore: boolean }>
export type SampleReplacement = Readonly<{
  policy: 'error-only'; waited: boolean; waitedMs: number; reason: 'unreadable' | 'upgrade' | null
  samples: number; stoppedBy: 'readable-sample' | 'upgrade-window' | 'unreadable-window' | 'timeout' | 'startup-failed'
  upgraded: boolean; upgradeWaitedMs: number
}>
export type BootSegments = Readonly<{
  spawnMs: number; sampleWaitMs: number; sampleMtimeMs: number | null; finalSampleMtimeMs: number | null
  settleMs: number; readinessMs: number; renderMs: number; killMs: number; postKillWaitMs: number; scratchCleanupMs: number; totalMs: number
}>
export type RuntimeReadResult = Readonly<{ version: S | null; detail: S }>
export type InstallDiagnosis = Readonly<{ code: S | null; key_line: S | null; source: 'launcher' | 'diagnostics-log' | 'none' }>
export type InstallResult = Readonly<{ exitCode: number | null; detail: S; endpoints?: readonly S[]; diagnosis: InstallDiagnosis; ignoredPackages: readonly S[]; authUsed: boolean }>
export type HttpProbeResult = Readonly<{ status: number | null; detail: S }>

export const killTree = (child: ChildProcess): void => killBrowser(child)
export const dshMainOf = (dir: S): S => (dir === '' ? '' : join(dir, 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js'))
export const sanitizeLogLine = (line: S): S => line.replace(/([?&]token=)[^\s"'&]+/gi, '$1<redacted>')
export const sha256Of = (text: S): S => createHash('sha256').update(String(text)).digest('hex')
const readText = (p: S): S | null => { try { return readFileSync(p, 'utf8').replace(/^\uFEFF/, '') } catch { return null } }
const mtimeOf = (p: S): number | null => { try { return statSync(p).mtimeMs } catch { return null } }
const parseSample = (t: S): unknown => { try { return JSON.parse(t) } catch { return { error: { code: 'unparseable', message: 'invalid JSON' } } } }
export const isUsableSample = (p: unknown): boolean => isRecord(p) && (p['error'] === undefined || p['error'] === null) && p['settled'] !== false
export const isReadableSample = (p: unknown): boolean => isRecord(p) && (p['error'] === undefined || p['error'] === null)
export const isProvisionalSample = (p: unknown): boolean => isRecord(p) && p['provisional'] === true
const settleTimeout = (p: unknown): number | null => (isRecord(p) && typeof p['settle_timeout_ms'] === 'number' && Number.isFinite(p['settle_timeout_ms']) && p['settle_timeout_ms'] > 0 ? p['settle_timeout_ms'] : null)

const splitLines = (t: S) => t.split(/\r?\n/), J = join, ex = existsSync
export function readNodeLayout(dir: S): NodeLayout | null {
  try {
    const nm = J(dir, 'node_modules')
    if (!ex(nm)) return { linker: 'absent', declared: null, topLevel: 0, topLevelSymlink: null, virtualStoreLinks: 0, pnpmStore: false }
    const yml = readText(J(nm, '.modules.yaml')), entries = readdirSync(nm).filter((e) => !e.startsWith('.')), store = J(nm, '.pnpm')
    const declared = yml === null ? null : (/["']?nodeLinker["']?\s*:\s*["']?([A-Za-z0-9_-]+)/.exec(yml)?.[1] ?? null)
    let sym: boolean | null = null, vs = 0
    for (const e of entries) {
      const full = J(nm, e)
      try {
        const lnk = lstatSync(full).isSymbolicLink()
        sym ??= lnk
        if (lnk) {
          const tgt = readlinkSync(full)
          if ((isAbsolute(tgt) ? tgt : J(nm, tgt)).startsWith(store)) vs++
        }
      } catch {}
    }
    return { linker: declared === 'isolated' || declared === 'hoisted' ? declared : entries.length === 0 ? 'absent' : vs > 0 ? 'isolated' : 'hoisted', declared, topLevel: entries.length, topLevelSymlink: sym, virtualStoreLinks: vs, pnpmStore: ex(store) }
  } catch { return null }
}

function writeOverlay(dir: S, samplePath: S, o: BootSampleOptions): S {
  const p = J(dir, 'overlay.patch.yml')
  copyFileSync(o.hookSource, J(dir, 'inventory-hook.mjs'))
  const cfg = { resolveFrom: o.profileDir.replaceAll('\\', '/'), profile: o.profile, ...(o.config ?? {}) }
  writeFileSync(p, [
    '- insert:', '    - id: triage-inventory-probe', "      name: './inventory-hook.mjs'", '      config:',
    ...Object.entries(cfg).filter(([k]) => k !== 'out').map(([k, v]) => `        ${k}: ${JSON.stringify(v)}`),
    `        out: '${samplePath.replaceAll('\\', '/')}'`,
    ...(o.extraPatch ?? []).flatMap((e) => [
      `- id: ${e.id}`, ...(e.name === undefined ? [] : [`  name: '${e.name}'`]), ...(e.disabled === undefined ? [] : [`  disabled: ${e.disabled}`]),
      ...(e.config === undefined ? [] : ['  config:', ...Object.entries(e.config).map(([k, v]) => `    ${k}: ${JSON.stringify(v)}`)]),
    ]), '',
  ].join('\n'), 'utf8')
  return p
}

export async function bootAndSampleHost(opts: BootSampleOptions): Promise<BootSampleResult> {
  const { dshMain, dshHome, profile, scratchRoot, timeoutMs = 180_000, env = process.env, appArgs = [], readinessPort, readinessTimeoutMs: rWin = 5_000, unsettledReadinessMs: uWin = 20_000, sampleReplaceWindowMs: srWin = uWin, sampleUpgradeWindowMs: suWin = 15_000, settleMs = 1_000 } = opts
  let dir: S
  try {
    mkdirSync(scratchRoot, { recursive: true })
    dir = mkdtempSync(J(scratchRoot, 'triage-live-'))
  } catch (e) { return unmeasuredBoot(`scratch-setup-failed: ${errMsg(e)}`) }
  const sp = J(dir, 'sample.json'), nowFn = Date.now
  let child: ChildProcess | null = null
  try {
    let pp: S
    try { pp = writeOverlay(dir, sp, opts) } catch (e) {
      rmScratch(dir)
      return unmeasuredBoot(`scratch-setup-failed: ${errMsg(e)}`)
    }
    const t0 = nowFn()
    child = spawn(process.execPath, [dshMain, '--profile', profile, '--patch', pp, ...appArgs], { env: { ...env, DSH_HOME: dshHome }, stdio: ['ignore', 'pipe', 'pipe'] })
    const spawnMs = nowFn() - t0
    let so = '', se = '', pl: unknown = null, tPrev: S | null = null, fAt: number | null = null, fMt: number | null = null, lMt: number | null = null, reads = 0, wRep = false, rAt: number | null = null, rMs = 0, uAt: number | null = null, upg = false, stopBy: SampleReplacement['stoppedBy'] = 'timeout'
    child.stdout?.on('data', (c) => { so += String(c) })
    child.stderr?.on('data', (c) => { se += String(c) })

    for (;;) {
      const txt = readText(sp)
      if (txt !== null && txt !== tPrev) {
        tPrev = txt
        reads++
        pl = parseSample(txt)
        const wt = mtimeOf(sp)
        fAt ??= nowFn()
        fMt ??= wt
        lMt = wt ?? lMt
        if (reads > 1 && isReadableSample(pl) && !isProvisionalSample(pl)) upg = true
      }
      const okR = isReadableSample(pl), prov = okR && isProvisionalSample(pl), now = nowFn()
      if (okR && rAt !== null && rMs === 0) rMs = now - rAt
      const stMs = prov ? settleTimeout(pl) : null, uw = stMs === null ? suWin : stMs + 1_000
      if (prov) uAt ??= now
      const why = okR && !prov ? 'readable-sample' : now - t0 >= timeoutMs ? 'timeout' : fAt !== null && !okR && now - fAt >= srWin ? 'unreadable-window' : prov && uAt !== null && now - uAt >= uw ? 'upgrade-window' : `${so}\n${se}`.includes('startup failed') ? 'startup-failed' : null
      if (why !== null) {
        stopBy = why
        break
      }
      if (fAt !== null && !okR) {
        rAt ??= now
        wRep = true
      }
      await delay(250)
    }

    const got = pl !== null, endT = nowFn(), sec = (mt: number | null) => Math.round(((mt ?? endT) - t0) / 100) / 10
    let setAt = endT, rdAt = endT, rnAt = endT, http: HttpProbeResult | null = null, readiness: HostReadiness | null = null, render: RenderCheck | null = null, renderSkipped: S | null = null, hUrl: HostUrl | null = null
    if (got) {
      await delay(settleMs)
      setAt = rdAt = rnAt = nowFn()
      const win = isUsableSample(pl) ? rWin : uWin
      if (readinessPort !== undefined || opts.render !== undefined) {
        const rs = nowFn()
        for (;;) {
          hUrl ??= extractHostUrl(so)
          const port = hUrl?.port ?? readinessPort
          if (port !== undefined && (http = await probeHttp(port, Math.min(2_000, win))).status !== null) break
          if (nowFn() - rs >= win) break
          await delay(250)
        }
        const port = hUrl?.port ?? readinessPort
        if (port !== undefined) readiness = { source: hUrl === null ? 'plan-port' : 'host-url', port, outcome: http?.status == null ? 'timeout' : 'served', waited_ms: nowFn() - rs, window_ms: win, url_seen: hUrl !== null }
        rdAt = rnAt = nowFn()
      }
      if (opts.render !== undefined) {
        if (opts.render.browser === null) renderSkipped = 'no Chromium-family browser found'
        else if (hUrl === null) renderSkipped = 'Host printed no http://127.0.0.1:<port>/?token=… line'
        else render = await renderUrl({ browser: opts.render.browser, url: hUrl.url, scratchRoot: dir, ...(opts.render.timeoutMs === undefined ? {} : { timeoutMs: opts.render.timeoutMs }) })
        rnAt = nowFn()
      }
    }

    const ks = nowFn()
    killTree(child)
    const killMs = nowFn() - ks, pks = nowFn()
    await delay(1200)
    const postKillWaitMs = nowFn() - pks, comb = `${so}\n${se}`, line0 = splitLines(se.trimEnd())[0] || splitLines(so.trimEnd())[0] || ''
    const ss = nowFn(), scratchCleanupError = rmScratch(dir), scratchCleanupMs = nowFn() - ss, doneT = nowFn(), firstSec = sec(fMt ?? lMt)
    child = null
    return {
      payload: got ? pl : null,
      host: { status: got ? 'sampled' : 'no-sample', seconds: firstSec, log_sha256: sha256Of(comb), first_line: slice240(sanitizeLogLine(line0)), error_tail: got ? null : sanitizeLogLine(comb.trimEnd()).slice(-1500), url_printed: extractHostUrl(so) !== null, startup_failed: comb.includes('startup failed'), bind_failed_ports: bindFailedPorts(comb) },
      error: got ? null : 'hook wrote nothing within timeout', seconds: firstSec, finalSeconds: sec(lMt), http, readiness, render, renderSkipped,
      segments: { spawnMs, sampleWaitMs: endT - t0, sampleMtimeMs: fMt === null ? null : Math.round(fMt - t0), finalSampleMtimeMs: lMt === null ? null : Math.round(lMt - t0), settleMs: got ? setAt - endT : 0, readinessMs: rdAt - setAt, renderMs: rnAt - rdAt, killMs, postKillWaitMs, scratchCleanupMs, totalMs: doneT - t0 },
      replacement: { policy: 'error-only', waited: wRep, waitedMs: rAt === null ? 0 : rMs > 0 ? rMs : endT - rAt, reason: wRep ? 'unreadable' : uAt === null ? null : 'upgrade', samples: reads, stoppedBy: stopBy, upgraded: upg, upgradeWaitedMs: uAt === null ? 0 : endT - uAt },
      setupError: null, scratchCleanupError,
    }
  } finally {
    if (child !== null) killTree(child)
    rmScratch(dir)
  }
}

function rmScratch(dir: S): S | null {
  try {
    rmSync(dir, { recursive: true, force: true })
    return ex(dir) ? `scratch still exists: ${dir}` : null
  } catch (e) { return errMsg(e) }
}

const ZERO_HOST: HostObservation = { status: 'no-sample', seconds: 0, log_sha256: sha256Of(''), first_line: '', error_tail: null, url_printed: false, startup_failed: false, bind_failed_ports: [] }
const ZERO_SEG: BootSegments = { spawnMs: 0, sampleWaitMs: 0, sampleMtimeMs: null, finalSampleMtimeMs: null, settleMs: 0, readinessMs: 0, renderMs: 0, killMs: 0, postKillWaitMs: 0, scratchCleanupMs: 0, totalMs: 0 }
const ZERO_REP: SampleReplacement = { policy: 'error-only', waited: false, waitedMs: 0, reason: null, samples: 0, stoppedBy: 'timeout', upgraded: false, upgradeWaitedMs: 0 }
const unmeasuredBoot = (msg: S): BootSampleResult => ({ payload: null, host: ZERO_HOST, error: msg, seconds: 0, finalSeconds: 0, http: null, readiness: null, render: null, renderSkipped: null, segments: ZERO_SEG, replacement: ZERO_REP, setupError: msg, scratchCleanupError: null })
const runNode = (argv: readonly S[], env: NodeJS.ProcessEnv, timeout: number) =>
  spawnSync(process.execPath, [...argv], { env, encoding: 'utf8', timeout, killSignal: 'SIGKILL' })

export function readRuntimeVersion(i: { dshMain: S; timeoutMs: number; env: NodeJS.ProcessEnv }): RuntimeReadResult {
  const r = runNode([i.dshMain, '--version'], i.env, i.timeoutMs), txt = `${r.stdout ?? ''}${r.stderr ?? ''}`.trim(), m = /\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?/.exec(txt)
  return r.status !== 0 || m === null ? { version: null, detail: txt === '' ? `dsh --version exited ${r.status ?? 'null'}` : slice240(txt) } : { version: m[0], detail: m[0] }
}

export function sandboxNpmEnv(env: NodeJS.ProcessEnv, dshHome: S): NodeJS.ProcessEnv {
  const uc = J(dshHome, 'probe-user-npmrc')
  try { if (!ex(uc)) writeFileSync(uc, '', 'utf8') } catch {}
  return { ...env, npm_config_userconfig: uc, NPM_CONFIG_USERCONFIG: uc }
}

const ERR_CODE = /\bERR_[A-Z0-9_]{2,}\b/, slice240 = (s: S) => s.slice(0, 240)
export const sanitizeDiagnosisLine = (line: S): S =>
  slice240(sanitizeLogLine(line.replace(/\u001b\[[0-9;]*m/g, '').replace(/^[\s>×✖✗╰├│└─▶›—·•]+/u, '').replace(/\s+/g, ' ').trim().replace(/\b([a-z][a-z0-9+.-]*:\/\/)[^\s/@]+@/gi, '$1').replace(/(\b[a-z][a-z0-9+.-]*:\/\/[^\s?#]+)[?#][^\s]*/gi, '$1')))

export function ignoredBuildPackages(text: S): readonly S[] {
  const mk = text.indexOf('Ignored build scripts')
  if (mk === -1) return []
  const tail = text.slice(mk, mk + 800), stop = tail.search(/\r?\n\s*\r?\n/), block = stop === -1 ? tail : tail.slice(0, stop)
  return [...new Set([...block.matchAll(/(@?[a-zA-Z0-9][a-zA-Z0-9._/-]*)@\d+\.\d+\.\d+/g)].map((m) => m[1]).filter((x): x is S => x !== undefined))]
}

function explanationFor(text: S, code: S): S | null {
  const ls = splitLines(text), i = ls.findIndex((l) => l.includes(code))
  if (i === -1 || ls[i] === undefined) return null
  const cl = sanitizeDiagnosisLine(ls[i]!)
  if (cl.replace(code, '').replace(/[^A-Za-z0-9]/g, '').length >= 8) return cl
  for (const l of ls.slice(i + 1, i + 9)) {
    const c = sanitizeDiagnosisLine(l)
    if (c && !/^(dsh|help|hint|note|usage)\s*:/i.test(c) && (/^[a-z][a-z ]{0,24}:\s*\S/i.test(c) || c.replace(/[^A-Za-z0-9]/g, '').length >= 20)) return c
  }
  return cl || null
}

function firstErrorLine(text: S): S | null {
  const ls = splitLines(text).map(sanitizeDiagnosisLine).filter(Boolean)
  return ls.find((l) => /\b(error|failed|cannot|unable|refused|denied|ignored)\b/i.test(l)) ?? ls[0] ?? null
}

export function diagnosisFromText(i: { launcher: S; log?: S | null }): InstallDiagnosis {
  const { launcher, log = null } = i, lc = ERR_CODE.exec(launcher)?.[0] ?? null, code = lc ?? (log === null ? null : ERR_CODE.exec(log)?.[0] ?? null)
  if (code !== null) {
    const t = lc !== null ? launcher : (log ?? '')
    return { code, key_line: explanationFor(t, code) ?? firstErrorLine(t), source: lc !== null ? 'launcher' : 'diagnostics-log' }
  }
  const lf = firstErrorLine(launcher), key_line = lf ?? (log === null ? null : firstErrorLine(log))
  return { code: null, key_line, source: key_line === null ? 'none' : log !== null && lf === null ? 'diagnostics-log' : 'launcher' }
}

const readDiagLog = (out: S): S | null => {
  const m = /diagnostics:\s*(.+?\.log)/.exec(out)?.[1]
  return m === undefined ? null : (readText(m.trim())?.slice(0, 65_536) ?? null)
}

export const installDiagnosis = (out: S): InstallDiagnosis => diagnosisFromText({ launcher: out, log: readDiagLog(out) })
export const pluginArgv = (i: { readonly dshMain: S; readonly profile: S; readonly verb: 'add' | 'install'; readonly spec?: S }): readonly S[] =>
  [i.dshMain, 'plugin', '--profile', i.profile, i.verb, ...(i.spec === undefined ? [] : [i.spec])]

type RunIn = { dshMain: S; dshHome: S; profile: S; timeoutMs: number; env: NodeJS.ProcessEnv }
export const runInstall = (i: RunIn & { candidate: S }): InstallResult => runPlugin(pluginArgv({ ...i, verb: 'add', spec: i.candidate }), i)
export const runProfileInstall = (i: RunIn): InstallResult => runPlugin(pluginArgv({ ...i, verb: 'install' }), i)

function runPlugin(argv: readonly S[], i: { readonly dshHome: S; readonly timeoutMs: number; readonly env: NodeJS.ProcessEnv }): InstallResult {
  const r = runNode(argv, sandboxNpmEnv(i.env, i.dshHome), i.timeoutMs), t = `${r.stdout ?? ''}${r.stderr ?? ''}`.trim()
  return {
    exitCode: r.status, detail: slice240(splitLines(t).filter((l) => l.trim() !== '').slice(-1)[0] ?? ''),
    endpoints: failureEndpoints(t), diagnosis: r.status === 0 ? { code: null, key_line: null, source: 'none' } : installDiagnosis(t),
    authUsed: /authorization header was used/i.test(t), ignoredPackages: ignoredBuildPackages(t),
  }
}

export function failureEndpoints(out: S): readonly S[] {
  const extra = readDiagLog(out), txt = extra === null ? out : `${out}\n${extra}`, found = new Set<S>()
  for (const m of txt.matchAll(/https?:\/\/[^\s'"<>)\]]+/g)) {
    try {
      const u = new URL(m[0].replace(/[.,;:]+$/, ''))
      u.username = u.password = u.search = u.hash = ''
      found.add(u.toString())
    } catch {}
    if (found.size >= 5) break
  }
  return [...found]
}

export async function probeHttp(port: number, timeoutMs: number): Promise<HttpProbeResult> {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/`, { redirect: 'manual', signal: AbortSignal.timeout(timeoutMs) })
    return { status: res.status, detail: `HTTP ${res.status}` }
  } catch (e) { return { status: null, detail: slice240(e instanceof Error ? `${e.name}: ${e.message}` : errMsg(e)) } }
}

export function bindFailedPorts(log: S): readonly number[] {
  const found = new Set<number>()
  for (const m of log.matchAll(/listen (?:EACCES|EADDRINUSE|EADDRNOTAVAIL|EAFNOSUPPORT)[^\n]*?:(\d{2,5})\b/g)) {
    const p = Number(m[1])
    if (Number.isInteger(p) && p > 0 && p <= 65_535) found.add(p)
  }
  return [...found].sort((a, b) => a - b)
}

export const findFreePort = (): Promise<number | null> => new Promise((res) => {
  const srv = createServer()
  let done = false
  const end = (port: number | null) => {
    if (done) return
    done = true
    try { srv.close() } catch {}
    res(port)
  }
  srv.once('error', () => end(null))
  srv.listen(0, '127.0.0.1', () => {
    const a = srv.address()
    end(a !== null && typeof a === 'object' ? a.port : null)
  })
})

export function removeSandbox(dir: S): { removed: boolean; detail: S } {
  try { rmSync(dir, { recursive: true, force: true }) } catch (e) { return { removed: false, detail: errMsg(e) } }
  return { removed: !ex(dir), detail: dir }
}

export function scrubbedEnv(base: NodeJS.ProcessEnv, overrides: Readonly<Record<S, S>>): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = {}
  for (const [k, v] of Object.entries(base)) if (v !== undefined && !/(API_?KEY|TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIAL|_AUTH)/i.test(k)) out[k] = v
  return { ...out, ...overrides }
}
