/**
 * Deterministic seeded property-testing harness for `dsh-triage`.
 *
 * Strictly `erasableSyntaxOnly` + `noUncheckedIndexedAccess` + `strict` compliant.
 * Provides:
 * - Deterministic Mulberry32 PRNG (`createRng(seed)`);
 * - Generator combinators with deterministic shrinking (`Gen<T>`, `Shrinkable<T>`);
 * - `forAll(seed, count, gen, predicate)` runner that shrinks failing counterexamples to minimal witnesses;
 * - Domain generators for semver, ranges, manifests, patch YAML, Chromium ASAR images,
 *   home/user paths, inventory snapshots, Host headers, outcome records, and probe runs.
 */

export interface Rng {
  /** Uniform float in [0, 1). */
  next(): number
  /** Uniform integer in [min, max] inclusive. */
  int(min: number, max: number): number
  /** Boolean with probability `p` of true. */
  bool(p?: number): boolean
  /** Pick one element from a non-empty readonly array. */
  pick<T>(items: readonly T[]): T
  /** Shuffle a copy using Fisher-Yates (deterministic for this RNG state). */
  shuffle<T>(items: readonly T[]): T[]
}

/** Mulberry32 deterministic 32-bit PRNG. */
export function createRng(seed: number): Rng {
  let state = seed >>> 0
  const next = (): number => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const int = (min: number, max: number): number => {
    const lo = Math.ceil(min)
    const hi = Math.floor(max)
    if (hi < lo) return lo
    return lo + Math.floor(next() * (hi - lo + 1))
  }
  const bool = (p = 0.5): boolean => next() < p
  const pick = <T>(items: readonly T[]): T => {
    if (items.length === 0) throw new Error('pick() requires a non-empty array')
    const idx = int(0, items.length - 1)
    const item = items[idx]
    if (item === undefined) throw new Error('pick() index out of bounds')
    return item
  }
  const shuffle = <T>(items: readonly T[]): T[] => {
    const copy = [...items]
    for (let i = copy.length - 1; i > 0; i -= 1) {
      const j = int(0, i)
      const tmp = copy[i]
      const target = copy[j]
      if (tmp !== undefined && target !== undefined) {
        copy[i] = target
        copy[j] = tmp
      }
    }
    return copy
  }
  return { next, int, bool, pick, shuffle }
}

export interface Gen<T> {
  readonly generate: (rng: Rng) => T
  readonly shrink?: (value: T) => readonly T[]
}

/** Run `count` trials from `seed`. On failure, deterministically shrink and throw with minimal witness. */
export function forAll<T>(
  seed: number,
  count: number,
  gen: Gen<T>,
  property: (value: T, iteration: number) => void,
  label = 'property',
): void {
  const rng = createRng(seed)
  for (let i = 0; i < count; i += 1) {
    const sample = gen.generate(rng)
    try {
      property(sample, i)
    } catch (error) {
      let minimal = sample
      let minimalError: unknown = error
      if (gen.shrink !== undefined) {
        let improved = true
        let steps = 0
        while (improved && steps < 40) {
          improved = false
          steps += 1
          for (const candidate of gen.shrink(minimal)) {
            try {
              property(candidate, i)
            } catch (candidateError) {
              minimal = candidate
              minimalError = candidateError
              improved = true
              break
            }
          }
        }
      }
      const msg = minimalError instanceof Error ? minimalError.message : String(minimalError)
      throw new Error(
        `[${label}] falsified at seed=${seed} iteration=${i}\nMinimal counterexample: ${safeStringify(minimal)}\nCause: ${msg}`,
      )
    }
  }
}

function safeStringify(value: unknown): string {
  try {
    return JSON.stringify(value, (_key, v: unknown) => (Buffer.isBuffer(v) ? `<Buffer len=${v.length}>` : v))
  } catch {
    return String(value)
  }
}

/* --------------------------------- shrinkers -------------------------------- */

export function shrinkNumber(n: number): readonly number[] {
  if (!Number.isFinite(n) || n === 0) return []
  const out = [0]
  if (Math.abs(n) > 1) out.push(Math.trunc(n / 2))
  if (n > 0) out.push(n - 1)
  if (n < 0) out.push(-n, n + 1)
  return [...new Set(out)]
}

