/** Types for `scripts/lib/publish.mjs`. */

export const REQUIRED_SLOT: string
export const REQUIRED_LOADER: string

export interface InstalledFile {
  exists: boolean
  source?: string | null
}

export interface ClientBundleFacts {
  declared: boolean
  platform: string | null
  present: boolean
  loader: boolean
  slot: boolean
}

export interface ClientBundleVerdict {
  ok: boolean
  entry: string | null
  bytes: number
  facts: ClientBundleFacts
  missing: string[]
  detail: string
}

export function resolveClientEntry(manifest: Record<string, unknown> | null | undefined): string | null
export function judgeClientBundle(input: {
  manifest: Record<string, unknown> | null | undefined
  file: InstalledFile | null | undefined
}): ClientBundleVerdict

export const PUBLISHED_PACKAGES: string[]

export interface PackumentTags {
  name?: string
  unreachable?: boolean
  distTags?: Record<string, string> | null
  versions?: string[] | null
}

export interface DistTagProblem {
  name: string
  tag: string
  version: string
}

export interface DistTagVerdict {
  ok: boolean
  expectedVersion: string
  latest: Record<string, string | null>
  unreachable: string[]
  dangling: DistTagProblem[]
  extraTags: DistTagProblem[]
  problems: string[]
  tagsAgree: boolean
  detail: string
}

export function judgeDistTags(input: { expectedVersion: string; packages: PackumentTags[] }): DistTagVerdict

export interface PublishVersionInput {
  requested?: unknown
  manifestVersion?: unknown
}

export type PublishVersion =
  | { ok: true; version: string; source: 'argument' | 'manifest' }
  | { ok: false; error: string }

export declare function resolvePublishVersion(input: PublishVersionInput): PublishVersion

export const PROPAGATION_PATTERNS: RegExp[]
export const DEFAULT_REGISTRY_WAIT_MS: number
export const RETRY_INTERVAL_MS: number
export const MAX_ATTEMPTS: number

export interface InstallAttempt {
  code: number | null
  output?: string | null
}

export interface RetryState extends InstallAttempt {
  elapsedMs: number
  budgetMs: number
  attempt: number
}

export function looksLikePropagationLag(attempt: InstallAttempt | null | undefined): boolean
export function shouldRetryInstall(state: RetryState | null | undefined): boolean

export interface VisibilityState {
  visible: boolean
  elapsedMs: number
  budgetMs: number
  attempt: number
}

export function shouldRetryVisibility(state: VisibilityState | null | undefined): boolean
export function describeVisibilityWait(state: {
  attempts: number
  waitedMs: number
  settled?: boolean
}): string
export function describePropagationWait(state: {
  attempts: number
  waitedMs: number
  settled?: boolean
}): string
