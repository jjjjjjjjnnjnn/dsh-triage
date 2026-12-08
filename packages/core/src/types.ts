/** Core verdict types. */

export const CONCLUSION_VALUES = ['go', 'risky', 'blocked', 'unknown'] as const
export type Conclusion = (typeof CONCLUSION_VALUES)[number]
export type EvidenceTier = 'inferred' | 'declared' | 'scanned' | 'measured-registry' | 'measured-local'
export type ReasonSeverity = 'block' | 'warn' | 'info'
export type RemediationKind = 'pin-version' | 'upgrade-dsh' | 'downgrade-dsh' | 'allow-version' | 'disable-entry' | 'remove-plugin' | 'probe' | 'report'
export type DshSource = 'kernel-asar' | 'kernel' | 'inferred' | 'unresolved'

type S = string
export type Evidence = Readonly<{ id: S; tier: EvidenceTier; source: S; method: S; at: S; detail?: S }>
export type Remediation = Readonly<{ kind: RemediationKind; command?: S; note: S; messageId?: S; params?: Readonly<Record<S, S | number>> }>
export type Reason = Readonly<{ code: S; severity: ReasonSeverity; messageId: S; params?: Readonly<Record<S, S | number>> }>
export type KernelProbe = Readonly<{ state: 'read' | 'absent' | 'unreadable'; path: S | null; detail: S | null; runtimeJsonVersion: S | null; disagrees: boolean }>
export type InstalledPackage = Readonly<{ name: S; version: S | null }>
export type VerdictSubject = Readonly<{ name: S; version: S | null; kind: 'plugin' | 'entry' | 'set' }>
export type Confidence = Readonly<{ level: 'low' | 'medium' | 'high'; basis: EvidenceTier }>

export type EnvFingerprint = Readonly<{
  dsh: S | null; node: S; platform: S; arch: S; profile: S; profileDir: S; bundles: readonly S[]; installed: readonly InstalledPackage[]
  dshSource?: DshSource; kernelRoots?: readonly S[]; inferredRoots?: readonly Readonly<{ root: S; provenance: 'profile' | 'shared' }>[]
  kernelProbe?: KernelProbe; kernelManifests?: ReadonlyMap<S, Record<S, unknown>>
}>

export type Verdict = Readonly<{
  schemaVersion: 1; subject: VerdictSubject; env: EnvFingerprint; conclusion: Conclusion; confidence: Confidence
  reasons: readonly Reason[]; evidence: readonly Evidence[]; remediation: readonly Remediation[]; missingEvidence: readonly S[]; generatedAt: S
}>
