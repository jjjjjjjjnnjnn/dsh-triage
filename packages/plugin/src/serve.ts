/** Local triage panel. */

import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { closeSync, existsSync, fstatSync, openSync, readdirSync, readFileSync, readSync, realpathSync, statSync } from 'node:fs'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { isAbsolute, join, relative, resolve } from 'node:path'
import { judgeHost } from './host-allow.js'
import { sendJson } from './host-audit-route.js'
import type { ProfileSummary } from './summary.js'

type Str = string
export const AUDIT_REUSE_MS = 1_000
export type ServeOptions = Readonly<{ resultsDir: Str; host?: Str; allowHosts?: readonly Str[]; port?: number; locale?: 'en' | 'zh'; allowExecute?: boolean; audit?: (() => Promise<AuditSnapshot>) | null }>
export type AuditSnapshot = { readonly ok: true; readonly payload: Record<Str, unknown>; readonly summary: ProfileSummary } | { readonly ok: false; readonly message: Str }
export type ArtifactSummary = Readonly<{ name: Str; kind: Str; generated_at: Str | null; conclusion: Str | null; subject: Str | null; sha256: Str | null; bytes: number }>
export type PanelServer = Readonly<{ server: Server; token: Str; url: Str; port: number }>
export type EnvHeadline = Readonly<{ dsh: Str | null; profile: Str | null; platform: Str | null; arch: Str | null }>
export type ScanOutcome = Readonly<{ snapshot: AuditSnapshot; reused: boolean; age_ms: number }>
type Cached = { mtimeMs: number; size: number; shaPresent: boolean; shaMtimeMs: number; shaSize: number; summary: ArtifactSummary }
type DirCache = { mtimeMs: number; names: Str[]; shaSet: Set<Str> }
type Ctx = { resultsDir: Str; token: Str; allowExecute: boolean; locale: 'en' | 'zh'; boundHost: Str; allowHosts: readonly Str[]; port: () => number; audit: (() => Promise<ScanOutcome>) | null }

const COOKIE = 'triage_token'
const MAX_B = 2 * 1024 * 1024
const cache = new Map<Str, Cached>()
const dirCache = new Map<Str, DirCache>()

export function clearArtifactCache(): void {
  cache.clear()
  dirCache.clear()
}
export const artifactKind = (name: Str): Str => {
  const s = name.endsWith('.json') ? name.slice(0, -5) : name, i = s.indexOf('-')
  return (i === -1 ? s : s.slice(0, i)) || 'artifact'
}
export const sha256OfText = (text: Str): Str => createHash('sha256').update(text).digest('hex')

const SCRATCH = Buffer.allocUnsafe(65536)
const stripBom = (t: Str): Str => (t.charCodeAt(0) === 0xfeff ? t.slice(1) : t)
const readSmall = (p: Str): Str | null => {
  try { return stripBom(readFileSync(p, 'utf8')) } catch { return null }
}
const readTextBounded = (p: Str, max: number): { mtimeMs: number; size: number; text: Str | null } | null => {
  let fd: number
  try { fd = openSync(p, 'r') } catch { return null }
  try {
    const st = fstatSync(fd)
    if (st.size > max) return { mtimeMs: st.mtimeMs, size: st.size, text: null }
    const buf = st.size <= SCRATCH.length ? SCRATCH : Buffer.allocUnsafe(st.size)
    let done = 0
    while (done < st.size) {
      const n = readSync(fd, buf, done, st.size - done, done)
      if (n <= 0) break
      done += n
    }
    return { mtimeMs: st.mtimeMs, size: st.size, text: stripBom(buf.toString('utf8', 0, done)) }
  } catch { return null } finally { closeSync(fd) }
}
const parseSha = (t: Str | null): Str | null => {
  const s = t?.trim() ?? ''
  return /^[0-9a-f]{64}$/.test(s) ? s : null
}
const parseObj = (t: Str | null): Record<Str, unknown> | null => {
  if (t === null) return null
  try {
    const x: unknown = JSON.parse(t)
    return typeof x === 'object' && x !== null ? (x as Record<Str, unknown>) : null
  } catch { return null }
}

