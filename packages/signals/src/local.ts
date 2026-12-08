/** Local tool artifacts. */

import { readFile, readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'

type S = string
export type LocalArtifactKind = 'guard-incident' | 'vet-result' | 'savepoint' | 'unknown'
export type LocalArtifact = Readonly<{ path: S; kind: LocalArtifactKind; raw: unknown; bytes: number; note: S }>
export type DiscoverOptions = Readonly<{ root: S; maxFiles?: number }>
type Candidate = Readonly<{ relative: S; kind: LocalArtifactKind; directory: boolean }>

const CANDIDATES: readonly Candidate[] = [
  { relative: '.guard/incidents', kind: 'guard-incident', directory: true },
  { relative: 'incidents', kind: 'guard-incident', directory: true },
  { relative: '.vetting/vet-result.json', kind: 'vet-result', directory: false },
  { relative: '.vetting/vet-report.md', kind: 'vet-result', directory: false },
  { relative: '.savepoints', kind: 'savepoint', directory: true },
]
const cmp = (a: S, b: S): number => (a < b ? -1 : a > b ? 1 : 0)

export async function discoverLocalArtifacts(options: DiscoverOptions): Promise<readonly LocalArtifact[]> {
  const maxFiles = options.maxFiles ?? 40
  const batches = await Promise.all(CANDIDATES.map(async (c) => {
    const path = join(options.root, c.relative)
    if (!c.directory) {
      const a = await readArtifact(path, c.kind)
      return a === null ? [] : [a]
    }
    const names = (await safeReaddir(path)).sort(cmp).slice(0, maxFiles).filter((n) => /\.(json|jsonl|md)$/i.test(n))
    return (await Promise.all(names.map((n) => readArtifact(join(path, n), c.kind)))).filter((a): a is LocalArtifact => a !== null)
  }))
  return batches.flat().sort((a, b) => cmp(a.path, b.path))
}

async function safeReaddir(path: S): Promise<S[]> {
  try { return (await readdir(path, { withFileTypes: true })).filter((e) => e.isFile()).map((e) => e.name) } catch { return [] }
}

async function readArtifact(path: S, kind: LocalArtifactKind): Promise<LocalArtifact | null> {
  try {
    const info = await stat(path)
    if (!info.isFile() || info.size > 4 * 1024 * 1024) return { path, kind, raw: null, bytes: info.size, note: 'skipped: not a regular file under 4 MiB' }
    const text = await readFile(path, 'utf8')
    if (/\.md$/i.test(path)) return { path, kind, raw: null, bytes: info.size, note: 'markdown report (not parsed in M0)' }
    try { return { path, kind, raw: JSON.parse(text) as unknown, bytes: info.size, note: 'parsed json (schema unverified)' } } catch {
      return { path, kind, raw: null, bytes: info.size, note: 'invalid json; kept for manual inspection only' }
    }
  } catch { return null }
}