export function shrinkString(s: string): readonly string[] {
  if (s.length === 0) return []
  const out = ['', s.slice(0, Math.floor(s.length / 2)), s.slice(1), s.slice(0, -1)]
  return [...new Set(out)].filter((candidate) => candidate.length < s.length)
}

export function shrinkArray<T>(arr: readonly T[]): readonly (readonly T[])[] {
  if (arr.length === 0) return []
  const out: (readonly T[])[] = [[]]
  if (arr.length > 1) {
    const mid = Math.floor(arr.length / 2)
    out.push(arr.slice(0, mid), arr.slice(mid))
  }
  for (let i = 0; i < Math.min(arr.length, 6); i += 1) {
    out.push([...arr.slice(0, i), ...arr.slice(i + 1)])
  }
  return out
}

/* ----------------------------- domain generators ---------------------------- */

export function genSemver(includePrerelease = true): Gen<string> {
  return {
    generate: (rng) => {
      const major = rng.int(0, 3)
      const minor = rng.int(0, 5)
      const patch = rng.int(0, 9)
      if (!includePrerelease || rng.bool(0.45)) return `${major}.${minor}.${patch}`
      const tag = rng.pick(['rc', 'alpha', 'beta'])
      const num = rng.int(0, 6)
      return `${major}.${minor}.${patch}-${tag}.${num}`
    },
    shrink: (v) => (v === '0.0.0' ? [] : ['0.0.0', '0.2.1-rc.1']),
  }
}

export function genSemverRange(): Gen<string> {
  const versionGen = genSemver(true)
  return {
    generate: (rng) => {
      const kind = rng.int(0, 8)
      const v1 = versionGen.generate(rng)
      const v2 = versionGen.generate(rng)
      switch (kind) {
        case 0:
          return v1
        case 1:
          return `^${v1}`
        case 2:
          return `~${v1}`
        case 3:
          return `>=${v1} <${v2}`
        case 4:
          return `${v1} || ${v2}`
        case 5:
          return '*'
        case 6:
          return rng.pick(['', '   ', '\t'])
        case 7:
          return rng.pick(['workspace:*', 'workspace:^', 'workspace:0.2.0'])
        default:
          return rng.pick(['not-a-range', '>=', '1.2.3.4.5', '^^^1.0.0'])
      }
    },
    shrink: shrinkString,
  }
}

export const DSH_PEER_NAMES = [
  '@deepseek-ai/dsh',
  '@deepseek-ai/dsh-base',
  '@deepseek-ai/dsh-tools',
  '@deepseek-ai/dsh-llm',
  '@deepseek-ai/dsh-web-app',
  '@deepseek-ai/dsh-settings',
] as const

export function genManifest(): Gen<unknown> {
  const rangeGen = genSemverRange()
  return {
    generate: (rng) => {
      const mode = rng.int(0, 7)
      if (mode === 0) return null
      if (mode === 1) return []
      if (mode === 2) return rng.pick(['bad', 42, true])

      const obj: Record<string, unknown> = {
        name: rng.pick(['@acme/plugin-a', 'dsh-sample', '@deepseek-ai/dsh-tools']),
        version: genSemver(true).generate(rng),
      }
      if (rng.bool(0.5)) {
        const engMode = rng.int(0, 3)
        if (engMode === 0) obj['engines'] = { dsh: rangeGen.generate(rng) }
        else if (engMode === 1) obj['engines'] = { dsh: rng.pick([123, null, {}, []]) }
        else if (engMode === 2) obj['engines'] = rng.pick([null, 'invalid', []])
        else obj['engines'] = {}
      }
      if (rng.bool(0.6)) {
        const peers: Record<string, unknown> = {}
        const count = rng.int(0, 4)
        for (let i = 0; i < count; i += 1) {
          const name = rng.bool(0.75) ? rng.pick(DSH_PEER_NAMES) : rng.pick(['cordis', 'lodash', '@deepseek-ai/cordis'])
          peers[name] = rng.bool(0.85) ? rangeGen.generate(rng) : rng.pick([123, null, { bad: true }])
        }
        obj['peerDependencies'] = peers
      }
      if (rng.bool(0.3)) {
        obj['dsh'] = {
          compatibility: {
            dsh: rangeGen.generate(rng),
            dshReleases: {
              [genSemver(true).generate(rng)]: rng.pick(['compatible', 'incompatible', 'unknown']),
            },
          },
        }
      }
      return obj
    },
  }
}

