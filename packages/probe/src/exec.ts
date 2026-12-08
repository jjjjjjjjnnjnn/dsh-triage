/** Probe executor & judge. */

import { compareAscii, errMsg, isRecord, parseInventorySnapshot, type Conclusion, type Confidence, type EnvFingerprint, type Evidence, type Reason, type Remediation, type Verdict } from '@dsh-triage/core'
import type { BootSegments, HostReadiness, HttpProbeResult, InstallDiagnosis, NodeLayout, SampleReplacement } from './host.js'
import type { ProbePlan } from './plan.js'
import type { RenderCheck } from './render.js'

const readNum = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

type S = string
export type ProbeStepId = 'runtime' | 'profile' | 'install' | 'boot' | 'http' | 'render' | 'inventory' | 'cleanup'
export type ProbeStepStatus = 'passed' | 'failed' | 'skipped'
export type ProbeAssertionStatus = 'passed' | 'failed' | 'unmeasured'
export type MeasurementState = 'valid' | 'unsettled' | 'unreadable'
export type ProbeStepRun = Readonly<{ id: ProbeStepId; status: ProbeStepStatus; ms: number; detail: S | null; exitCode: number | null }>
export type ProbeCandidateRow = Readonly<{ entryId: S; moduleName: S; phase: S | null }>
export type ProbeCleanupResult = Readonly<{ removed: boolean; portClosed: boolean; detail: S }>
export type ProbeDanglingLink = Readonly<{ name: S; spec: S; target: S }>
export type ProbeTimeouts = Readonly<{ installMs: number; bootMs: number; httpMs: number; cleanupMs: number }>
export type RuntimeReadInput = Readonly<{ dshMain: S; timeoutMs: number }>
export type InstallInput = Readonly<{ dshMain: S; dshHome: S; profile: S; candidate: S; timeoutMs: number }>
export type BootInput = Readonly<{ plan: ProbePlan; dshMain: S; timeoutMs: number }>
export type ProfilePrepareInput = BootInput
export type HttpInput = Readonly<{ port: number; timeoutMs: number }>
export type CleanupInput = Readonly<{ dshHome: S; port: number; extraPorts?: readonly number[]; timeoutMs: number }>
export type ExecuteProbeInput = Readonly<{ plan: ProbePlan; dshMain: S; candidatePackage: S; timeouts?: Partial<ProbeTimeouts>; skipInstall?: boolean; skipHttp?: boolean }>
export type ProbeAssertionResult = Readonly<{ id: S; status: ProbeAssertionStatus; detail: S | null }>
export type JudgeProbeInput = Readonly<{ run: ProbeRun; at: S; declaredRange?: S | null }>
export type ProbeSampleView = Readonly<{ transport: S | null; entries: number; waitMs: number | null; error: S | null; errorCode: S | null; settled: boolean | null; attempts: number | null; applies: number | null; candidateRows: readonly ProbeCandidateRow[]; excluded: readonly S[]; provisional: boolean | null }>
export type ProbeTimings = Readonly<{ installMs: number | null; bootToSampleMs: number | null; bootToFinalSampleMs: number | null; httpMs: number | null; renderMs: number | null; cleanupMs: number | null; bootSegments: BootSegments | null }>
export type ProfilePrepareOutcome = Readonly<{ copied: readonly S[]; missing: readonly S[]; install: Readonly<{ exitCode: number | null; detail: S; code?: S | null }> | null; danglingLinks: readonly ProbeDanglingLink[]; pnpmPolicy?: 'source' | 'sandbox' }>
export type ProbeProfileCopy = ProfilePrepareOutcome & Readonly<{ origin: S; buildRefused?: boolean }>
export type ProbeReadiness = HostReadiness
export type ProbeRun = Readonly<{
  candidate: Readonly<{ spec: S; package: S }>; dshMain: S; sandboxHome: S; profileOrigin: S; profileSourceDir: S | null
  port: number; runtimeVersion: S | null; steps: readonly ProbeStepRun[]; timings: ProbeTimings
  sample: ProbeSampleView | null; sampleReplacement: SampleReplacement | null; http: HttpProbeResult | null
  readiness: ProbeReadiness | null; render: RenderCheck | null; renderSkipped: S | null; urlPrinted: boolean
  firstLine: S | null; errorTail: S | null; startupFailed: boolean; bindFailedPorts: readonly number[]
  bootSetupError: S | null; bootScratchCleanupError: S | null; installDiagnosis: InstallDiagnosis | null
  installAuthUsed: boolean | null; installIgnoredPackages: readonly S[]; installBuildRefusedProfileOnly: boolean
  nodeLayout: NodeLayout | null; candidateRegistered: boolean | null; profileCopy: ProbeProfileCopy | null
  cleanup: ProbeCleanupResult; abortedAt: ProbeStepId | null
}>
export type ProbeExecDeps = {
  now(): number
  readRuntimeVersion(i: RuntimeReadInput): Promise<{ version: S | null; detail: S }>
  install(i: InstallInput): Promise<{ exitCode: number | null; detail: S; endpoints?: readonly S[]; diagnosis?: InstallDiagnosis; authUsed?: boolean; ignoredPackages?: readonly S[] }>
  bootAndSample(i: BootInput): Promise<{ sample: unknown | null; seconds: number; finalSeconds?: number; detail: S; http?: HttpProbeResult | null; readiness?: ProbeReadiness | null; render?: RenderCheck | null; renderSkipped?: S | null; urlPrinted?: boolean; firstLine?: S | null; errorTail?: S | null; startupFailed?: boolean; bindFailedPorts?: readonly number[]; segments?: BootSegments; replacement?: SampleReplacement; setupError?: S | null; scratchCleanupError?: S | null }>
  probeHttp(i: HttpInput): Promise<HttpProbeResult>
  profileBundles?(i: { readonly profileDir: S }): readonly S[] | null
  readNodeLayout?(i: { readonly dir: S }): NodeLayout | null
  prepareProfile?(i: ProfilePrepareInput): Promise<ProfilePrepareOutcome>
  cleanup(i: CleanupInput): Promise<ProbeCleanupResult>
}
export type ProbeJudgement = Readonly<{ conclusion: Conclusion; confidence: Confidence; reasons: readonly Reason[]; evidence: readonly Evidence[]; remediation: readonly Remediation[]; missingEvidence: readonly S[]; assertions: readonly ProbeAssertionResult[] }>

