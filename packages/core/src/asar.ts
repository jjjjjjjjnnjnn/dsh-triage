/** Electron app.asar reader. */

import { closeSync, openSync, readFileSync, readSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { errMsg, parseJson } from './result.js'

const HDR_OFF = 16
const MAX_HDR = 64 * 1024 * 1024
const cache = new Map<string, LazyAsarArchive>()

export interface AsarFileEntry { readonly size: number; readonly offset: string | number; readonly integrity?: { readonly algorithm?: string; readonly hash?: string } }
export interface AsarDirectoryEntry { readonly files?: Readonly<Record<string, AsarNode>>; readonly link?: string }
export type AsarNode = AsarFileEntry | AsarDirectoryEntry
export interface AsarHeader { readonly files: Readonly<Record<string, AsarNode>> }
export interface AsarArchive { readonly buffer: Buffer; readonly header: AsarHeader; readonly dataBase: number }
export interface LazyAsarArchive { readonly path: string; readonly header: AsarHeader; readonly dataBase: number; readonly fileSize: number; readonly mtimeMs: number }
export type AnyAsarArchive = AsarArchive | LazyAsarArchive
export type AsarError = { readonly code: 'too-small' | 'header-unreadable' | 'header-not-directory'; readonly detail: string }

export const clearAsarCache = (): void => { cache.clear() }
const errA = (code: AsarError['code'], detail: string): AsarError => ({ code, detail })

function validateHdr(buf: Buffer): AsarHeader | AsarError {
  let h: unknown
  try { h = parseJson(buf.toString('utf8')) } catch (e) { return errA('header-unreadable', errMsg(e)) }
  if (h === null || typeof h !== 'object' || Array.isArray(h)) return errA('header-not-directory', 'directory JSON is not an object')
  const files = (h as { files?: unknown }).files
  return files === null || typeof files !== 'object' || Array.isArray(files) ? errA('header-not-directory', 'directory JSON has no files map') : { files: files as Record<string, AsarNode> }
}

function readExact(fd: number, buf: Buffer, len: number, pos: number): boolean {
  let done = 0
  while (done < len) {
    const n = readSync(fd, buf, done, len - done, pos + done)
    if (n <= 0) return false
    done += n
  }
  return true
}

function checkBounds(dirSize: number, total: number): AsarError | { readonly jsonEnd: number; readonly dataBase: number } {
  if (!Number.isFinite(dirSize) || dirSize <= 0 || dirSize > MAX_HDR) return errA('header-unreadable', `directory size ${String(dirSize)} unusable`)
  const jsonEnd = HDR_OFF + dirSize
  return jsonEnd > total ? errA('header-unreadable', `directory ends at ${jsonEnd}, past ${total}`) : { jsonEnd, dataBase: Math.ceil(jsonEnd / 4) * 4 }
}

export function parseAsarArchive(buffer: Buffer): AsarArchive | AsarError {
  if (buffer.length < HDR_OFF + 4) return errA('too-small', `need ${HDR_OFF + 4} bytes, got ${buffer.length}`)
  const b = checkBounds(buffer.readUInt32LE(12), buffer.length)
  if ('code' in b) return b
  const h = validateHdr(buffer.subarray(HDR_OFF, b.jsonEnd))
  return 'code' in h ? h : { buffer, header: h, dataBase: b.dataBase }
}

function loadLazyHeader(resolved: string, fd: number, fileSize: number, mtimeMs: number): LazyAsarArchive | AsarError {
  const hit = cache.get(resolved)
  if (hit !== undefined && hit.mtimeMs === mtimeMs && hit.fileSize === fileSize) return hit
  if (fileSize < HDR_OFF + 4) return errA('too-small', `need ${HDR_OFF + 4} bytes, got ${fileSize}`)
  const pre = Buffer.allocUnsafe(HDR_OFF)
  if (!readExact(fd, pre, HDR_OFF, 0)) return errA('too-small', 'failed to read 16-byte prefix')
  const dirSize = pre.readUInt32LE(12), b = checkBounds(dirSize, fileSize)
  if ('code' in b) return b
  const jb = Buffer.allocUnsafe(dirSize)
  if (!readExact(fd, jb, dirSize, HDR_OFF)) return errA('header-unreadable', 'failed to read directory JSON')
  const h = validateHdr(jb)
  if ('code' in h) return h
  const ent: LazyAsarArchive = { path: resolved, header: h, dataBase: b.dataBase, fileSize, mtimeMs }
  if (cache.size >= 16) {
    const oldest = cache.keys().next().value
    if (oldest !== undefined) cache.delete(oldest)
  }
  cache.set(resolved, ent)
  return ent
}

function withLazyFd<T>(filePath: string, fn: (arc: LazyAsarArchive, fd: number) => T | AsarError): T | AsarError {
  const resolved = resolve(filePath)
  let st: { mtimeMs: number; size: number }
  try { st = statSync(resolved) } catch (e) { return errA('header-unreadable', errMsg(e)) }
  const hit = cache.get(resolved)
  if (hit !== undefined && hit.mtimeMs === st.mtimeMs && hit.fileSize === st.size && fn.length === 1) return (fn as (a: LazyAsarArchive) => T)(hit)
  let fd: number
  try { fd = openSync(resolved, 'r') } catch (e) { return errA('header-unreadable', errMsg(e)) }
  try {
    const arc = loadLazyHeader(resolved, fd, st.size, st.mtimeMs)
    return 'code' in arc ? arc : fn(arc, fd)
  } finally { closeSync(fd) }
}

export const openAsarHeader = (filePath: string): LazyAsarArchive | AsarError => withLazyFd(filePath, (arc) => arc)

export function asarLookup(archive: AnyAsarArchive, path: readonly string[]): AsarNode | null {
  let node: AsarNode | undefined = { files: archive.header.files }
  for (const part of path) {
    const files: Readonly<Record<string, AsarNode>> | undefined = (node as AsarDirectoryEntry | undefined)?.files
    if (files === undefined) return null
    node = files[part]
    if (node === undefined) return null
  }
  return node
}

const isFile = (n: AsarNode | null): n is AsarFileEntry => n !== null && typeof (n as AsarFileEntry).size === 'number' && (n as AsarFileEntry).offset !== undefined

function boundsOf(arc: AnyAsarArchive, n: AsarFileEntry): { start: number; size: number } | null {
  const size = n.size, rawOff = n.offset
  if (!Number.isFinite(size) || size < 0 || (typeof rawOff !== 'number' && typeof rawOff !== 'string') || (typeof rawOff === 'string' && rawOff.trim() === '')) return null
  const off = Number(rawOff)
  if (!Number.isFinite(off) || off < 0) return null
  const start = arc.dataBase + off
  const end = start + size
  const lim = 'buffer' in arc ? arc.buffer.length : arc.fileSize
  return !Number.isFinite(start) || !Number.isFinite(end) || start < arc.dataBase || end < start || end > lim ? null : { start, size }
}

export function asarReadFile(archive: AnyAsarArchive, path: readonly string[]): Buffer | null {
  const node = asarLookup(archive, path)
  if (!isFile(node)) return null
  const b = boundsOf(archive, node)
  if (b === null) return null
  if (b.size === 0) return Buffer.alloc(0)
  if ('buffer' in archive) return archive.buffer.subarray(b.start, b.start + b.size)
  let fd: number
  try { fd = openSync(archive.path, 'r') } catch { return null }
  try {
    const out = Buffer.allocUnsafe(b.size)
    return readExact(fd, out, b.size, b.start) ? out : null
  } finally { closeSync(fd) }
}

function parseJsonObj(bytes: Buffer | null): Record<string, unknown> | null {
  if (bytes === null || bytes.length === 0) return null
  try {
    const p: unknown = parseJson(bytes.toString('utf8'))
    return p !== null && typeof p === 'object' && !Array.isArray(p) ? (p as Record<string, unknown>) : null
  } catch { return null }
}

export const asarReadManifest = (archive: AnyAsarArchive, path: readonly string[]): Record<string, unknown> | null => parseJsonObj(asarReadFile(archive, path))

function readSlicesWithFd<T>(fd: number, slices: Array<{ start: number; size: number; item: T }>, onItem: (item: T, bytes: Buffer) => void): void {
  if (slices.length === 0) return
  slices.sort((a, b) => a.start - b.start)
  for (let i = 0; i < slices.length; ) {
    const f = slices[i]!, bs = f.start
    let be = f.start + f.size, endIdx = i + 1
    while (endIdx < slices.length) {
      const nx = slices[endIdx]!, ne = nx.start + nx.size
      if (nx.start - be > 8192 || ne - bs > 512 * 1024) break
      if (ne > be) be = ne
      endIdx++
    }
    const buf = Buffer.allocUnsafe(be - bs)
    if (readExact(fd, buf, be - bs, bs)) {
      for (let j = i; j < endIdx; j++) {
        const it = slices[j]!
        onItem(it.item, buf.subarray(it.start - bs, it.start - bs + it.size))
      }
    }
    i = endIdx
  }
}

function readSlices<T>(archivePath: string, slices: Array<{ start: number; size: number; item: T }>, onItem: (item: T, bytes: Buffer) => void): void {
  if (slices.length === 0) return
  let fd: number
  try { fd = openSync(archivePath, 'r') } catch { return }
  try { readSlicesWithFd(fd, slices, onItem) } finally { closeSync(fd) }
}

export function asarReadFiles(archive: AnyAsarArchive, paths: readonly (readonly string[])[]): (Buffer | null)[] {
  const out = new Array<Buffer | null>(paths.length).fill(null)
  if ('buffer' in archive) {
    for (let i = 0; i < paths.length; i++) out[i] = asarReadFile(archive, paths[i]!)
    return out
  }
  const slices: Array<{ start: number; size: number; item: number }> = []
  for (let i = 0; i < paths.length; i++) {
    const node = asarLookup(archive, paths[i]!)
    if (!isFile(node)) continue
    const b = boundsOf(archive, node)
    if (b === null) continue
    if (b.size === 0) out[i] = Buffer.alloc(0)
    else slices.push({ start: b.start, size: b.size, item: i })
  }
  readSlices(archive.path, slices, (idx, bytes) => { out[idx] = Buffer.from(bytes) })
  return out
}

export function asarKernelPackages(archive: AnyAsarArchive, fd?: number): Map<string, Record<string, unknown>> {
  const pkgs = new Map<string, Record<string, unknown>>()
  const files = (asarLookup(archive, ['dsh', 'node_modules', '@deepseek-ai']) as AsarDirectoryEntry | null)?.files
  if (files === undefined) return pkgs
  const add = (n: string, m: Record<string, unknown> | null): void => {
    if (m !== null) pkgs.set(typeof m['name'] === 'string' ? m['name'] : `@deepseek-ai/${n}`, m)
  }
  if ('buffer' in archive) {
    for (const n of Object.keys(files)) add(n, asarReadManifest(archive, ['dsh', 'node_modules', '@deepseek-ai', n, 'package.json']))
    return pkgs
  }
  const slices: Array<{ start: number; size: number; item: string }> = []
  for (const name of Object.keys(files)) {
    const node = (files[name] as AsarDirectoryEntry | undefined)?.files?.['package.json'] ?? null
    if (!isFile(node)) continue
    const b = boundsOf(archive, node)
    if (b !== null && b.size > 0) slices.push({ start: b.start, size: b.size, item: name })
  }
  const onItem = (name: string, bytes: Buffer): void => { add(name, parseJsonObj(bytes)) }
  if (fd !== undefined) readSlicesWithFd(fd, slices, onItem)
  else readSlices(archive.path, slices, onItem)
  return pkgs
}

export const openKernelAsar = (filePath: string): { readonly archive: LazyAsarArchive; readonly packages: Map<string, Record<string, unknown>> } | AsarError =>
  withLazyFd(filePath, (archive, fd) => ({ archive, packages: asarKernelPackages(archive, fd) }))

export function openAsar(path: string): AsarArchive | AsarError {
  try { return parseAsarArchive(readFileSync(path)) } catch (e) { return errA('header-unreadable', errMsg(e)) }
}
