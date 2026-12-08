/** Public surface of `@dsh-triage/core`. */

export type { Conclusion, Confidence, DshSource, EnvFingerprint, Evidence, EvidenceTier, InstalledPackage, KernelProbe, Reason, ReasonSeverity, Remediation, RemediationKind, Verdict, VerdictSubject } from './types.js'
export { CONCLUSION_VALUES } from './types.js'

export type { CoreError, CoreErrorCode, Result } from './result.js'
export { compareAscii, err, errMsg, isRecord, ok, pushBucket } from './result.js'

export type { AdmissionMode, AdmissionResult, AdmissionStatus, Requirement, RequirementFailure } from './admission.js'
export { clearAdmissionCache, evaluateAdmission, evaluateRange, isAdmissionPeer, readEnginesDsh } from './admission.js'

export type { LoadEnvInput, ProfileManifest } from './env.js'
export { defaultDshHome, loadEnv, parseProfileManifest, profileDirOf, resolveProfileDir } from './env.js'

export type { EntryClaim, EntryCollision, PresetDeclaration, RowTarget } from './ledger.js'
export { extractEntryClaims, extractPresetDeclarations, findEntryIdCollisions, groupClaimsBySource, parsePatchYaml, rowTargets } from './ledger.js'

export type { AdmissionVerdictInput, CollisionVerdictInput, CompatChannel, CompatReading, CompatRelease, CompatStanding, CopyLocation, DriftStanding, DuplicateCopy, DuplicateCopyInput, InstallOrigin, RangeShape, RangeShapeReading, RegistryFacts, RowAdmissionInput, RowDeclaration, VersionDrift } from './verdict.js'
export { conclusionRank, judgeCompatChannel, judgeRangeShape, judgeVersionDrift, mergeVerdicts, readCompatChannel, renderVerdict, verdictFromAdmission, verdictsFromCollisions, verdictsFromDuplicateCopies, verdictsFromRowAdmission } from './verdict.js'
export type { ProfileExemptions } from './exemption.js'
export { PROFILE_COMPATIBILITY_FILENAME, isExactVersion as isExactExemptionVersion, isExempted, parseExemptionKey, readProfileExemptions } from './exemption.js'

export type { CapabilityDiff, CapabilityMeta, CapabilitySnapshot, CapabilityTool, DeclaredRow, FiberPhase, InventoryEntry, InventoryMeta, InventoryPreset, InventoryPresetRow, InventorySnapshot, InventoryTransport, InventoryVerdictInput, PhaseConclusion } from './inventory.js'
export { FIBER_PHASES, INVENTORY_TRANSPORTS, compareInventory, diffCapabilities, evidenceMethod, findPresetDivergence, indexRuntimeIds, isFiberPhase, parseCapabilitySnapshot, parseInventorySnapshot, phaseConclusion, resolveRuntimeId, verdictsFromInventory } from './inventory.js'

export type { Locale, MessageCatalog } from './messages.js'
export { catalogFor, format } from './messages.js'

export type { LocalPrior, OutcomeArch, OutcomeKey, OutcomeLineRejection, OutcomeLineResult, OutcomeOs, OutcomeProbe, OutcomeProfileKind, OutcomeRecord, OutcomeRejection, OutcomeSanitizeResult, OutcomeSource, TimingBucket } from './outcome.js'
export { EVIDENCE_TIER_VALUES, MAX_OUTCOME_BYTES, OUTCOME_ARCH_VALUES, OUTCOME_OS_VALUES, OUTCOME_PROFILE_KIND_VALUES, OUTCOME_SOURCE_VALUES, TIMING_BUCKET_VALUES, assertOutcomeLine, computeLocalPrior, isCompleteOutcomeKey, outcomeKeyOf, sameOutcomeKey, sanitizeOutcome } from './outcome.js'

export type { DistTagResolution, DistTagTarget, UpdateOrder, UpdateOrderCandidate, UpdateOrderVerdict, UpgradeBucket, UpgradeBundleInput, UpgradeCardOptions, UpgradeCause, UpgradeCounts, UpgradeImpact, UpgradeImpactInput, UpgradeJudgement, UpgradeRegistryFact, UpgradeRegistryFailure, UpgradeRegistryNote, UpgradeRelation, UpgradeStanding, UpgradeStandingStatus, UpgradeUnit } from './upgrade.js'
export { DIST_TAG_PACKAGE, DIST_TAG_TARGETS, MAX_UNITS_PER_BUCKET, UPGRADE_BUCKETS, compareUnits, distTagTargetOf, hasNewDenials, judgeUpdateOrder, judgeUpgradeImpact, registryFactFor, renderUpgradeCard, renderUpgradeImpact, resolveDistTagTarget, scrubCardText, upgradeTargetProblem } from './upgrade.js'

export { redactEnv, redactPath, redactVerdict } from './redact.js'

export type { AnyAsarArchive, AsarArchive, AsarDirectoryEntry, AsarError, AsarFileEntry, AsarHeader, AsarNode, LazyAsarArchive } from './asar.js'
export { asarKernelPackages, asarLookup, asarReadFile, asarReadFiles, asarReadManifest, clearAsarCache, openAsar, openAsarHeader, parseAsarArchive } from './asar.js'