export const DEFAULT_PROBE_TIMEOUTS: ProbeTimeouts = { installMs: 180_000, bootMs: 120_000, httpMs: 5_000, cleanupMs: 10_000 }
const TRANSIENT = new Set(['pending', 'loading', 'unloading'])
const NON_ABORT = new Set<ProbeStepId>(['http', 'inventory', 'cleanup', 'render'])
type MRun = { -readonly [K in keyof Omit<ProbeRun, 'steps' | 'timings'>]: ProbeRun[K] } & { steps: ProbeStepRun[]; timings: { -readonly [K in keyof ProbeTimings]: ProbeTimings[K] } }
const out = (status: ProbeStepStatus, detail: string, exitCode: number | null = null) => ({ status, detail, exitCode })
const stepOf = (r: ProbeRun, id: ProbeStepId) => r.steps.find((s) => s.id === id)

export async function executeProbe(input: ExecuteProbeInput, deps: ProbeExecDeps): Promise<ProbeRun> {
  const to: ProbeTimeouts = { ...DEFAULT_PROBE_TIMEOUTS, ...(input.timeouts ?? {}) }, { plan, dshMain, candidatePackage: pkg } = input
  const run = {
    candidate: { spec: plan.candidate, package: pkg }, dshMain, sandboxHome: plan.sandboxHome, profileOrigin: plan.profileOrigin,
    profileSourceDir: plan.profileSource?.dir ?? null, port: plan.port, runtimeVersion: null, steps: [] as ProbeStepRun[],
    timings: { installMs: null, bootToSampleMs: null, bootToFinalSampleMs: null, httpMs: null, renderMs: null, cleanupMs: null, bootSegments: null },
    sample: null, sampleReplacement: null, http: null, readiness: null, render: null, renderSkipped: null, urlPrinted: false, firstLine: null,
    errorTail: null, startupFailed: false, bindFailedPorts: [] as readonly number[], bootSetupError: null, bootScratchCleanupError: null,
    installDiagnosis: null, installAuthUsed: null, installIgnoredPackages: [] as readonly S[], installBuildRefusedProfileOnly: false,
    nodeLayout: null, candidateRegistered: null, profileCopy: null, cleanup: { removed: false, portClosed: false, detail: 'cleanup did not run' }, abortedAt: null,
  } as MRun
  try { await runSeq(run, deps, input, to) } finally {
    const t0 = deps.now(), rp = run.readiness?.port
    try { run.cleanup = await deps.cleanup({ dshHome: plan.sandboxHome, port: plan.port, ...(rp !== undefined && rp !== plan.port ? { extraPorts: [rp] } : {}), timeoutMs: to.cleanupMs }) } catch (e) { run.cleanup = { removed: false, portClosed: false, detail: errMsg(e) } }
    const ms = deps.now() - t0
    run.timings.cleanupMs = ms
    run.steps.push({ id: 'cleanup', status: run.cleanup.removed && run.cleanup.portClosed ? 'passed' : 'failed', ms, detail: run.cleanup.detail, exitCode: null })
  }
  return { ...run, steps: [...run.steps], timings: { ...run.timings } }
}

