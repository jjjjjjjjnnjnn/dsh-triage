/** `@dsh-triage/signals` public adapters. */

export type { FetchLike, NpmAdapterOptions, NpmPackument, NpmVersionManifest, SignalError, SignalErrorCode } from './npm.js'
export { encodePackageName, fetchPackument, npmEvidence, parsePackument } from './npm.js'

export type { DshSoOptions, InstallVerification, InstallVerificationState } from './dshso.js'
export { dshSoEvidence, fetchInstallVerification, projectInstallVerification } from './dshso.js'

export type { DiscoverOptions, LocalArtifact, LocalArtifactKind } from './local.js'
export { discoverLocalArtifacts } from './local.js'