export interface AsarInputEntry {
  readonly path: readonly string[]
  readonly content: Buffer | string
}

/** Build a valid Chromium ASAR container Buffer from file entries (supports 0-byte files). */
export function buildAsarBuffer(entries: readonly AsarInputEntry[]): Buffer {
  const root: { files: Record<string, unknown> } = { files: {} }
  const dataChunks: Buffer[] = []
  let offset = 0

  for (const entry of entries) {
    const buf = typeof entry.content === 'string' ? Buffer.from(entry.content, 'utf8') : entry.content
    let cursor: { files: Record<string, unknown> } = root
    for (let i = 0; i < entry.path.length - 1; i += 1) {
      const part = entry.path[i]
      if (part === undefined || part === '') continue
      const existing = cursor.files[part]
      if (existing === undefined || typeof existing !== 'object' || existing === null || !('files' in existing)) {
        cursor.files[part] = { files: {} }
      }
      cursor = cursor.files[part] as { files: Record<string, unknown> }
    }
    const leaf = entry.path[entry.path.length - 1]
    if (leaf === undefined || leaf === '') continue
    cursor.files[leaf] = { size: buf.length, offset: String(offset) }
    dataChunks.push(buf)
    const pad = (4 - (buf.length % 4)) % 4
    if (pad > 0) dataChunks.push(Buffer.alloc(pad))
    offset += buf.length + pad
  }

  const jsonBuf = Buffer.from(JSON.stringify(root), 'utf8')
  const alignedJsonLen = Math.ceil((16 + jsonBuf.length) / 4) * 4 - 16
  const header = Buffer.alloc(16 + alignedJsonLen)
  header.writeUInt32LE(4, 0)
  header.writeUInt32LE(8 + alignedJsonLen, 4)
  header.writeUInt32LE(4 + alignedJsonLen, 8)
  header.writeUInt32LE(jsonBuf.length, 12)
  jsonBuf.copy(header, 16)
  return Buffer.concat([header, ...dataChunks])
}

export function genAsarCorruption(): Gen<Buffer> {
  return {
    generate: (rng) => {
      const kind = rng.int(0, 6)
      if (kind === 0) return Buffer.alloc(rng.int(0, 19))
      if (kind === 1) {
        const b = Buffer.alloc(32)
        b.writeUInt32LE(0, 12)
        return b
      }
      if (kind === 2) {
        const b = Buffer.alloc(32)
        b.writeUInt32LE(0x7fffffff, 12)
        return b
      }
      if (kind === 3) {
        const b = Buffer.alloc(24)
        b.writeUInt32LE(8, 12)
        b.write('not-json', 16, 'utf8')
        return b
      }
      if (kind === 4) {
        const payload = Buffer.from('[]', 'utf8')
        const b = Buffer.alloc(16 + payload.length)
        b.writeUInt32LE(payload.length, 12)
        payload.copy(b, 16)
        return b
      }
      if (kind === 5) {
        const payload = Buffer.from('{"files":null}', 'utf8')
        const b = Buffer.alloc(16 + payload.length)
        b.writeUInt32LE(payload.length, 12)
        payload.copy(b, 16)
        return b
      }
      const len = rng.int(20, 128)
      const buf = Buffer.alloc(len)
      for (let i = 0; i < len; i += 1) buf[i] = rng.int(0, 255)
      return buf
    },
  }
}

export function genYamlPatch(): Gen<string> {
  return {
    generate: (rng) => {
      if (rng.bool(0.15)) {
        return rng.pick([':\n  - [unclosed', 'not: [valid: yaml', '- id: a\n  bad: "unterminated'])
      }
      const count = rng.int(1, 5)
      const lines: string[] = []
      for (let i = 0; i < count; i += 1) {
        const id = rng.pick(['hmr', 'tools', 'llm-deepseek', 'preset-std', `row-${i}`])
        lines.push(`- id: ${id}`)
        if (rng.bool(0.6)) {
          lines.push(`  name: ${rng.pick(['@deepseek-ai/dsh-tools', '@deepseek-ai/dsh-llm-deepseek', 'dsh-sample'])}`)
        }
        if (rng.bool(0.25)) lines.push('  disabled: true')
        if (rng.bool(0.2)) lines.push('  group: true')
        if (rng.bool(0.25)) {
          lines.push('  config:')
          lines.push('    id: inner-must-be-skipped-by-claims')
          lines.push('    secret: token=abc')
        }
      }
      return lines.join('\n')
    },
    shrink: shrinkString,
  }
}