async function runSeq(run: MRun, deps: ProbeExecDeps, input: ExecuteProbeInput, to: ProbeTimeouts): Promise<void> {
  const { plan, dshMain, candidatePackage: pkg } = input
  if (await step(run, deps, 'runtime', async () => {
    const r = await deps.readRuntimeVersion({ dshMain, timeoutMs: to.httpMs })
    run.runtimeVersion = r.version
    return out(r.version === null ? 'failed' : 'passed', r.version === null ? r.detail : `runtime ${r.version}`)
  })) return

  if (plan.profileSource !== null && await step(run, deps, 'profile', async () => {
    if (deps.prepareProfile === undefined) return out('failed', 'no profile copier')
    const o = await deps.prepareProfile({ plan, dshMain, timeoutMs: to.installMs }), ref = o.install?.code === 'ERR_PNPM_IGNORED_BUILDS', ec = o.install?.exitCode ?? null
    run.profileCopy = { origin: plan.profileOrigin, ...o, buildRefused: ref }
    if (o.danglingLinks.length > 0) return out('failed', `dangling local deps: ${o.danglingLinks.map((l) => `${l.name} (${l.spec})`).join(', ')}`, ec)
    if (o.install !== null && o.install.exitCode !== 0 && !ref) return out('failed', `profile install failed: ${o.install.detail}`, ec)
    return out('passed', `copied ${o.copied.join(', ') || 'none'}${o.missing.length ? ` (absent: ${o.missing.join(', ')})` : ''}${ref ? ' · builds refused' : ''}`, ec)
  })) return

  if (input.skipInstall !== true) {
    if (await step(run, deps, 'install', async () => {
      const r = await deps.install({ dshMain, dshHome: plan.sandboxHome, profile: plan.profile, candidate: plan.candidate, timeoutMs: to.installMs }), ign = [...(r.ignoredPackages ?? [])]
      run.installDiagnosis = r.diagnosis ?? null
      run.installAuthUsed = r.authUsed ?? null
      run.installIgnoredPackages = ign
      const pOnly = plan.profileSource !== null && ign.length > 0 && !ign.includes(pkg) && (r.diagnosis?.code === 'ERR_PNPM_IGNORED_BUILDS' || r.exitCode === 0)
      run.installBuildRefusedProfileOnly = pOnly
      if (pOnly) {
        const reg = (deps.profileBundles?.({ profileDir: plan.sandboxProfileDir }) ?? null)?.includes(pkg) ?? null, why = `${r.detail} · profile deps (${ign.join(', ')})`
        run.candidateRegistered = reg
        return r.exitCode === 0 ? out('passed', `${why} · ok`, 0) : out(reg === true ? 'passed' : 'failed', `${why} · ${reg === true ? 'registered' : `unregistered (${reg === null ? 'unreadable' : 'bundles'})`}`, r.exitCode)
      }
      return out(r.exitCode === 0 ? 'passed' : 'failed', r.exitCode !== 0 && r.endpoints?.length ? `${r.detail} · tried ${r.endpoints.join(', ')}` : r.detail, r.exitCode)
    })) return
  } else run.steps.push({ id: 'install', status: 'skipped', ms: 0, detail: 'skipInstall', exitCode: null })

  if (deps.readNodeLayout !== undefined) try { run.nodeLayout = deps.readNodeLayout({ dir: plan.sandboxProfileDir }) ?? null } catch { run.nodeLayout = null }

  if (await step(run, deps, 'boot', async () => {
    const b = await deps.bootAndSample({ plan, dshMain, timeoutMs: to.bootMs })
    Object.assign(run, {
      http: b.http ?? run.http, readiness: b.readiness ?? run.readiness, render: b.render ?? run.render,
      renderSkipped: b.renderSkipped ?? run.renderSkipped, urlPrinted: b.urlPrinted ?? run.urlPrinted,
      firstLine: b.firstLine ?? run.firstLine, errorTail: b.errorTail ?? run.errorTail,
      startupFailed: b.startupFailed ?? run.startupFailed, sampleReplacement: b.replacement ?? run.sampleReplacement,
      ...(b.bindFailedPorts === undefined ? {} : { bindFailedPorts: [...b.bindFailedPorts] }),
      ...(b.setupError === undefined ? {} : { bootSetupError: b.setupError ?? null }),
      ...(b.scratchCleanupError === undefined ? {} : { bootScratchCleanupError: b.scratchCleanupError ?? null }),
    })
    run.timings.bootSegments = b.segments ?? run.timings.bootSegments
    if (b.sample === null) return out('failed', b.detail)
    run.sample = readSample(b.sample, pkg, plan.sandboxHome)
    run.timings.bootToSampleMs = Math.round(b.seconds * 1000)
    run.timings.bootToFinalSampleMs = Math.round((b.finalSeconds ?? b.seconds) * 1000)
    return out('passed', `${b.seconds}s`)
  })) return

  await step(run, deps, 'http', async () => {
    if (input.skipHttp === true) return out('skipped', 'no web surface (--no-http)')
    const http = (run.http ??= await deps.probeHttp({ port: plan.port, timeoutMs: to.httpMs }))
    return out(http.status === null ? 'failed' : 'passed', http.status === null ? http.detail : `HTTP ${http.status}`)
  })
  await step(run, deps, 'render', async () => {
    const rn = run.render
    if (rn === null) return out('skipped', run.renderSkipped ?? 'render skipped')
    const st = rn.state
    return out(st === 'blank' ? 'failed' : st === 'rendered' ? 'passed' : 'skipped', `${st}: ${rn.detail} (${rn.ms}ms)`)
  })
  await step(run, deps, 'inventory', async () => {
    if (run.sample === null) return out('failed', 'no sample')
    if (run.sample.error !== null) return out('failed', run.sample.error)
    const rows = run.sample.candidateRows
    return out(rows.length === 1 ? 'passed' : 'failed', rows.length === 1 ? `${rows[0]?.entryId} ${rows[0]?.phase ?? 'none'}` : `${rows.length} row(s)`)
  })
}

