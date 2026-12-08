/** CDP render check. */

import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { isRecord } from '@dsh-triage/core'

type S = string
export type HostUrl = Readonly<{ url: S; port: number }>
export type RenderSignals = Readonly<{ title: S; readyState: S; bodyChildren: number; rootId: S | null; rootChildren: number; textLength: number; htmlBytes: number }>
export type RenderState = 'rendered' | 'blank' | 'inconclusive'
export type RenderJudgement = Readonly<{ state: RenderState; detail: S }>
export type BrowserLookup = Readonly<{ explicit?: S | null; env?: NodeJS.ProcessEnv; platform?: NodeJS.Platform; exists?: (path: S) => boolean }>
export type BrowserExit = Readonly<{ code: number | null; signal: S | null }>
export type RenderCheck = Readonly<{ state: RenderState; detail: S; ms: number; signals: RenderSignals | null; browserStderr: S | null; browserExit: BrowserExit | null }>
export type RenderUrlInput = Readonly<{ browser: S; url: S; scratchRoot: S; timeoutMs?: number; pollMs?: number; spawnImpl?: typeof spawn }>

export const MIN_VISIBLE_TEXT = 20
const STDERR_CAP = 4_000, J = join, ex = existsSync
export const delay = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
export const renderScratchRoot = (): S => J(tmpdir(), 'dsh-triage-render')

const errMsg = (e: unknown): S => (e instanceof Error ? `${e.name}: ${e.message}` : String(e))
export function killBrowser(child: ReturnType<typeof spawn>): void {
  try { child.kill() } catch {}
  if (process.platform === 'win32' && child.pid !== undefined) spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { encoding: 'utf8' })
}