export function summarizeArtifact(dir: Str, name: Str, entries?: ReadonlySet<Str>, baseDir = resolve(dir)): ArtifactSummary {
  const p = join(dir, name), sp = `${p}.sha256`, key = `${baseDir}\u0000${name}`
  const ss = entries === undefined || entries.has(`${name}.sha256`) ? statSync(sp, { throwIfNoEntry: false }) : undefined
  const shaPresent = ss !== undefined
  const hit = cache.get(key)
  if (hit !== undefined && hit.shaPresent === shaPresent && (!shaPresent || (hit.shaMtimeMs === ss.mtimeMs && hit.shaSize === ss.size))) {
    const js = statSync(p, { throwIfNoEntry: false })
    if (js !== undefined && hit.mtimeMs === js.mtimeMs && hit.size === js.size) return hit.summary
  }
  const jf = readTextBounded(p, MAX_B), shaText = shaPresent ? readSmall(sp) : null
  const d = jf !== null ? parseObj(jf.text) : null, bytes = jf?.size ?? 0
  const strOne = (ps: readonly Str[][]) => {
    for (const pt of ps) {
      const v = strAt(d, pt)
      if (v !== null) return v
    }
    return null
  }
  const flag = typeof d?.['passed'] === 'boolean' ? d['passed'] : typeof d?.['ok'] === 'boolean' ? d['ok'] : typeof d?.['expectation_met'] === 'boolean' ? d['expectation_met'] : undefined
  const summary: ArtifactSummary = {
    name, kind: artifactKind(name), generated_at: strAt(d, ['generated_at']),
    conclusion: strAt(d, ['conclusion']) ?? (typeof flag === 'boolean' ? (flag ? 'passed' : 'failed') : null) ?? strOne([['judged', 'state'], ['render', 'status'], ['render', 'state']]),
    subject: strOne([['candidate', 'package'], ['subject', 'name'], ['sample', 'kind']]),
    sha256: shaText !== null ? parseSha(shaText) : null, bytes,
  }
  if (cache.size >= 4096) cache.clear()
  cache.set(key, { mtimeMs: jf?.mtimeMs ?? -1, size: bytes, shaPresent, shaMtimeMs: ss?.mtimeMs ?? -1, shaSize: ss?.size ?? -1, summary })
  return summary
}

export function listArtifacts(dir: Str): ArtifactSummary[] {
  const ds = statSync(dir, { throwIfNoEntry: false })
  if (ds === undefined) return []
  const baseDir = resolve(dir)
  let dc = dirCache.get(baseDir)
  if (dc === undefined || dc.mtimeMs !== ds.mtimeMs) {
    const list = readdirSync(dir), shaSet = new Set<Str>(), names: Str[] = []
    for (const n of list) {
      if (n.endsWith('.json')) names.push(n)
      else if (n.endsWith('.sha256')) shaSet.add(n)
    }
    names.sort().reverse()
    if (names.length > 500) names.length = 500
    if (dirCache.size >= 64) dirCache.clear()
    dirCache.set(baseDir, dc = { mtimeMs: ds.mtimeMs, names, shaSet })
  }
  return dc.names.map((n) => summarizeArtifact(dir, n, dc.shaSet, baseDir))
}

export function resolveArtifact(dir: Str, name: Str): Str | null {
  const path = join(dir, name)
  try {
    if (!existsSync(path) || statSync(path).size > MAX_B) return null
    const real = realpathSync(path), rel = relative(realpathSync(dir), real)
    return rel === '' || rel.startsWith('..') || isAbsolute(rel) ? null : real
  } catch { return null }
}

function strAt(val: Record<Str, unknown> | null, path: readonly Str[]): Str | null {
  let c: unknown = val
  for (const k of path) {
    if (typeof c !== 'object' || c === null) return null
    c = (c as Record<Str, unknown>)[k]
  }
  return typeof c === 'string' && c !== '' ? c : null
}

const portOf = (srv: Server | null, fb: number): number => {
  const a = srv?.address()
  return typeof a === 'object' && a !== null ? a.port : fb
}

export function createPanelServer(opts: ServeOptions): PanelServer {
  const token = randomBytes(18).toString('base64url')
  let srv: Server | null = null
  const ctx: Ctx = {
    resultsDir: opts.resultsDir, token, allowExecute: opts.allowExecute === true, locale: opts.locale ?? 'zh',
    boundHost: opts.host ?? '127.0.0.1', allowHosts: opts.allowHosts ?? [],
    port: () => portOf(srv, opts.port ?? 0),
    audit: opts.audit == null ? null : reusableScan(opts.audit, AUDIT_REUSE_MS),
  }
  srv = createServer((req, res) => {
    handle(req, res, ctx).catch((e: unknown) => {
      if (res.headersSent) res.end()
      else errJson(res, 500, e instanceof Error ? e.message : String(e))
    })
  })
  return { server: srv, token, url: '', port: opts.port ?? 0 }
}

export function panelAuthority(host: Str | undefined, allowHosts: readonly Str[] | undefined, port: number): Str {
  const b = host ?? '127.0.0.1', wild = b === '0.0.0.0' || b === '::' || b === '[::]', first = allowHosts?.[0] ?? null
  const hasP = (v: Str): boolean => /^\[[^\]]+\]:\d+$/.test(v) || /^[^:]+:\d+$/.test(v)
  const c = wild ? (first ?? '127.0.0.1') : first !== null && hasP(first) ? first : b
  return hasP(c) ? c : `${c.includes(':') ? `[${c}]` : c}:${port}`
}

export async function startPanel(opts: ServeOptions): Promise<PanelServer> {
  const p = createPanelServer(opts)
  await new Promise<void>((ok, fail) => {
    p.server.once('error', fail)
    p.server.listen(opts.port ?? 0, opts.host ?? '127.0.0.1', () => ok())
  })
  const port = portOf(p.server, 0)
  return { ...p, port, url: `http://${panelAuthority(opts.host, opts.allowHosts, port)}/?token=${p.token}` }
}