async function step(run: MRun, deps: ProbeExecDeps, id: ProbeStepId, body: () => Promise<ReturnType<typeof out>>): Promise<boolean> {
  const t0 = deps.now()
  let res: ReturnType<typeof out>
  try { res = await body() } catch (e) {
    const d = errMsg(e)
    if (id === 'boot') run.bootSetupError = `boot-step-threw: ${d}`
    res = out('failed', d)
  }
  const s = { id, ...res, ms: deps.now() - t0 }
  run.steps.push(s)
  if (id === 'install') run.timings.installMs = s.ms
  if (id === 'http') run.timings.httpMs = s.ms
  if (id === 'render') run.timings.renderMs = run.render?.ms ?? s.ms
  if (res.status === 'failed' && !NON_ABORT.has(id)) {
    run.abortedAt = id
    return true
  }
  return false
}

export function readSample(payload: unknown, pkg: S, sandboxHome: S): ProbeSampleView {
  const rec = isRecord(payload) ? payload : null
  const excluded = Array.isArray(rec?.['excluded']) ? rec['excluded'].map((i) => (isRecord(i) && typeof i['entryId'] === 'string' ? i['entryId'] : null)).filter((i): i is S => i !== null) : []
  const meta = { waitMs: readNum(rec?.['wait_ms'] ?? null), settled: typeof rec?.['settled'] === 'boolean' ? rec['settled'] : null, attempts: attemptsOf(rec), applies: readNum(rec?.['applies']), provisional: typeof rec?.['provisional'] === 'boolean' ? rec['provisional'] : null }
  const err = rec?.['error']
  if (err != null) return { transport: null, entries: 0, ...meta, candidateRows: [], excluded, error: isRecord(err) ? String(err['message'] ?? 'hook error') : String(err), errorCode: isRecord(err) && typeof err['code'] === 'string' ? err['code'] : 'other' }
  const p = parseInventorySnapshot(payload, { source: sandboxHome, sampledAt: '' })
  if (!p.ok) return { transport: null, entries: 0, ...meta, error: p.error.detail, errorCode: 'unreadable', candidateRows: [], excluded }
  const candidateRows = p.value.entries.filter((e) => isCandidateModule(e.moduleName, pkg)).map((e) => ({ entryId: e.entryId, moduleName: e.moduleName, phase: e.fiberPhase })).sort((a, b) => compareAscii(a.entryId, b.entryId))
  return { transport: p.value.transport, entries: p.value.entries.length, ...meta, error: null, errorCode: null, candidateRows, excluded }
}

