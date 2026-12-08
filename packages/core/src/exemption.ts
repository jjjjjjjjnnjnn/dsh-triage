/** Profile exemptions. */

import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { errMsg, isRecord, parseJson } from './result.js'

export const PROFILE_COMPATIBILITY_FILENAME = 'compatibility.json'
export interface ProfileExemptions { readonly exemptions: Readonly<Record<string, readonly string[]>>; readonly rewritable: boolean; readonly warnings: readonly string[] }
export const isExactVersion = (value: string): boolean => /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(value)

export function parseExemptionKey(value: string): { name: string; version: string } | null {
  const at = value.lastIndexOf('@')
  if (at <= 0) return null
  const name = value.slice(0, at), version = value.slice(at + 1)
  return /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/.test(name) && isExactVersion(version) ? { name, version } : null
}

export function readProfileExemptions(profileDir: string): ProfileExemptions {
  const file = join(profileDir, PROFILE_COMPATIBILITY_FILENAME)
  if (!existsSync(file)) return { exemptions: {}, rewritable: true, warnings: [] }
  const bad = (r: string): ProfileExemptions => ({ exemptions: {}, rewritable: false, warnings: [`${file} ${r}; treating the profile as having no exemptions`] })
  let parsed: unknown
  try { parsed = parseJson(readFileSync(file, 'utf8')) } catch (e) { return bad(`cannot be read (${errMsg(e)})`) }
  if (!isRecord(parsed)) return bad('does not contain an object of exemptions')
  const out: Record<string, string[]> = {}
  for (const [key, value] of Object.entries(parsed)) {
    if (parseExemptionKey(key) === null) return bad(`has a key that is not name@exact-version: ${key}`)
    if (!Array.isArray(value) || value.some((e) => typeof e !== 'string' || !isExactVersion(e))) return bad(`has a non-exact runtime version for ${key}`)
    out[key] = value as string[]
  }
  return { exemptions: out, rewritable: true, warnings: [] }
}

export function isExempted(exemptions: Readonly<Record<string, readonly string[]>>, name: string, version: string | null, runtime: string | null): boolean {
  if (version === null || runtime === null) return false
  const g = exemptions[`${name}@${version}`]
  return g !== undefined && g.includes(runtime)
}
