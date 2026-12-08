/**
 * Consolidated publish verification helpers for `scripts/record_publish.mjs`.
 * Combines client-bundle, dist-tags, publish-target, and registry-wait helpers.
 */

/* --- client-bundle -------------------------------------------------------- */

export const REQUIRED_SLOT = 'settings.plugins.tab'
export const REQUIRED_LOADER = '__ModuleLoader__.load'

export function resolveClientEntry(manifest) {
  const exportsField = manifest?.exports
  if (exportsField === null || typeof exportsField !== 'object') return null
  const entry = exportsField['./client']
  if (typeof entry === 'string') return entry
  if (entry !== null && typeof entry === 'object') {
    const fallback = entry.default
    if (typeof fallback === 'string') return fallback
    const first = Object.values(entry).find((value) => typeof value === 'string')
    return typeof first === 'string' ? first : null
  }
  return null
}

export function judgeClientBundle(input) {
  const manifest = input?.manifest ?? null
  const client = manifest?.dsh?.client ?? null
  const declared = client !== null && typeof client === 'object'
  const platform = declared && typeof client.platform === 'string' ? client.platform : null
  const entry = resolveClientEntry(manifest)
  const source = typeof input?.file?.source === 'string' ? input.file.source : null
  const present = input?.file?.exists === true && source !== null
  const loader = present && source.includes(REQUIRED_LOADER)
  const slot = present && source.includes(REQUIRED_SLOT)

  const missing = []
  if (!declared) missing.push('no dsh.client declaration')
  else if (platform !== 'web') missing.push(`dsh.client.platform is ${platform === null ? 'missing' : `"${platform}"`}, not "web"`)
  if (entry === null) missing.push('exports["./client"] names no file')
  if (entry !== null && !present) missing.push(`${entry} is not in the installed package`)
  if (present && !loader) missing.push(`${String(entry)} does not carry ${REQUIRED_LOADER}`)
  if (present && !slot) missing.push(`${String(entry)} never names ${REQUIRED_SLOT}`)

  const facts = { declared, platform, present, loader, slot }
  const bytes = source === null ? 0 : source.length
  return {
    ok: missing.length === 0,
    entry,
    bytes,
    facts,
    missing,
    detail:
      missing.length === 0
        ? `${String(entry)} resolves (${bytes}B) · loader=yes · slot=${REQUIRED_SLOT}`
        : missing.join(' · '),
  }
}

/* --- dist-tags ------------------------------------------------------------ */

export const PUBLISHED_PACKAGES = ['@dsh-triage/core', '@dsh-triage/signals', '@dsh-triage/probe', 'dsh-triage']

export function judgeDistTags(input) {
  const expectedVersion = String(input?.expectedVersion ?? '').trim()
  const packages = Array.isArray(input?.packages) ? input.packages : []
  const latest = {}
  const unreachable = []
  const dangling = []
  const extraTags = []
  const problems = []

  if (expectedVersion.length === 0) {
    problems.push('the expected version is empty, so this verdict would be vacuous')
  }

  const seen = new Set()
  for (const entry of packages) {
    const name = String(entry?.name ?? '')
    if (name.length === 0) {
      problems.push('a packument arrived without a name, so which package it describes is unknown')
      continue
    }
    if (seen.has(name)) problems.push(`${name}: appears twice in one verdict, so the two readings cannot both be true`)
    seen.add(name)
    if (!PUBLISHED_PACKAGES.includes(name)) {
      problems.push(`${name}: is not one of the packages this project publishes (${PUBLISHED_PACKAGES.join(', ')})`)
      continue
    }
    if (entry?.unreachable === true) {
      unreachable.push(name)
      latest[name] = null
      problems.push(`${name}: the registry did not answer, so its tags are unmeasured (not verified)`)
      continue
    }
    const tags = entry?.distTags !== null && typeof entry?.distTags === 'object' ? entry.distTags : {}
    const versions = Array.isArray(entry?.versions) ? entry.versions.map(String) : null
    const current = typeof tags.latest === 'string' ? tags.latest : null
    latest[name] = current
    if (current === null) problems.push(`${name}: no latest tag at all`)
    else if (expectedVersion.length > 0 && current !== expectedVersion) problems.push(`${name}: latest=${current}, expected ${expectedVersion}`)

    if (versions === null && Object.keys(tags).length > 0) {
      problems.push(`${name}: the version list is unreadable, so its tags cannot be checked against published versions`)
    }

    for (const [tag, version] of Object.entries(tags).sort(([left], [right]) => (left < right ? -1 : 1))) {
      if (typeof version !== 'string') continue
      if (versions !== null && !versions.includes(version)) {
        dangling.push({ name, tag, version })
        problems.push(`${name}: tag "${tag}" points at ${version}, which is not a published version`)
        continue
      }
      if (tag !== 'latest') extraTags.push({ name, tag, version })
    }
  }

  for (const name of PUBLISHED_PACKAGES) {
    if (seen.has(name)) continue
    latest[name] = null
    problems.push(`${name}: no packument in this run, so its tags are unmeasured (not verified)`)
  }

  if (packages.length === 0 && problems.length === 0) problems.push('no packument was read — this verdict would be vacuous')

  const measured = Object.entries(latest).filter(([, value]) => value !== null)
  if (measured.length > 1) {
    const distinct = [...new Set(measured.map(([, value]) => value))]
    if (distinct.length > 1) {
      const byVersion = distinct
        .sort()
        .map((version) => `${version} on ${measured.filter(([, value]) => value === version).map(([name]) => name).join(', ')}`)
        .join(' | ')
      problems.push(`the four packages disagree on latest: ${byVersion}`)
    }
  }

  const tagsAgree = measured.length > 0 && new Set(measured.map(([, value]) => value)).size === 1
  const detail =
    problems.length === 0
      ? `all ${PUBLISHED_PACKAGES.length} package(s) point latest at ${expectedVersion}` +
        (extraTags.length === 0 ? '' : ` · other tag(s): ${extraTags.map((item) => `${item.name}@${item.tag}=${item.version}`).join(', ')}`)
      : problems.slice(0, 4).join(' · ')

  return {
    ok: problems.length === 0,
    expectedVersion,
    latest,
    unreachable,
    dangling,
    extraTags,
    problems,
    tagsAgree,
    detail,
  }
}