const decodeFile = (s: string): string => {
  if (!s.startsWith('file://')) return s
  try { return decodeURIComponent(s) } catch { return s }
}
export function modulePackageName(moduleName: string): string {
  let t = decodeFile(moduleName)
  if (moduleName.startsWith('file://')) {
    const m = t.lastIndexOf('node_modules/')
    if (m === -1) return ''
    t = t.slice(m + 13)
  }
  const ps = t.split('/').filter(Boolean)
  if (ps.length === 0) return t
  return ps[0]?.startsWith('@') === true && ps.length >= 2 ? `${ps[0]}/${ps[1]}` : String(ps[0])
}
export function isCandidateModule(moduleName: string, pkg: string): boolean {
  if (pkg === '') return false
  if (moduleName === pkg || modulePackageName(moduleName) === pkg) return true
  const norm = decodeFile(moduleName).replaceAll('\\', '/')
  return norm.includes(`/node_modules/${pkg}/`) || (moduleName.startsWith('file://') && norm.includes(`/${pkg}/`)) || norm.endsWith(`/${pkg}`)
}
export const measurementState = (s: ProbeSampleView | null): MeasurementState => (s === null || s.error !== null ? 'unreadable' : s.settled === false ? 'unsettled' : 'valid')

function measDetail(run: ProbeRun): S {
  const pts: S[] = [], s = run.sample, r = run.sampleReplacement, rd = run.readiness
  if (s !== null) {
    pts.push(`settled=${String(s.settled)}`, `attempts=${s.attempts ?? 'unknown'}`)
    if (s.errorCode !== null) pts.push(`code=${s.errorCode}`)
    if (s.error !== null) pts.push(s.error.slice(0, 120))
    if (s.candidateRows.length > 0) pts.push(`rows=${s.candidateRows.map((x) => `${x.entryId}:${x.phase ?? 'none'}`).join(',')}`)
    if (s.provisional !== null) pts.push(`provisional=${String(s.provisional)}`)
  }
  if (r !== null) pts.push(r.waited ? `replacement=waited(${r.waitedMs}ms, samples=${r.samples})` : `replacement=not-waited(ADR-0008 E)${r.upgraded || r.reason === 'upgrade' ? ` · upgrade=waited(${r.upgradeWaitedMs}ms)` : ''}`)
  if (rd !== null) pts.push(`readiness=${rd.outcome}(${rd.waited_ms}ms/${rd.window_ms}ms)`)
  return pts.join(' · ')
}