export function extractHostUrl(stdout: S): HostUrl | null {
  let m: RegExpExecArray | null, last: RegExpExecArray | null = null
  const re = /https?:\/\/(?:127\.0\.0\.1|localhost):(\d+)\/\?token=[^\s"'<>]+/g
  while ((m = re.exec(stdout)) !== null) last = m
  const port = last === null ? NaN : Number(last[1])
  return last !== null && Number.isInteger(port) && port > 0 ? { url: last[0], port } : null
}

export function judgeRender(s: RenderSignals | null): RenderJudgement {
  const inc = (detail: S): RenderJudgement => ({ state: 'inconclusive', detail })
  if (s === null) return inc('no DOM observation')
  if (s.htmlBytes <= 0) return inc('the browser read an empty document')
  if (s.readyState === 'loading') return inc('document still loading')
  if (s.rootId === null) return inc('no #root or #app mount point in the document')
  if (s.rootChildren < 1) return { state: 'blank', detail: `mount point "${s.rootId}" has no children` }
  if (s.textLength === 0) return inc(`mount point "${s.rootId}" has ${s.rootChildren} child(ren) but no visible text`)
  const tail = s.readyState === 'complete' ? '' : `, readyState=${s.readyState}`
  return s.textLength >= MIN_VISIBLE_TEXT
    ? { state: 'rendered', detail: `mount root with ${s.rootChildren} child(ren), ${s.textLength} visible chars${tail}` }
    : { state: 'blank', detail: `mount point "${s.rootId}" shows only ${s.textLength} visible chars` }
}

const B_WIN = ['Microsoft/Edge/Application/msedge.exe', 'Google/Chrome/Application/chrome.exe']
const B_MAC = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge', '/Applications/Chromium.app/Contents/MacOS/Chromium']
const B_NIX = ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/opt/google/chrome/chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge']

export function findBrowser(input: BrowserLookup = {}): S | null {
  const exists = input.exists ?? ex, env = input.env ?? process.env, plat = input.platform ?? process.platform
  for (const cand of [input.explicit, env['DSH_TRIAGE_BROWSER']]) {
    const p = (cand ?? '').trim()
    if (p !== '') return exists(p) ? p : null
  }
  const pf86 = env['PROGRAMFILES(X86)'] ?? 'C:/Program Files (x86)', pf = env['PROGRAMFILES'] ?? 'C:/Program Files', lad = env['LOCALAPPDATA'] ?? J(homedir(), 'AppData/Local')
  const list = plat === 'win32' ? [J(pf86, B_WIN[0]!), J(pf, B_WIN[0]!), J(pf, B_WIN[1]!), J(lad, B_WIN[1]!)] : plat === 'darwin' ? B_MAC : B_NIX
  return list.find(exists) ?? null
}

export function scrubBrowserStderr(text: S, roots: { profileDir?: S | null; scratchRoot?: S | null } = {}): S {
  let out = text.replace(/\r\n/g, '\n')
  for (const [f, t] of [[roots.profileDir, '<profile-dir>'], [roots.scratchRoot, '<scratch-root>'], [tmpdir(), '<tmp>'], [homedir(), '~']] as const) if (f) out = out.replaceAll(f, t)
  out = out.replace(/([A-Za-z]:\\Users\\)[^\\\s"']+/gi, '$1<user>').replace(/(\/(?:home|Users)\/)[^/\s"']+/g, '$1<user>').replace(/\/devtools\/browser\/[0-9A-Za-z-]{8,}/g, '/devtools/browser/<session>').replace(/token=[^\s"'&]+/g, 'token=<redacted>')
  return out.length > STDERR_CAP ? `…${out.slice(-STDERR_CAP)}` : out
}

const EXPR = `(()=>{const d=document,r=d.querySelector('#root,#app'),b=d.body;return JSON.stringify({title:d.title||'',readyState:d.readyState||'',bodyChildren:b?b.children.length:0,rootId:r?r.id:null,rootChildren:r?r.children.length:0,textLength:(b&&b.innerText?b.innerText:'').replace(/\\s+/g,' ').trim().length,htmlBytes:d.documentElement?d.documentElement.outerHTML.length:0})})()`

export async function renderUrl(input: RenderUrlInput): Promise<RenderCheck> {
  const timeoutMs = input.timeoutMs ?? 15_000, pollMs = input.pollMs ?? 300, spawnImpl = input.spawnImpl ?? spawn, cmdTo = Math.min(1_500, Math.max(400, Math.floor(timeoutMs / 4))), t0 = Date.now(), chunks: S[] = []
  let child: ReturnType<typeof spawn> | null = null, ws: Awaited<ReturnType<typeof connectWs>> | null = null, dir: S | null = null, seen = 0, exitSeen: BrowserExit | null = null
  const diag = (): { browserStderr: S | null; browserExit: BrowserExit | null } => {
    const j = chunks.join('').trim()
    return { browserStderr: j ? scrubBrowserStderr(j, { profileDir: dir, scratchRoot: input.scratchRoot }) : null, browserExit: exitSeen ?? (typeof child?.exitCode === 'number' ? { code: child.exitCode, signal: child.signalCode ?? null } : null) }
  }
  const fail = (detail: S): RenderCheck => ({ state: 'inconclusive', detail, ms: Date.now() - t0, signals: null, ...diag() })
  try {
    mkdirSync(input.scratchRoot, { recursive: true })
    dir = mkdtempSync(J(input.scratchRoot, 'triage-render-'))
    child = spawnImpl(input.browser, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--mute-audio', '--remote-debugging-port=0', `--user-data-dir=${dir}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] })
    child.stderr?.setEncoding('utf8')
    child.stderr?.on('data', (c: S | Buffer) => {
      if (seen >= STDERR_CAP * 2) return
      const s = typeof c === 'string' ? c : c.toString('utf8')
      seen += s.length
      chunks.push(s)
    })
    child.on('exit', (code, signal) => { exitSeen = { code: typeof code === 'number' ? code : null, signal: signal === null ? null : String(signal) } })
    const port = await waitPort(dir, Math.min(timeoutMs, 20_000))
    if (port === null) return fail('the browser never opened a debugging port')
    const target = await firstPage(port)
    if (target === null) return fail('the browser exposed no page target')
    ws = await connectWs(target)
    let id = 0, sig: RenderSignals | null = null, res: RenderJudgement = { state: 'inconclusive', detail: 'no observation yet' }, lastLen = -1
    const pend = new Map<number, (msg: { id?: number; result?: unknown }) => void>()
    ws.onMsg((txt) => {
      const m = safeParse(txt), mid = m?.['id'], fn = typeof mid === 'number' ? pend.get(mid) : undefined
      if (fn !== undefined && m !== null) {
        pend.delete(mid as number)
        fn(m as { id?: number; result?: unknown })
      }
    })
    const send = (method: S, params: Record<S, unknown> = {}, cap = cmdTo): Promise<{ id?: number; result?: unknown }> =>
      new Promise((ok) => {
        const mid = ++id
        const done = (m: { id?: number; result?: unknown }) => {
          pend.delete(mid)
          ok(m)
        }
        const t = setTimeout(() => done({}), Math.max(250, cap))
        pend.set(mid, (m) => {
          clearTimeout(t)
          ok(m)
        })
        try { ws?.send(JSON.stringify({ id: mid, method, params })) } catch {
          clearTimeout(t)
          done({})
        }
      })
    await send('Page.enable', {}, 400)
    await send('Page.navigate', { url: input.url }, 1_000)
    while (Date.now() - t0 < timeoutMs) {
      await delay(pollMs)
      const rem = timeoutMs - (Date.now() - t0)
      if (rem <= 0) break
      const val = ((await send('Runtime.evaluate', { expression: EXPR, returnByValue: true }, rem)).result as { result?: { value?: unknown } } | undefined)?.result?.value
      if (typeof val !== 'string') continue
      sig = parseSignals(val)
      res = judgeRender(sig)
      const ms = Date.now() - t0
      if (res.state === 'rendered' && sig?.readyState === 'complete') {
        if (sig.textLength === lastLen) break
        lastLen = sig.textLength
      }
      if ((res.state === 'blank' && ms >= 3_000) || ms >= 6_000) break
    }
    if (sig === null) res = { state: 'inconclusive', detail: `the page never answered a DOM query within ${timeoutMs}ms` }
    return { state: res.state, detail: res.detail, ms: Date.now() - t0, signals: sig, ...diag() }
  } catch (e) { return fail(errMsg(e)) } finally {
    try { ws?.close() } catch {}
    if (child !== null) killBrowser(child)
    if (dir !== null) try { rmSync(dir, { recursive: true, force: true }) } catch {}
  }
}

async function connectWs(url: S) {
  const Ctor = (globalThis as unknown as { WebSocket?: new (t: S) => { send(d: S): void; close(): void; addEventListener(t: S, l: (e: { data?: unknown }) => void, o?: { once?: boolean }): void } }).WebSocket
  if (Ctor === undefined) throw new Error('this Node runtime has no global WebSocket')
  const ws = new Ctor(url)
  await new Promise<void>((ok, err) => {
    ws.addEventListener('open', () => ok(), { once: true })
    ws.addEventListener('error', () => err(new Error('the CDP socket failed to open')), { once: true })
  })
  return { send: (d: S) => ws.send(d), close: () => ws.close(), onMsg: (l: (d: S) => void) => ws.addEventListener('message', (e) => l(String(e.data ?? ''))) }
}

async function waitPort(dir: S, timeoutMs: number): Promise<number | null> {
  const f = J(dir, 'DevToolsActivePort'), t0 = Date.now()
  while (Date.now() - t0 < timeoutMs) {
    if (ex(f)) {
      try {
        const p = Number(readFileSync(f, 'utf8').split(/\r?\n/)[0])
        if (Number.isInteger(p) && p > 0) return p
      } catch {}
    }
    await delay(100)
  }
  return null
}

async function firstPage(port: number): Promise<S | null> {
  try {
    const list = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()) as Array<{ type?: S; webSocketDebuggerUrl?: S }>
    return list.find((t) => t.type === 'page' && typeof t.webSocketDebuggerUrl === 'string')?.webSocketDebuggerUrl ?? null
  } catch { return null }
}

function parseSignals(v: S): RenderSignals | null {
  const p = safeParse(v)
  if (p === null) return null
  const s = (k: S) => (typeof p[k] === 'string' ? (p[k] as S) : ''), n = (k: S) => (typeof p[k] === 'number' ? (p[k] as number) : 0)
  return { title: s('title'), readyState: s('readyState'), bodyChildren: n('bodyChildren'), rootId: typeof p['rootId'] === 'string' ? p['rootId'] : null, rootChildren: n('rootChildren'), textLength: n('textLength'), htmlBytes: n('htmlBytes') }
}

function safeParse(t: S): Record<S, unknown> | null {
  try {
    const p: unknown = JSON.parse(t)
    return isRecord(p) ? p : null
  } catch { return null }
}