/* --- publish-target ------------------------------------------------------- */

const EXACT_SEMVER = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/

export function resolvePublishVersion({ requested, manifestVersion }) {
  const raw = typeof requested === 'string' ? requested.trim() : ''
  if (raw !== '') {
    if (!EXACT_SEMVER.test(raw)) {
      return { ok: false, error: `invalid --version "${raw}": expected an exact semver such as 0.3.1 (not "v0.3.1", "^0.3.1", "0.3" or "latest")` }
    }
    return { ok: true, version: raw, source: 'argument' }
  }
  const manifest = typeof manifestVersion === 'string' ? manifestVersion.trim() : ''
  if (!EXACT_SEMVER.test(manifest)) {
    return { ok: false, error: `packages/plugin/package.json has no exact version (read "${manifest}"); pass --version explicitly` }
  }
  return { ok: true, version: manifest, source: 'manifest' }
}

/* --- registry-wait -------------------------------------------------------- */

export const PROPAGATION_PATTERNS = [/notarget/i, /ETARGET/i, /No matching version/i, /E404 .*is not in this registry/i]
export const DEFAULT_REGISTRY_WAIT_MS = 5 * 60 * 1000
export const RETRY_INTERVAL_MS = 15_000
export const MAX_ATTEMPTS = 40

export function looksLikePropagationLag(attempt) {
  const code = attempt?.code
  if (code === 0) return false
  const output = String(attempt?.output ?? '')
  if (output === '') return false
  return PROPAGATION_PATTERNS.some((pattern) => pattern.test(output))
}

export function shouldRetryInstall(state) {
  if (!looksLikePropagationLag({ code: state?.code ?? null, output: state?.output ?? null })) return false
  const budget = Number(state?.budgetMs)
  if (!Number.isFinite(budget) || budget <= 0) return false
  const attempt = Number(state?.attempt)
  if (!Number.isFinite(attempt) || attempt >= MAX_ATTEMPTS) return false
  const elapsed = Number(state?.elapsedMs)
  if (!Number.isFinite(elapsed)) return false
  return elapsed < budget
}

export function shouldRetryVisibility(state) {
  if (state?.visible === true) return false
  const budget = Number(state?.budgetMs)
  if (!Number.isFinite(budget) || budget <= 0) return false
  const attempt = Number(state?.attempt)
  if (!Number.isFinite(attempt) || attempt >= MAX_ATTEMPTS) return false
  const elapsed = Number(state?.elapsedMs)
  if (!Number.isFinite(elapsed)) return false
  return elapsed < budget
}

export function describeVisibilityWait(state) {
  const attempts = Number(state?.attempts ?? 1)
  const waitedMs = Number(state?.waitedMs ?? 0)
  if (attempts <= 1) return 'the packument carried the version on the first read (no propagation wait)'
  if (state?.settled === false) {
    return `the packument did not carry the version on ${attempts} read(s); after ${waitedMs}ms it still did not, so this is a real failure, not a wait`
  }
  return `the packument did not carry the version on ${attempts - 1} read(s); it appeared after ${waitedMs}ms`
}

export function describePropagationWait(state) {
  const attempts = Number(state?.attempts ?? 1)
  const waitedMs = Number(state?.waitedMs ?? 0)
  if (attempts <= 1) return 'the registry answered on the first try (no propagation wait)'
  if (state?.settled === false) {
    return `the install answered "not on the registry yet" ${attempts - 1} time(s); after ${waitedMs}ms it still did, so this is a real failure, not a wait`
  }
  return `the install answered "not on the registry yet" ${attempts - 1} time(s); the probe re-asked and got a real answer after ${waitedMs}ms`
}