const errJson = (res: ServerResponse, status: number, error: Str | null, hdrs: Record<Str, Str> = {}): void => sendJson(res, status, { error }, hdrs)

async function handle(req: IncomingMessage, res: ServerResponse, ctx: Ctx): Promise<void> {
  const { resultsDir, allowExecute, audit, locale, token } = ctx, url = new URL(req.url ?? '/', 'http://127.0.0.1'), hv = judgeHost({ host: req.headers.host, boundHost: ctx.boundHost, port: ctx.port(), allowHosts: ctx.allowHosts })
  if (!hv.ok) return errJson(res, 421, hv.reason)
  const origin = req.headers.origin
  if (typeof origin === 'string' && origin !== '' && !/^http:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(origin)) return errJson(res, 403, 'cross-origin refused')
  if (!sameToken(url.searchParams.get('token') ?? readCookie(req.headers.cookie, COOKIE), token)) return errJson(res, 401, 'invalid token')
  if (req.method === 'POST') return errJson(res, allowExecute ? 501 : 403, allowExecute ? 'not implemented; use probe --execute' : 'read-only; pass --allow-execute')
  if (req.method !== 'GET') return errJson(res, 405, `method ${req.method ?? '?'} not allowed`)

  const p = url.pathname
  if (p === '/' || p === '/index.html') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:; script-src 'unsafe-inline'; connect-src 'self'", 'cache-control': 'no-store', 'set-cookie': `${COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/` })
    return void res.end(renderPanelHtml(locale))
  }
  if (p === '/api/health') return sendJson(res, 200, { ok: true, readOnly: !allowExecute, resultsDir, audit: audit !== null })
  if (p === '/api/artifacts') {
    const artifacts = listArtifacts(resultsDir), byKind: Record<Str, number> = {}
    for (const x of artifacts) byKind[x.kind] = (byKind[x.kind] ?? 0) + 1
    return sendJson(res, 200, { resultsDir, readOnly: !allowExecute, count: artifacts.length, byKind, artifacts })
  }
  if (p === '/api/artifact') {
    const name = url.searchParams.get('name') ?? ''
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]*\.json$/.test(name) || name.includes('..')) return errJson(res, 400, 'plain *.json file name required')
    const path = resolveArtifact(resultsDir, name)
    if (path === null) return errJson(res, 404, 'artifact not found')
    try { return sendJson(res, 200, { name, sha256: parseSha(readSmall(`${path}.sha256`)), payload: JSON.parse(readTextBounded(path, MAX_B)?.text ?? '') as unknown }) } catch { return errJson(res, 422, 'artifact is not valid JSON') }
  }
  if (p === '/api/summary' || p === '/api/audit') {
    if (audit === null) return errJson(res, 501, 'disabled (--no-audit)')
    const isSum = p === '/api/summary', t0 = Date.now(), { snapshot, reused, age_ms } = await audit(), ms = Date.now() - t0
    if (!snapshot.ok) return errJson(res, 409, snapshot.message, { 'x-triage-audit-ms': String(ms), 'x-triage-audit-reused': '0' })
    const env = typeof snapshot.payload['env'] === 'object' && snapshot.payload['env'] !== null ? (snapshot.payload['env'] as Record<Str, unknown>) : null
    const body = isSum ? { summary: snapshot.summary, env: { dsh: strAt(env, ['dsh']), profile: strAt(env, ['profile']), platform: strAt(env, ['platform']), arch: strAt(env, ['arch']) }, ms, reused, age_ms } : snapshot.payload
    return sendJson(res, 200, body, { 'x-triage-audit-ms': String(ms), 'x-triage-audit-reused': reused ? '1' : '0', ...(isSum ? {} : { 'x-triage-audit-age-ms': String(age_ms) }) })
  }
  return errJson(res, 404, `no route ${p}`)
}

function reusableScan(run: () => Promise<AuditSnapshot>, ttlMs: number): () => Promise<ScanOutcome> {
  let cached: { at: number; snapshot: AuditSnapshot } | null = null, inFlight: Promise<AuditSnapshot> | null = null
  return async () => {
    const now = Date.now()
    if (cached !== null && now - cached.at <= ttlMs) return { snapshot: cached.snapshot, reused: true, age_ms: now - cached.at }
    if (inFlight !== null) return { snapshot: await inFlight, reused: false, age_ms: 0 }
    inFlight = run()
    try {
      const snapshot = await inFlight
      if (snapshot.ok) cached = { at: Date.now(), snapshot }
      return { snapshot, reused: false, age_ms: 0 }
    } finally { inFlight = null }
  }
}

const sameToken = (a: Str | null, b: Str): boolean => a !== null && Buffer.byteLength(a) === Buffer.byteLength(b) && timingSafeEqual(Buffer.from(a), Buffer.from(b))
const readCookie = (h: Str | undefined, n: Str): Str | null => {
  if (h === undefined) return null
  for (const p of h.split(';')) {
    const [k, ...r] = p.trim().split('=')
    if (k === n) return r.join('=') || null
  }
  return null
}

