/** Path redaction helpers. */

import type { EnvFingerprint, Verdict } from './types.js'

const HOME_TOKEN = '~'
const ESC_RE = /[.*+?^${}()|[\]\\]/g
const normalize = (v: string): string => v.replace(/[\\/]+$/, '')
const normCmp = (v: string): string => normalize(v).replaceAll('\\', '/').toLowerCase()
const cleanRoots = (roots: readonly string[]): string[] =>
  roots.filter((r) => typeof r === 'string' && r.trim() !== '').map(normalize).filter((r) => r !== '').sort((a, b) => b.length - a.length)
const startsWithRoot = (value: string, root: string): boolean => {
  const v = normCmp(value), r = normCmp(root)
  return r !== '' && (v === r || v.startsWith(`${r}/`))
}

function redactText(text: string, rs: readonly string[]): string {
  if (rs.length === 0 || text === '') return text
  let out = text
  for (const root of rs) {
    const pat = root.split(/[\\/]+/).map((seg) => seg.replace(ESC_RE, '\\$&')).join('[\\\\/]+')
    out = out.replace(new RegExp(`${pat}(?=$|[\\\\/\\s"'\`,;)\\]])`, 'gi'), HOME_TOKEN)
  }
  return out
}

export function redactPath(value: string, roots: readonly string[]): string {
  const v = normalize(value)
  for (const root of cleanRoots(roots)) {
    if (!startsWithRoot(value, root)) continue
    const rest = v.slice(root.length)
    return rest === '' ? HOME_TOKEN : `${HOME_TOKEN}${rest}`
  }
  return value
}

export function redactEnv(env: EnvFingerprint, roots: readonly string[]): EnvFingerprint {
  const { kernelManifests: _km, ...rest } = env, r = (p: string) => redactPath(p, roots)
  return {
    ...rest,
    profileDir: r(env.profileDir),
    ...(env.kernelRoots === undefined ? {} : { kernelRoots: env.kernelRoots.map(r) }),
    ...(env.inferredRoots === undefined ? {} : { inferredRoots: env.inferredRoots.map((e) => ({ ...e, root: r(e.root) })) }),
    ...(env.kernelProbe === undefined ? {} : { kernelProbe: { ...env.kernelProbe, path: env.kernelProbe.path === null ? null : r(env.kernelProbe.path) } }),
  }
}

export function redactVerdict(verdict: Verdict, roots: readonly string[]): Verdict {
  const rs = cleanRoots(roots), rText = (s: string) => redactText(s, rs)
  return {
    ...verdict,
    env: redactEnv(verdict.env, roots),
    reasons: rs.length === 0 ? verdict.reasons : verdict.reasons.map((r) => {
      if (r.params === undefined) return r
      const params: Record<string, string | number> = {}
      for (const [k, v] of Object.entries(r.params)) params[k] = typeof v === 'string' ? rText(v) : v
      return { ...r, params }
    }),
    evidence: verdict.evidence.map((item) => ({
      ...item,
      source: rText(redactPath(item.source, roots)),
      ...(item.detail === undefined ? {} : { detail: rText(item.detail) }),
    })),
    remediation: rs.length === 0 ? verdict.remediation : verdict.remediation.map((rem) => ({
      ...rem,
      note: rText(rem.note),
      ...(rem.command === undefined ? {} : { command: rText(rem.command) }),
    })),
  }
}
