/** Core Result helpers. */

export type Result<T, E> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: E }
export const ok = <T>(value: T): Result<T, never> => ({ ok: true, value })
export const err = <E>(error: E): Result<never, E> => ({ ok: false, error })
export const compareAscii = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0)
export const uniqSort = (xs: readonly string[]): string[] => [...new Set(xs)].sort(compareAscii)
export const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
export const readStr = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v : null)
export const isEnum = <T extends string>(vals: readonly T[], v: unknown): v is T => typeof v === 'string' && (vals as readonly string[]).includes(v)
export const errMsg = (e: unknown): string => (e instanceof Error ? e.message : String(e))
export const parseJson = (t: string): unknown => JSON.parse(t.charCodeAt(0) === 0xfeff ? t.slice(1) : t)
export const pushBucket = <T>(m: Map<string, T[]>, k: string, v: T): void => {
  const b = m.get(k)
  if (b === undefined) m.set(k, [v])
  else b.push(v)
}

export type CoreErrorCode = 'profile-not-found' | 'manifest-invalid' | 'manifest-missing' | 'patch-invalid' | 'inventory-invalid' | 'capabilities-invalid' | 'runtime-version-unknown' | 'io-error'
export interface CoreError { readonly code: CoreErrorCode; readonly detail: string; readonly path?: string }