const S = (v: unknown) => String(v)
const elH = (t: Str, a: Str, b: unknown = '') => `<${t}${a ? ` ${a}` : ''}>${S(b)}</${t}>`
const btn = (id: Str, lbl: unknown, ex = '') => elH('button', `id="${id}"${ex ? ` ${ex}` : ''}`, lbl)
const spn = (c: Str, id = '', txt: unknown = '') => elH('span', `class="${c}"${id ? ` id="${id}"` : ''}`, txt)

export function renderPanelHtml(locale: 'en' | 'zh'): Str {
  const c = panelCopy(locale), cj = JSON.stringify(c).replace(/</g, '\\u003c')
  const dv = '--b:#151516;--f:#e8e8e8;--m:#8d9096;--l:#2b2b2c;--s:#1e1e1f;--o:#4fbf8b;--w:#d3a04a;--d:#e07a72'
  const sec = (t: unknown, r: Str, id: Str) => `<section><div class="r"><h2>${S(t)}</h2>${r}</div><div class="box" id="${id}"></div></section>`
  const css = `:root{--b:#fcfcfc;--f:#1b1b1b;--m:#6f7278;--l:#e4e4e4;--s:#f3f3f3;--o:#0f7a52;--w:#95591a;--d:#b42318}@media(prefers-color-scheme:dark){:root[data-theme=auto]{${dv}}}:root[data-theme=dark]{${dv}}*{box-sizing:border-box}body{margin:0;font:14px/1.5 system-ui}body,button,input,select,header.r,#drawer{background:var(--b);color:var(--f)}h1,h2,h3,pre{margin:0}code,pre,.m,input,select{font-family:monospace}.box,pre,button,input,select{border:1px solid var(--l);border-radius:4px}button,input,select{font:inherit;padding:3px 8px}button,th[data-sort],tbody tr{cursor:pointer}.g{flex:1}.h{color:var(--m)}.r,.row,main,#drawer{display:flex}.h,th,td,pre,.toast{font-size:12px}.row,th,td,header.r{border-bottom:1px solid var(--l)}.r{align-items:center;flex-wrap:wrap;gap:8px}header.r{position:sticky;top:0;padding:8px 18px}.p,[aria-pressed="true"]{background:var(--f);color:var(--b)}main{max-width:1020px;margin:0 auto;padding:18px;flex-direction:column;gap:16px}.row{gap:10px;padding:7px 10px}.row:last-child,tr:last-child td{border-bottom:0}.ok{color:var(--o)}.warn{color:var(--w)}.bad{color:var(--d)}table{width:100%;border-collapse:collapse}th,td{text-align:left;padding:6px 8px}tbody tr:hover td{background:var(--s)}pre{padding:10px;overflow:auto;max-height:60vh;white-space:pre-wrap}#drawer{position:fixed;top:0;right:0;height:100%;width:min(520px,100vw);z-index:40;flex-direction:column;gap:8px;padding:14px;border-left:1px solid var(--l)}#drawer[hidden],#scrim[hidden]{display:none}#scrim{position:fixed;inset:0;z-index:30;background:#0003}.toast{position:fixed;left:18px;bottom:14px;padding:4px 10px;background:var(--f);color:var(--b);opacity:0}.toast.on{opacity:1}body[data-view=advanced] .only-simple,body[data-view=simple] :is(.only-advanced,#counts,nav,#tab-evidence,#tab-raw){display:none!important}`
  const ths = [['name', c.nm], ['kind', c.kd], ['subject', c.sb], ['conclusion', c.cn], ['generated_at', c.at]].map(([k, l]) => `<th data-sort="${k}">${S(l)}<span class="arrow"></span></th>`).join('')
  return `<!doctype html><html lang="${locale}" data-theme="auto"><head><meta charset="utf-8"><title>${S(c.t)}</title><style>${css}</style></head><body data-view="simple"><header class="r"><b>${S(c.br)}</b>${spn('h m', 'pd', 'dsh …')}${spn('h m', 'pp', 'profile …')}${spn('h', 'pm', c.ro)}${spn('g')}${btn('view-simple', c.vs, 'aria-pressed="true"')}${btn('view-advanced', c.va, 'aria-pressed="false"')}${btn('theme', (c.th as Record<string, string>)['auto'])}${btn('refresh', c.rf, 'class="p"')}</header><main><section id="hero" aria-live="polite"><div class="r"><h1 id="hl">${S(c.ld)}</h1>${spn('g')}<span class="only-simple"><b id="fv">—</b> <span id="fu">${S(c.fo)}</span></span></div><p class="h" id="sub"></p><div class="r" id="hero-actions"></div><div class="r" id="counts"></div></section>${sec(c.is, `${spn('h', 'ic')}${spn('g')}${btn('im', c.sa, 'hidden')}`, 'issues')}${sec(c.nx, `${spn('g')}${btn('cr', c.cp)}`, 'next')}<nav class="r" role="tablist"><button role="tab" data-tab="evidence" aria-selected="false">${S(c.ev)} ${spn('h', 'ec')}</button><button role="tab" data-tab="raw" aria-selected="false">${S(c.rw)}</button>${spn('g')}${spn('h', 'kh')}</nav><section id="tab-evidence" hidden><div class="r"><input id="search" type="search" placeholder="${S(c.sp)}"><select id="kind"><option value="">${S(c.ak)}</option></select><select id="conclusion"><option value="">${S(c.ac)}</option></select>${spn('g')}${spn('h', 'es')}</div><div class="box"><table><thead><tr>${ths}<th>${S(c.hs)}</th></tr></thead><tbody id="rows"></tbody></table></div></section><section id="tab-raw" hidden><pre id="raw">…</pre></section></main><aside id="drawer" hidden aria-hidden="true" tabindex="-1"><div class="r"><h3 id="dt" class="g"></h3>${btn('dc', c.cl)}</div><div class="r" id="da"></div><pre id="drawer-body" class="g"></pre></aside><div id="scrim" hidden></div><div class="toast" id="toast"></div><script>
const COPY = ${cj};
const esc=v=>String(v??'').replace(/[&<>"']/g,k=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[k])),D=document,$=i=>D.getElementById(i),qa=s=>D.querySelectorAll(s),sa=(e,k,v)=>e.setAttribute(k,v),ap=(e,k,v)=>sa(e,'aria-'+k,String(v)),ga=(e,k)=>e.getAttribute(k),tx=(i,v)=>($(i).textContent=v),ht=(i,v)=>($(i).innerHTML=v),hd=(i,v)=>($(i).hidden=v),N=n=>typeof n==='number'?n.toLocaleString():'—',el=(t,b,c='',a='')=>'<'+t+(c?' class="'+c+'"':'')+(a?' '+a:'')+'>'+b+'</'+t+'>',sp=(b,c='',a='')=>el('span',b,c,a),dv=(b,c='',a='')=>el('div',b,c,a),td=(b,c='')=>el('td',b,c),M=(a,f)=>a.map(f).join(''),cpB=(v,t,c='')=>el('button',esc(t),c,'data-copy="'+esc(v)+'"'),emp=t=>dv(esc(t),'h','style="padding:10px"'),ls=(k,v)=>{try{return v===undefined?localStorage.getItem(k):localStorage.setItem(k,v)}catch{}},fm=(s,m)=>{for(const k in m)s=s.replace('{'+k+'}',String(m[k]));return s;},er=(i,r,d,e,k='fl')=>tx(i,COPY[k]+': '+(e||d.error||r.status)),on=(i,f,ev='click')=>$(i).addEventListener(ev,f),sh=(i,v)=>{hd(i,!v);ap($(i),'hidden',!v);},J=x=>JSON.stringify(x,null,2),T={go:'ok',passed:'ok',rendered:'ok',blocked:'bad',failed:'bad',blank:'bad',risky:'warn',unknown:'h'},KT={denied:'bad',collision:'bad',duplicate:'warn',unknown:'h',unreadable:'bad'},EV='evidence',RW='raw',SM='simple',AV='advanced',DN='data-n',DF='data-f',DS='data-sort',DR='drawer',DB='drawer-body',TH=['auto','light','dark'],TV='triage-view',TT='triage-theme',DT='data-theme',KD='kind',CN='conclusion',SR='search',st={s:null,e:{},ms:null,v:SM,a:[],f:null,all:false,q:'',k:'',c:'',sort:{k:'generated_at',d:'desc'},el:false,rl:false,dn:null};
let tm=null;
const toast=t=>{tx('toast',t);$('toast').classList.add('on');clearTimeout(tm);tm=setTimeout(()=>$('toast').classList.remove('on'),1500);};
async function cp(t){try{await navigator.clipboard.writeText(t);return true;}catch{const a=Object.assign(D.createElement('textarea'),{value:t});a.style.cssText='position:fixed;opacity:0';D.body.appendChild(a);a.select();let ok=false;try{ok=D.execCommand('copy');}catch{}a.remove();return ok;}}
async function req(u){try{const r=await fetch(u);let d={};try{d=await r.json();}catch{}return{r,d,err:null};}catch(e){return{r:null,d:{},err:e.message};}}
D.addEventListener('click',async e=>{const t=e.target,c=t.closest('[data-copy]');if(c)toast((await cp(ga(c,'data-copy')))?COPY.cd:COPY.cf);const f=t.closest('['+DF+']');if(f){const k=ga(f,DF);st.f=st.f===k?null:k;if(st.s)rs();return;}const r=t.closest('tr['+DN+']');if(r)od(ga(r,DN));});
const setT=v=>{const n=TH.includes(v)?v:'auto';sa(D.documentElement,DT,n);tx('theme',COPY.th[n]||n);ls(TT,n);},cycT=()=>setT(TH[(TH.indexOf(ga(D.documentElement,DT)||'auto')+1)%3]);
setT(ls(TT)||'auto');
const envL=()=>{const p=[],s=st.s,e=st.e;if(e.dsh)p.push('dsh '+e.dsh);if(e.profile)p.push('profile '+e.profile);if(e.platform)p.push(e.platform+'/'+(e.arch||'?'));if(st.ms!==null)p.push(fm(COPY.ck,{ms:st.ms}));if(s?.counts?.rows>s?.counts?.judged)p.push(fm(st.v===SM?COPY.us:COPY.uj,{n:N(s.counts.rows-s.counts.judged)}));return p.join(' · ');};
const ch=(l,v,t,f)=>f===null?sp(el('b',esc(N(v)))+' '+esc(l),'h '+t):el('button',esc(N(v)+' '+l),t,DF+'="'+esc(f)+'" aria-pressed="'+String(st.f===f)+'"');
function rs(){
  const s=st.s,c=s.counts,[fv,fu]=s.tone==='broken'?[c.denied+c.collisions,COPY.fb]:s.tone==='attention'?[c.unknown+c.duplicateCopies+c.errors,COPY.fp]:[0,COPY.fo],fix=(s.issues||[]).find(i=>i.fix),steps=s.next.filter(x=>x.command!=='dsh-triage serve'),K=(k,t)=>ch(COPY.ch[k],c[k],c[k]>0?t:'',k);
  tx('hl',st.v===SM?s.plain:s.headline);tx('fv',N(fv));tx('fu',fu);hd('cr',false);tx('sub',envL());
  ht('hero-actions',fix?cpB(fix.fix,COPY.afx,'p')+sp(sp(esc(fix.id),'m')+' · '+esc(COPY.afh),'h'):cpB(rt(),COPY.acp,'p')+sp(esc(COPY.ach),'h'));
  ht('pd','dsh '+el('b',esc(st.e.dsh||COPY.uv)));ht('pp','profile '+el('b',esc(st.e.profile||COPY.uv)));
  ht('counts',ch(COPY.ch.rows,c.rows,'',null)+ch(COPY.ch.judged,c.judged,'',null)+K('go','ok')+K('denied','bad')+K('unknown','warn')+K('collisions','bad'));
  ri();ht('next',steps.length?M(steps,x=>dv(sp(esc(x.label),'h','style="min-width:110px"')+el('code',esc(x.command),'g')+cpB(x.command,COPY.cp),'row')):emp(COPY.nn));
}
const E=(i,m,k='fl')=>tx(i,COPY[k]+': '+m);
function ri(){const s=st.s,f=st.f,ks=f==='duplicate'?['duplicate','unreadable']:[f],all=!s?[]:f===null?s.issues:s.issues.filter(i=>ks.includes(i.kind)),fl=f!==null,ls=fl||st.all?all:all.slice(0,12),tot=fl?all.length:all.length+(s.more||0);tx('ic',tot?String(tot):'');hd('im',fl||st.all||all.length<=12);ht('issues',ls.length?M(ls,i=>dv(sp(esc(COPY.kl[i.kind]||i.kind),'box '+(KT[i.kind]||'h'),'style="padding:0 5px"')+dv(el('b',esc(i.id),'m')+dv(esc(i.plain),'h only-'+SM)+dv(esc(i.line),'h only-'+AV),'g')+(i.fix?cpB(i.fix,COPY.cp):''),'row'))+(fl||!(s.more>0)?'':emp(fm(COPY.mr,{n:s.more}))):emp(fl?COPY.nf:COPY.ni));}
function rt(){const s=st.s;if(!s)return'';const c=s.counts,l=[envL(),COPY.rt+' '+s.headline,'  '+M(['rows','judged','go','denied','unknown','collisions'],(k,i)=>(i?' · ':'')+COPY.ch[k]+' '+N(c[k]))];if(c.rows>c.judged)l.push('  '+fm(COPY.uj,{n:N(c.rows-c.judged)}));for(const i of s.issues)l.push('  '+i.id+' — '+i.line+(i.fix?'  ['+i.fix+']':''));for(const x of s.next)l.push('  '+x.command+'   '+x.label);return l.join('\\n');}
function rst(msg){st.s=null;tx('hl',msg);for(const i of['sub','fv','fu','ic'])tx(i,'');for(const i of['hero-actions','counts'])ht(i,'');hd('im',true);hd('cr',true);ht('next',emp(COPY.nn));}
async function lsd(){const{r,d,err}=await req('/api/summary');if(!r)return rst(COPY.fl+': '+err);if(r.status===501)return rst(COPY.of),ht('issues',emp(COPY.oi)),tx('pm',COPY.ro);if(!r.ok)return rst(COPY.fl+': '+(d.error||r.status)),ht('issues',emp(COPY.fl));st.s=d.summary;st.e=d.env||{};st.ms=typeof d.ms==='number'?d.ms:null;rs();}
function fl(){const k={},c={};for(const x of st.a){k[x.kind]=(k[x.kind]||0)+1;c[x.conclusion??'∅']=(c[x.conclusion??'∅']||0)+1;}const set=(i,all,m,lbl,v)=>{ht(i,el('option',esc(all),'','value=""')+M(Object.keys(m).sort(),x=>el('option',esc((lbl&&lbl[x])||x)+' ('+m[x]+')','','value="'+esc(x)+'"')));$(i).value=v;};set(KD,COPY.ak,k,null,st.k);set(CN,COPY.ac,c,COPY.cc,st.c);}
function rr(){const q=st.q.trim().toLowerCase(),dir=st.sort.d==='asc'?1:-1,k=st.sort.k,S=v=>String(v??''),cc=c=>c==null?COPY.np:(COPY.cc[c]||c),shw=n=>fm(COPY.sh,{shown:n,total:st.a.length}),rows=st.a.filter(x=>(!st.k||x.kind===st.k)&&(!st.c||(x.conclusion??'∅')===st.c)&&(!q||(x.name+' '+x.kind+' '+S(x.subject)+' '+(x.conclusion||'∅')).toLowerCase().includes(q))).sort((a,b)=>{const av=S(a[k]),bv=S(b[k]);return av===bv?(a.name<b.name?-1:1):(av<bv?-dir:dir);});tx('es',st.a.length?shw(rows.length):'');ht('rows',rows.length?M(rows,x=>el('tr',td(esc(x.name),'m')+td(esc(x.kind))+td(esc(S(x.subject)))+td(sp(esc(cc(x.conclusion)),T[x.conclusion]||'h'))+td(esc(S(x.generated_at).replace('T',' ').replace(/(\\.\\d+)?Z?$/,'')),'m')+td(esc(S(x.sha256).slice(0,12)),'m'),'','tabindex="0" '+DN+'="'+esc(x.name)+'"')):el('tr',el('td',emp(st.a.length?shw(0):COPY.nn),'','colspan="6"')));for(const th of qa('th['+DS+']')){const a=th.querySelector('.arrow');if(a)a.textContent=ga(th,DS)===k?(st.sort.d==='asc'?'▲':'▼'):'';}}
async function le(f){if(st.el&&!f)return;const{d}=await req('/api/artifacts');st.a=d.artifacts||[];st.el=true;tx('pm',d.readOnly?COPY.ro:COPY.ae);tx('ec',String(d.count??st.a.length));fl();rr();}
async function od(n){st.dn=n;tx('dt',n);tx(DB,COPY.pk);ht('da','');sh(DR,true);hd('scrim',false);$(DR).focus();const{r,d,err}=await req('/api/artifact?name='+encodeURIComponent(n));if(!r||!r.ok)return E(DB,err||d.error||r.status,'af');const sha=d.sha256||'',p=d.payload??null,txt=p==null?(d.error||COPY.np):J(p);ht('da',cpB(n,COPY.cnm)+(sha?cpB(sha,COPY.hs):'')+(p==null?'':cpB(txt,COPY.rw)));tx(DB,txt);}
const cd=()=>{st.dn=null;sh(DR,false);hd('scrim',true);},adv=t=>{sv(AV);tb(t);};
async function lr(){const{r,d,err}=await req('/api/audit');if(!r||!r.ok)return E(RW,err||d.error||r.status);tx(RW,J(d));st.rl=true;}
function tb(n,uh){for(const b of qa('nav button'))ap(b,'selected',b.dataset.tab===n);hd('tab-'+EV,n!==EV);hd('tab-'+RW,n!==RW);if(n===EV&&!st.el)le(false);if(n===RW&&!st.rl)lr();if(uh!==false&&location.hash!=='#'+n)history.replaceState(null,'','#'+n);}
function sv(v){st.v=v;sa(D.body,'data-view',v);for(const x of[SM,AV])ap($('view-'+x),'pressed',v===x);ls(TV,v);if(st.s)rs();if(v===AV){if($('tab-'+EV).hidden&&$('tab-'+RW).hidden)tb(EV,false);else if(!st.el)le(false);}}
D.addEventListener('keydown',e=>{const ae=D.activeElement,ty=/^(INPUT|SELECT|TEXTAREA)$/.test(ae.tagName),k=e.key.toLowerCase();if(e.key==='Escape')return st.dn!==null?cd():ty?ae.blur():0;if(ty)return e.key==='Enter'&&ae.id===SR&&rr();if(k==='/')e.preventDefault(),adv(EV),$(SR).focus();else if(k==='r')ref();else if(k==='l')cycT();else if(k==='?')toast(COPY.kh);else if(k==='1'||k==='2')adv(k==='1'?EV:RW);else if(e.key==='Enter'&&ae?.matches?.('tr['+DN+']'))od(ga(ae,DN));});
for(const[i,fn]of[['view-'+SM,()=>sv(SM)],['view-'+AV,()=>sv(AV)],['theme',cycT],['refresh',()=>ref()],['dc',cd],['scrim',cd],['im',()=>{st.f=null;st.all=true;ri();}],['cr',async()=>toast((await cp(rt()))?COPY.cd:COPY.cf)]])on(i,fn);
for(const[k,i,ev]of[['q',SR,'input'],['k',KD,'change'],['c',CN,'change']])on(i,()=>{st[k]=$(i).value;rr();},ev);
for(const th of qa('th['+DS+']'))th.onclick=()=>{const k=ga(th,DS);st.sort={k,d:st.sort.k===k&&st.sort.d==='asc'?'desc':st.sort.k===k?'asc':k==='generated_at'?'desc':'asc'};rr();};
for(const b of qa('nav button'))b.onclick=()=>tb(b.dataset.tab);
const ref=()=>{lsd();if(st.el)le(true);if(st.rl)lr();};
tx('kh',COPY.kh);const s0=ls(TV);if(s0===AV||s0===SM)sv(s0);
for(const l of location.hash.replace(/^#/,'').split('&').map(p=>'#'+p)){if(l.startsWith('#theme='))setT(l.slice(7));else if(l.startsWith('#artifact=')){adv(EV);od(decodeURIComponent(l.slice(10)));}else if(l==='#'+AV||l==='#'+SM)sv(l.slice(1));else if(l==='#'+EV||l==='#'+RW)tb(l.slice(1));}
lsd();
</script></body></html>`
}