export function judgeProbe(input: JudgeProbeInput): ProbeJudgement {
  const { run, at } = input, reasons: Reason[] = [], evidence: Evidence[] = [], remediation: Remediation[] = [], missing: S[] = []
  const st = { c: 'go' as Conclusion, l: 'high' as Confidence['level'] }, { profileCopy: pc, sample: rs, readiness: rd, render: rn, cleanup: cl, timings: tm } = run
  const MP = 'missing.probe', MI = 'missing.inventory', RM = 'remove-plugin', RP = 'report', RMI = `remediation.${RP}` as const, H = 'http://127.0.0.1:', U = 'unknown', BR = 'profile-build-refused', spc = run.candidate.spec
  const ev = (id: S, source: S, method: S, detail?: S) => evidence.push({ id: `probe-${id}`, tier: 'measured-local', source, method, at, ...(detail === undefined ? {} : { detail }) })
  const addR = (id: S, severity: Reason['severity'], params?: Record<S, S | number>, code = `probe-${id}`) => reasons.push({ code, severity, messageId: `probe.${id}`, ...(params === undefined ? {} : { params }) })
  const rep = (note: S, messageId: Remediation['messageId'] = RMI, kind: Remediation['kind'] = RP): Remediation => ({ kind, messageId, note })
  const block = (id: S, p?: Record<S, S | number>, r?: Remediation, code?: S) => {
    st.c = 'blocked'
    addR(id, 'block', p, code)
    if (r !== undefined) remediation.push(r)
  }
  const setUnk = () => {
    st.c = U
    st.l = 'medium'
  }
  const unk = (miss: S, id: S, p: Record<S, S | number>, code?: S) => {
    setUnk()
    missing.push(miss)
    addR(id, 'warn', p, code)
  }
  const done = (): ProbeJudgement => ({ conclusion: st.c, confidence: { level: st.l, basis: 'measured-local' }, reasons, evidence, remediation, missingEvidence: st.c === U ? (missing.length === 0 ? [MP] : missing) : [], assertions: probeAssertions(run) })
  const sec = (ms: number | null | undefined) => Math.round((ms ?? 0) / 1000), sOf = (id: ProbeStepId) => stepOf(run, id), cut = (s: S | null | undefined, fb: S, n = 200) => (s ?? fb).slice(0, n), fail = (s: ProbeStepRun | undefined) => s?.status === 'failed'

  ev('runtime', run.dshMain, 'dsh --version (sandbox)', run.runtimeVersion ?? undefined)
  const rtS = sOf('runtime')
  if (rtS?.status !== 'passed') {
    block('runtime-unavailable', { detail: rtS?.detail ?? 'runtime not read' }, rep('verify --dsh-main points to a runnable DSH runtime', 'remediation.probe-runtime'))
    return done()
  }

  const pS = sOf('profile')
  if (pS !== undefined && pc !== null) ev('profile-copy', run.profileSourceDir ?? `copy:${pc.origin}`, 'profile copy + install (sandbox)', `origin=${pc.origin} copied=${pc.copied.join(',') || 'none'} missing=${pc.missing.join(',') || 'none'} install_exit=${pc.install?.exitCode ?? 'none'}`)
  if (fail(pS)) {
    const d = pc?.danglingLinks ?? []
    unk(MP, d.length > 0 ? 'profile-link-dangling' : 'profile-copy-unusable', d.length > 0 ? { links: d.map((l) => `${l.name} → ${l.spec}`).join(', '), count: d.length } : { profile: pc?.origin ?? run.profileOrigin, detail: cut(pS!.detail, 'copied profile unusable', 240) })
    return done()
  }
  if (pS?.status === 'passed' && pc?.buildRefused === true) addR(BR, 'warn', { detail: cut(pc.install?.detail, 'build refused') })

  const iS = sOf('install'), ign = run.installIgnoredPackages, pRef = run.installBuildRefusedProfileOnly, profBuild = pc?.buildRefused === true || pRef
  if (fail(iS)) {
    if (pRef) {
      if (pc?.buildRefused !== true) unk(MP, BR, { detail: `refused (${ign.join(', ')})` })
      else {
        setUnk()
        missing.push(MP)
      }
      ev('install-refused-by-profile', spc, 'dsh plugin add + bundles read-back', `registered=${String(run.candidateRegistered)} ignored=${ign.join(',') || 'none'}`)
      return done()
    }
    const d = run.installDiagnosis, code = d?.code ?? null, sp = d?.key_line ?? 'no diagnostic line'
    if (d !== null && d.source !== 'none') ev('install-diagnosis', spc, `pm output (${d.source}, sandbox)`, code === null ? sp : `code=${code} · ${sp}`)
    if (code === 'ERR_PNPM_IGNORED_BUILDS') block('install-build-refused', { code, detail: sp }, rep('allow build scripts or ask for prebuilt', 'remediation.install-build-refused'))
    else block(code !== null ? 'install-failed-code' : 'install-failed', code !== null ? { exit: iS!.exitCode ?? U, code, detail: sp } : { step: 'install', exit: iS!.exitCode ?? U }, rep('report install failure'))
  } else if (iS?.status === 'passed') {
    ev('install', spc, 'dsh plugin add (sandbox)')
    if (pRef && pc?.buildRefused !== true) addR(BR, 'warn', { detail: `refused (${ign.join(', ')})` })
  }

  const TNS = 'tree-not-settled'
  const bS = sOf('boot'), m = measurementState(rs), hp = rd?.port ?? run.port, validM = m === 'valid', bFail = fail(bS)
  if (rs === null) {
    if (bFail && run.bindFailedPorts.includes(run.port)) unk(MP, 'port-unavailable', { port: run.port })
    else if (bFail && run.urlPrinted) unk(MI, TNS, { detail: `no sample in ${sec(tm.bootToSampleMs)}s` }, 'probe-instrument-silent')
    else if (bFail && run.bootSetupError !== null) unk(MP, 'measurement-unavailable', { detail: cut(run.bootSetupError, '') })
    else if (st.c !== 'blocked') block(run.startupFailed ? 'startup-failed' : 'boot-timeout', run.startupFailed ? { detail: cut(run.firstLine, 'Host startup failed') } : { seconds: sec(bS?.ms) }, rep(run.startupFailed ? 'Host refused to start' : 'Host produced no sample'))
  } else {
    ev('boot', spc, `boot + ${rs.transport ?? 'unstated'} sample`, `entries=${rs.entries} wait_ms=${rs.waitMs ?? U}`)
    if (!validM) {
      const unr = m === 'unreadable' && rs.errorCode !== 'inactive-context'
      unk(MI, unr ? 'sample-unreadable' : TNS, { detail: unr ? (rs.error ?? 'unreadable sample') : measDetail(run) })
    }
  }
  if (sOf('http')?.status !== 'skipped' && validM) {
    if (run.http?.status == null) st.c !== 'blocked' && block('http-unreachable', { port: run.port }, rep('Host unreachable'))
    else ev('http', `${H}${hp}`, 'http readiness', `status=${run.http.status}${rd === null ? '' : ` waited=${rd.waited_ms}ms`}`)
  }
  if (rd !== null && rd.source === 'host-url' && rd.port !== run.port) addR('port-mismatch', 'warn', { host: rd.port, plan: run.port })
  if (rn !== null) {
    if (rn.state === 'blank') block('render-blank', { detail: rn.detail }, rep('white screen'))
    else if (rn.state === 'inconclusive') {
      if (st.c === 'go') setUnk()
      missing.push('missing.render')
      addR('render-unmeasured', 'warn', { detail: rn.detail })
    } else {
      addR('render-ok', 'info', { ms: rn.ms })
      ev('render', `${H}${hp}`, 'headless Chromium CDP DOM', rn.detail)
    }
  }
  if (st.c !== 'blocked' && validM) {
    const rows = rs?.candidateRows ?? []
    if (rows.length === 0) block('row-missing', undefined, rep('no inventory row', `remediation.${RM}`, RM))
    else if (rows.length > 1) unk('missing.row-identity', 'row-ambiguous', { count: rows.length, rows: rows.map((r) => r.entryId).join(', ') })
    else {
      const row = rows[0]!
      if (row.phase !== null && TRANSIENT.has(row.phase)) unk(MI, TNS, { detail: `row ${row.entryId} ${row.phase}` }, 'probe-row-unsettled')
      else if (row.phase === 'active') {
        addR('row-active', 'info', { row: row.entryId })
        if (run.http?.status != null) reasons.unshift({ code: 'probe-served', severity: 'info', messageId: 'probe.served', params: { status: run.http.status, seconds: sec(tm.bootToSampleMs) } })
      } else block('row-inactive', { row: row.entryId, phase: row.phase ?? 'none' }, rep('row inactive', `remediation.${RM}`, RM))
    }
  }
  if (input.declaredRange && run.runtimeVersion !== null && rangeExcludes(input.declaredRange, run.runtimeVersion)) {
    if (st.c === 'go') st.c = U
    if (st.l === 'high') st.l = 'medium'
    addR('runtime-mismatch', 'warn', { runtime: run.runtimeVersion, range: input.declaredRange })
    missing.push(MP)
  }
  if (profBuild && st.c === 'blocked' && run.abortedAt === 'boot') unk(MP, BR, { detail: `unbuilt profile deps (${run.firstLine ?? ''})`.slice(0, 240) }, 'probe-profile-build-unattributable')
  if (!cl.removed || !cl.portClosed) {
    if (st.c === 'go') st.c = 'risky'
    addR('cleanup-incomplete', 'warn', { removed: String(cl.removed), portClosed: String(cl.portClosed) })
    remediation.push(rep('remove leftover sandbox directory and close bound port', 'remediation.probe-cleanup'))
  }
  ev('cleanup', cl.detail, 'directory + port check')
  return done()
}