export function genHomePath(): Gen<{ readonly root: string; readonly path: string; readonly user: string }> {
  return {
    generate: (rng) => {
      const user = rng.pick(['alice', 'bob_dev', 'rongj', 'test.user'])
      const style = rng.int(0, 3)
      const tail = rng.pick(['.dsh\\profiles\\web', '.dsh/profiles/desktop', 'AppData\\Local\\Programs\\DeepSeek Harness\\resources\\app.asar'])
      if (style === 0) {
        const root = `C:\\Users\\${user}`
        return { root, path: `${root}\\${tail.replaceAll('/', '\\')}`, user }
      }
      if (style === 1) {
        const root = `C:/Users/${user}`
        return { root, path: `${root}/${tail.replaceAll('\\', '/')}`, user }
      }
      if (style === 2) {
        const root = `/home/${user}`
        return { root, path: `${root}/${tail.replaceAll('\\', '/')}`, user }
      }
      const root = `/Users/${user}`
      return { root, path: `${root}/${tail.replaceAll('\\', '/')}`, user }
    },
  }
}

export function genValidOutcomeCandidate(): Gen<Record<string, unknown>> {
  return {
    generate: (rng) => {
      const source = rng.pick(['check', 'probe'] as const)
      const reasonPool = [
        'admission.admitted',
        'admission.declared-only',
        'admission.unconstrained',
        'probe.row-active',
        'runtime.fiber-failed',
      ]
      const tierPool = ['declared', 'measured-local', 'measured-registry', 'scanned']
      const reasons = [...new Set([rng.pick(reasonPool), rng.pick(reasonPool)])].sort()
      const tiers = [...new Set([rng.pick(tierPool), rng.pick(tierPool)])].sort()
      return {
        schema_version: 1,
        id: '0123456789abcdef0123456789abcdef',
        at: '2026-11-15T12:00:00.000Z',
        source,
        package: rng.pick(['dsh-sample', '@deepseek-ai/dsh-tools', '@acme/plugin-one']),
        version: genSemver(true).generate(rng),
        dsh_version: rng.bool(0.8) ? genSemver(true).generate(rng) : null,
        os: rng.pick(['win32', 'linux', 'darwin']),
        arch: rng.pick(['x64', 'arm64']),
        node_major: rng.int(22, 24),
        profile_kind: rng.pick(['web', 'tui', 'headless', 'unknown']),
        conclusion: rng.pick(['go', 'risky', 'blocked', 'unknown']),
        reason_message_ids: reasons,
        evidence_tiers: tiers,
        probe:
          source === 'probe' && rng.bool(0.5)
            ? { total_ms_bucket: rng.pick(['lt5s', '5to20s']), boot_ms_bucket: rng.pick(['lt5s', null]) }
            : null,
      }
    },
  }
}

export function genInventorySnapshotRaw(): Gen<Record<string, unknown>> {
  return {
    generate: (rng) => {
      const phases = ['active', 'pending', 'loading', 'failed', 'unloading', null] as const
      const count = rng.int(1, 5)
      const entries = Array.from({ length: count }, (_, i) => ({
        entryId: rng.pick(['include:tools', `row-${i}`, 'base-row']),
        moduleName: rng.pick(['@deepseek-ai/dsh-tools', '@deepseek-ai/dsh-base', '@acme/plugin']),
        enabled: rng.bool(0.85),
        fiberPhase: rng.pick(phases),
      }))
      return {
        transport: rng.pick(['in-process-projection', 'remote', null]),
        entries,
        agentPresets: [
          {
            id: 'standard',
            name: 'Standard',
            isDefault: true,
            rows: [
              {
                entryId: 'preset-row-1',
                moduleName: '@deepseek-ai/dsh-tools',
                enabled: rng.pick([true, false, 'conditional']),
                condition: '!!js env.flag',
                fiberPhase: rng.pick(phases),
              },
            ],
          },
        ],
      }
    },
  }
}