const pickCopy = (v: unknown, i: 0 | 1): unknown => (typeof v === 'string' ? v : Array.isArray(v) ? v[i] : Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, pickCopy(x, i)])))
const Z_UNJ = '未声明', Z_NO = '无', Z_ALL = '全部', Z_RD = '读取', Z_CP = '复制', UK = 'unknown', UNJ = 'unjudged', RD_E = 'read', NO_E = 'none', FL_E = 'failed', FL_Z = '失败', NW_Z = '异常'
const COPY_DATA = {
  t: ['Triage · evidence panel', '分诊台 · 证据面板'], br: ['Triage', '分诊台'], ro: [`${RD_E}-only`, '只读'], ae: ['actions', '可执行'],
  rf: ['Re-check', '重查'], ld: ['Reading', `${Z_RD}中`], is: ['Issues', '问题'], nx: ['Commands', '建议'],
  sa: ['All', Z_ALL], ev: ['Artifacts', '产物'], rw: 'JSON',
  nm: ['Artifact', '产物'], kd: ['Kind', '类型'], sb: ['Subject', '对象'], cn: ['Conclusion', '结论'], at: ['Time', '时间'], hs: 'sha256',
  ni: ['Clean.', `${Z_NO}${NW_Z}`], nf: ['No match.', `${Z_NO}匹配`], nn: ['None.', Z_NO],
  mr: ['{n} more (`audit --json`)', '另有 {n} 项'], cp: ['Copy', Z_CP], cd: ['Copied', `已${Z_CP}`], cf: ['Failed', FL_Z],
  of: ['--no-audit.', '--no-audit'], oi: [`not ${RD_E} (--no-audit)`, `未${Z_RD} (--no-audit)`],
  fl: [`${RD_E} ${FL_E}`, `${Z_RD}${FL_Z}`], uv: '?', uj: [`{n} ${UNJ}`, `{n} 项${Z_UNJ}区间`], us: [`{n} ${UNJ}`, `{n} ${Z_UNJ}`],
  sp: ['Search', '搜索'], ak: ['All kinds', `${Z_ALL}类型`], ac: ['All conclusions', `${Z_ALL}结论`],
  sh: '{shown}/{total}', pk: ['loading…', `${Z_RD}中…`], np: [NO_E, Z_NO], cl: ['Close', '关闭'],
  cnm: ['Name', '名称'], af: ['error', FL_Z], rt: ['Verdict', '结论'], kh: '/ · r · l · Esc',
  vs: ['Simple', '简单'], va: ['Detailed', '详细'],
  afx: ['Copy fix', `${Z_CP}修复`], afh: ['terminal', '终端执行'], acp: ['Copy result', `${Z_CP}结果`], ach: ['share', '反馈'],
  fb: ['broken', NW_Z], fp: ['check', '待定'], fo: ['issues', NW_Z], ck: ['checked in {ms} ms', '检查用时 {ms} 毫秒'],
  th: { auto: ['auto', '自动'], light: ['light', '浅色'], dark: ['dark', '深色'] },
  cc: { go: ['go', '正常'], passed: ['passed', '通过'], rendered: ['rendered', '正常'], blocked: ['blocked', '拦截'], failed: [FL_E, FL_Z], blank: ['blank', '白屏'], risky: ['risky', '风险'], unknown: [UK, '未明确'], '∅': [NO_E, Z_NO] },
  ch: { rows: ['rows', '总数'], judged: ['judged', '已查'], go: ['go', '正常'], denied: ['denied', NW_Z], unknown: [UK, '未明确'], collisions: ['collisions', '冲突'] },
  kl: { denied: ['denied', '不符'], collision: ['collision', '冲突'], duplicate: ['duplicate', '重复'], unknown: [UK, '未知'], unreadable: ['unreadable', '损坏'] },
} as const

type PanelCopy = { readonly th: Readonly<Record<string, string>> } & Readonly<Record<string, string | Readonly<Record<string, string>>>>
const panelCopy = (locale: 'en' | 'zh'): PanelCopy => pickCopy(COPY_DATA, locale === 'en' ? 0 : 1) as PanelCopy