export function probeAssertions(run: ProbeRun): readonly ProbeAssertionResult[] {
  const hs = stepOf(run, 'http'), s = run.sample, m = measurementState(s), bad = m !== 'valid', rows = s?.candidateRows ?? [], r = run.render
  const nm = run.bootSetupError !== null ? `scratch setup failed (${run.bootSetupError.slice(0, 160)})` : stepOf(run, 'profile')?.status === 'failed' ? 'copied profile unusable' : run.installBuildRefusedProfileOnly && stepOf(run, 'install')?.status === 'failed' ? 'profile build refused' : null
  const asrt = (id: S, status: ProbeAssertionResult['status'], detail: S | null): ProbeAssertionResult => ({ id, status, detail })
  const mAsrt = (id: S, u: boolean, ok: boolean, det: S | null): ProbeAssertionResult => asrt(id, u ? 'unmeasured' : ok ? 'passed' : 'failed', nm ?? det)
  return [
    mAsrt('boot-sampled', nm !== null || (s === null && run.urlPrinted) || (s !== null && m === 'unreadable'), s !== null, s === null ? (run.urlPrinted ? 'Host serving; no sample' : 'no sample') : (s.error ?? (s.settled === false ? 'settled=false' : null))),
    mAsrt('http-served', nm !== null || hs?.status === 'skipped' || bad, run.http?.status != null, hs?.status === 'skipped' ? hs.detail : bad ? `inventory ${m}` : (run.http?.detail ?? 'not probed')),
    mAsrt('inventory-active', nm !== null || bad, rows.length === 1 && rows[0]?.phase === 'active', bad ? `unsettled (${m})` : s === null ? 'no sample' : `${rows.length} row(s)`),
    asrt('cleanup-complete', run.cleanup.removed && run.cleanup.portClosed ? 'passed' : 'failed', run.cleanup.detail),
    asrt('client-rendered', r === null || r.state === 'inconclusive' ? 'unmeasured' : r.state === 'rendered' ? 'passed' : 'failed', r === null ? (run.renderSkipped ?? 'render skipped') : `${r.state}: ${r.detail}`),
    asrt('namespace-diff', 'unmeasured', 'T-303 (BS-21)'),
  ]
}

export const probeVerdict = ({ run, judgement, env, at }: { readonly run: ProbeRun; readonly judgement: ProbeJudgement; readonly env: EnvFingerprint; readonly at: string }): Verdict => ({
  schemaVersion: 1, subject: { name: run.candidate.package, version: null, kind: 'plugin' }, env,
  conclusion: judgement.conclusion, confidence: judgement.confidence, reasons: judgement.reasons, evidence: judgement.evidence,
  remediation: judgement.remediation, missingEvidence: judgement.missingEvidence, generatedAt: at,
})

function attemptsOf(rec: Record<S, unknown> | null): number | null {
  if (rec === null) return null
  const list = rec['attempts'], err = rec['error']
  return Array.isArray(list) ? list.length : typeof list === 'number' && Number.isFinite(list) ? list : isRecord(err) ? readNum(err['attempts']) : null
}

function rangeExcludes(range: string, runtime: string): boolean {
  const t = range.trim()
  if (t === '' || t === '*' || t.toLowerCase() === 'any') return false
  const vs = [runtime, runtime.replace(/^v/, '')]
  if (vs.some((v) => t.includes(v))) return false
  const m = /^=?v?(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)$/.exec(t)
  return m !== null && vs.every((v) => v !== m[1])
}
