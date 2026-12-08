/** Probe plan & isolation. */

import { createHash } from 'node:crypto'
import { isAbsolute, join, relative, resolve } from 'node:path'
import type { Result } from '@dsh-triage/core'

export const PROFILE_DECLARATION_FILES = ['package.json', 'cordis.yml', 'cordis.patch.yml', 'pnpm-workspace.yaml'] as const
const PNAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/

type S = string
export type ProbeProfileSource = Readonly<{ name: S; dir: S }>
export type ProbePlanInput = Readonly<{ candidate: S; realDshHome: S; profile?: S; copyProfile?: S; workRoot: S; basePort?: number; dshBin?: S }>
export type ProbeStep = Readonly<{ id: S; argv: readonly S[]; env: Readonly<Record<S, S>>; cwd: S; note: S }>
export type ProbeAssertion = Readonly<{ id: S; expect: S; measured: boolean }>
export type ProbePlan = Readonly<{
  schemaVersion: 1; candidate: S; profile: S; sandboxHome: S; sandboxProfileDir: S; profileOrigin: S; profileSource: ProbeProfileSource | null
  port: number; steps: readonly ProbeStep[]; assertions: readonly ProbeAssertion[]; warnings: readonly S[]
}>
export type ProbePlanErrorCode = 'invalid-candidate' | 'invalid-profile' | 'invalid-copy-profile' | 'profile-source-overlaps-sandbox' | 'sandbox-overlaps-real-home' | 'invalid-work-root'
export type ProbePlanError = Readonly<{ code: ProbePlanErrorCode; detail: S }>

const planErr = (code: ProbePlanErrorCode, detail: S): Result<never, ProbePlanError> => ({ ok: false, error: { code, detail } }), J = join

export function buildProbePlan(input: ProbePlanInput): Result<ProbePlan, ProbePlanError> {
  const candidate = input.candidate.trim()
  if (candidate === '') return planErr('invalid-candidate', 'candidate spec is empty')
  if (!isAbsolute(input.workRoot)) return planErr('invalid-work-root', 'workRoot must be an absolute path')

  const digest = createHash('sha256').update(candidate).digest('hex').slice(0, 8)
  const sandboxHome = J(resolve(input.workRoot), `${slugify(candidate)}-${digest}`)
  const cp = input.copyProfile?.trim()
  if (cp !== undefined && cp !== '' && !PNAME.test(cp)) return planErr('invalid-copy-profile', `copy profile "${cp}" invalid`)
  const cpName = cp === undefined || cp === '' ? null : cp
  const profile = input.profile ?? cpName ?? 'web'
  if (!PNAME.test(profile)) return planErr('invalid-profile', `profile "${profile}" invalid`)

  const sandboxProfileDir = J(sandboxHome, 'profiles', profile)
  const profileSource: ProbeProfileSource | null = cpName === null ? null : { name: cpName, dir: J(resolve(input.realDshHome), 'profiles', cpName) }
  const port = input.basePort ?? 53000 + (parseInt(digest.slice(0, 4), 16) % 1000)
  const dshBin = input.dshBin ?? 'dsh', nodeBin = process.execPath.replaceAll('\\', '/'), env = { DSH_HOME: sandboxHome } as const
  const step = (id: S, argv: readonly S[], note: S, e: Readonly<Record<S, S>> = env): ProbeStep => ({ id, argv, env: e, cwd: sandboxHome, note })
  const chk = (id: S, expect: S, measured = true): ProbeAssertion => ({ id, expect, measured })

  const plan: ProbePlan = {
    schemaVersion: 1, candidate, profile, sandboxHome, sandboxProfileDir,
    profileOrigin: profileSource === null ? 'template' : `copy:${profileSource.name}`, profileSource, port,
    steps: [
      step('runtime', [nodeBin, dshBin, '--version'], 'sandbox runtime version'),
      ...(profileSource === null ? [] : [step('profile', ['<copy>', ...PROFILE_DECLARATION_FILES, '<source profile>', '→', sandboxProfileDir], `copies ${PROFILE_DECLARATION_FILES.join('/')} from "${profileSource.name}" and installs`)]),
      step('install', [nodeBin, dshBin, 'plugin', '--profile', profile, 'add', candidate], 'pnpm in sandbox; needs --execute'),
      step('boot', [nodeBin, dshBin, '--profile', profile, '--patch', '<generated overlay>'], 'boots sandbox with probe overlay'),
      step('http', ['<fetch>', `http://127.0.0.1:${port}/`, '--redirect', 'manual'], '303/401 counts as listening', {}),
      step('render', ['<browser>', '--headless=new', '--remote-debugging-port=0', '<host url>'], 'T-302 CDP DOM check', {}),
      step('cleanup', ['<rm>', sandboxHome], 'removes sandbox', {}),
    ],
    assertions: [
      chk('boot-sampled', 'Host writes inventory sample within boot budget'),
      chk('http-served', `GET http://127.0.0.1:${port}/ answers`),
      chk('inventory-active', 'candidate row exists with phase "active"'),
      chk('cleanup-complete', 'sandbox removed and port closed'),
      chk('client-rendered', 'visible DOM mounted (BS-03)'),
      chk('namespace-diff', 'claimed tools/commands/settings appear (BS-21)', false),
    ],
    warnings: [
      'install may run third-party build scripts; dry-run until --execute',
      'sandbox has no credentials; auth-gated plugins may false-negative',
      'not a security judgement; render check needs Chromium',
      ...(profileSource === null ? [] : [`copied "${profileSource.name}" declarations only (no node_modules/.npmrc)`]),
    ],
  }
  const v = validateProbePlan({ plan, realDshHome: input.realDshHome })
  return v.ok ? { ok: true, value: plan } : v
}

export function validateProbePlan(input: { readonly plan: ProbePlan; readonly realDshHome: S }): Result<true, ProbePlanError> {
  const sb = resolve(input.plan.sandboxHome), real = resolve(input.realDshHome), src = input.plan.profileSource
  if (samePath(sb, real)) return planErr('sandbox-overlaps-real-home', 'sandbox equals the real DSH home')
  if (inside(real, sb)) return planErr('sandbox-overlaps-real-home', `sandbox nested inside ${real}`)
  if (src !== null) {
    const sd = resolve(src.dir)
    if (samePath(sd, sb) || inside(sd, sb)) return planErr('profile-source-overlaps-sandbox', `sandbox nested inside "${src.name}"`)
    if (inside(sb, sd)) return planErr('profile-source-overlaps-sandbox', `"${src.name}" nested inside sandbox`)
  }
  return { ok: true, value: true }
}

const comp = (p: S): S => (process.platform === 'win32' ? resolve(p).toLowerCase() : resolve(p))
const samePath = (a: S, b: S): boolean => comp(a) === comp(b)
const inside = (p: S, c: S): boolean => {
  const r = relative(comp(p), comp(c))
  return r !== '' && !r.startsWith('..') && !isAbsolute(r)
}
function slugify(spec: S): S {
  const base = spec.replace(/^npm:/, '').replaceAll('\\', '/').split('/').filter(Boolean).pop() ?? ''
  const cleaned = base.replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '')
  return (cleaned === '' ? 'candidate' : cleaned).slice(0, 48)
}
