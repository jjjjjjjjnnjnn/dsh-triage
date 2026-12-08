/** Settings tab browser entry. */
window.__ModuleLoader__.load({
  id: 'dsh-triage',
  factory: (require) => {
  const NS = 'compat-triage', U = 'upgrade', inject = ['slots', 'locale', 'modules'], SUMMARY_URL = `/${NS}/summary`, UPGRADE_URL = `${SUMMARY_URL}?${U}=1`
  const CLIENT_MARKER_HEADER = 'x-dsh-triage-client', CLIENT_MARKER_VALUE = 'settings-tab', TAB_SLOT = 'settings.plugins.tab'
  const UKEY = { 'would-be-denied': 'would_be_denied', 'cannot-tell': 'cannot_tell', improved: 'improved', 'likely-fine': 'likely_fine' }
  let lastViews = null
  const R = '读取', N = '未', M = '声明', Z = '插件', J = '版本', DT = 'data-triage-', DU = 'data-upgrade-', DC = 'data-count-'
  const DICT = {
    tab: ['分诊台', 'Triage'],
    title: [`${Z}分诊台 · 本地兼容性诊断`, 'Triage · will this setup break?'],
    hint: ['由本地诊断引擎提供分析结果，与终端 CLI 输出同源。', 'Computed on host by same engine as CLI.'],
    counts: ['配置项 {rows} · 已分析 {judged} · 正常 {go} · 异常 {denied} · 未明确 {unknown}', 'rows {rows} · judged {judged} · fine {go} · will break {denied} · cannot tell {unknown}'],
    none: '—', issues: ['待处理问题', 'What needs you'], noIssues: [`${N}检测到兼容性异常或冲突。`, 'Nothing needs your hands.'],
    reason: ['原因', 'reason'], unknownSuffix: [`注：${N}${M}依赖区间的${Z}归入“未明确”，不盲目推定兼容。`, 'Rows with no range are "cannot tell".'],
    more: [`另有 {n} 项${N}显示。`, '{n} more not listed.'], next: ['下一步建议', 'Next step'],
    source: [`数据来自 ${SUMMARY_URL}。`, `Read from ${SUMMARY_URL}.`], reload: ['刷新', 'Refresh'], copy: ['复制', 'Copy'],
    copyFallback: ['复制不可用，请手动选中命令：', 'Copy unavailable — select:'], failed: [`${R}失败`, 'Read failed'],
    pending: ['正在加载诊断数据…', 'Reading host…'], unreachable: ['本地接口无响应，请检查服务状态。', 'Route did not answer — not "all good".'],
    noWeb: [`${N}启用 Web 模块，请在终端执行 \`dsh-triage status\`。`, 'This profile serves no web surface. Use `dsh-triage status` in terminal.'],
    empty: [`${N}检测到已安装${Z}，请检查主目录或 Profile 路径。`, 'Zero plugin rows — check --dsh-home / --profile.'],
    errorEmpty: ['诊断接口未返回 summary 数据。', 'Route returned no summary field.'],
    upgradeButton: ['升级预检', 'Upgrade check'], upgradeTitle: ['升级预检 · 目标 {version}', 'Upgrade check · target {version}'],
    upgradeHint: [`点击${R} npm next 标签；只判${M}层。`, 'Reads npm next; judges declarations only.'],
    upgradePending: [`正在${R} npm 并推演…`, 'Reading npm and judging target…'],
    upgradeOffline: [`${R} npm 失败（离线或不可用）——不显示分桶。`, 'The npm read failed (could not read); no buckets shown.'],
    upgradeMore: [`另有 {n} 个单元${N}列出。`, '{n} more units not listed.'],
    upgradeBoundary: [`只判${M}层；不是运行期实测，不改 profile。`, 'Declaration layer only; read-only.'],
    upgradeSource: [`数据来自 /${NS}/${U}。`, `Read from /${NS}/${U}.`], upgradeBack: ['返回现状', 'Back to status'],
    countColumns: [['诊断项', '数量', '说明'], ['Item', 'Count', 'Meaning']],
    issueColumns: [['#', Z, '结论', '修复'], ['#', 'Plugin', 'Conclusion', 'Fix']],
    nextColumns: [['操作项', '执行命令'], ['If you want', 'Run']],
    upgradeBucketColumns: [['桶', '数量', '意思'], ['Bucket', 'Count', 'Meaning']],
    countLabels: { rows: ['配置项总数', 'rows'], judged: ['已分析', 'judged'], go: ['正常', 'fine'], denied: ['存在异常', 'will break'], unknown: ['未明确', 'cannot tell'], collisions: ['标识冲突', 'collisions'], duplicates: [`多${J}重复`, 'duplicates'] },
    countMeanings: { rows: [`已${M}`, 'declared'], judged: ['已推演', 'judged'], go: [`${J}匹配`, 'admitted'], denied: [`${J}不符`, 'dropped at start-up'], unknown: [`${N}${M}区间`, 'not a pass'], collisions: ['ID 冲突', 'id conflict'], duplicates: [`多${J}`, 'installed twice'] },
    upgradeBucketLabels: { 'would-be-denied': ['会被拒', 'will be denied'], 'cannot-tell': ['判不了', 'cannot tell'], improved: ['会变好', 'improved'], 'likely-fine': ['像没事', 'likely fine'] },
    upgradeBucketMeanings: { 'would-be-denied': [`目标${J}拒绝`, 'target denies'], 'cannot-tell': [`${M}不足`, 'insufficient declaration'], improved: ['现拒目标放行', 'denied now, admitted at target'], 'likely-fine': [`${M}不冲突`, 'no declaration conflict'] },
  }
const pickD = (i) => (function p(v) { return typeof v === 'string' ? v : Array.isArray(v) ? v[i] : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, p(x)])) })(DICT)
const zh = pickD(0), en = pickD(1), fill = (t, v) => String(t).replace(/\{(\w+)\}/g, (_, k) => (k in v ? String(v[k]) : '?'))
const mark = (p, r) => { try { if (typeof window === 'object' && window) window.__dshTriage = r ? p : { ...(window.__dshTriage || {}), ...p } } catch {} }
function copyText(t, cb) {
  const done = (ok, error = null) => {
    mark({ clipboard: { ok, error } }, false)
    try { cb?.({ ok, error }) } catch {}
  }
  try {
    if (typeof navigator === 'object' && navigator?.clipboard) navigator.clipboard.writeText(String(t)).then(() => done(true), (e) => done(false, String(e?.message || e)))
    else done(false, 'navigator.clipboard is unavailable')
  } catch (e) { done(false, String(e?.message || e)) }
}
function makeViews(rt) {
  const { jsx, jsxs } = rt, el = (t, c, p) => (Array.isArray(c) ? jsxs : jsx)(t, { ...p, children: c }), P = (c, a) => el('p', c, a), S = (c, a) => el('span', c, a), St = String, U = 'upgrade'
  const btn = (l, onClick, a) => jsx('button', { type: 'button', ...a, onClick, children: l })
  const CE = { padding: '4px 10px 4px 0', textAlign: 'left', verticalAlign: 'top' }, BL = { display: 'block' }, SB = { ...BL, opacity: 0.75, fontSize: '0.9em' }, HD = { ...CE, fontWeight: 600, whiteSpace: 'nowrap', borderBottom: '1px solid rgba(127,127,127,0.35)' }
  const tbl = (hs, rs, a) => el('table', [
    el('thead', el('tr', hs.map((l, c) => el('th', St(l), { 'data-col': St(c), style: HD })))),
    el('tbody', rs.map((cs, i) => el('tr', cs.map((v, c) => el('td', v, { 'data-col': St(c), style: CE })), { 'data-row': St(i) }))),
  ], { ...a, style: { borderCollapse: 'collapse', margin: '4px 0 10px', width: '100%' } })
  const wrap = (tab, kids, ex) => el('div', kids, { [`${DT}tab`]: tab, ...ex })
  const countsTbl = (cnt, c) => tbl(
    c.countColumns,
    ['rows', 'judged', 'go', 'denied', 'unknown', 'collisions', 'duplicates']
      .map((k) => [k, cnt[k === 'duplicates' ? 'duplicateCopies' : k]])
      .filter(([k, v]) => typeof v === 'number' && ((k !== 'collisions' && k !== 'duplicates') || v > 0))
      .map(([k, v]) => [S(c.countLabels[k], { [`${DC}label`]: k }), el('strong', St(v), { [`${DC}value`]: k }), S(c.countMeanings[k], { [`${DC}meaning`]: k })]),
    { [`${DT}counts`]: '1' },
  )
  const issuesTbl = (list, c, fb) => {
    const st = fb?.state, onCp = typeof fb?.onCopy === 'function' ? fb.onCopy : null
    return tbl(c.issueColumns, list.map((iss, i) => {
      const fc = [], id = St(iss.id)
      if (typeof iss.fix === 'string' && iss.fix) {
        fc.push(btn(c.copy, () => (onCp ? onCp(id, iss.fix) : copyText(iss.fix)), { 'data-copy-fix': id, style: { whiteSpace: 'nowrap' } }))
        if (st?.id === id && st.ok === false) fc.push(S([S(c.copyFallback, { style: BL }), el('code', St(iss.fix), { style: { userSelect: 'all' } })], { 'data-copy-fallback': id, style: { ...SB, opacity: 0.85, marginTop: '4px' } }))
      } else fc.push(c.none)
      return [St(i + 1), el('code', id), S([S(St(iss.plain)), iss.line ? S(`${c.reason}: ${iss.line}`, { style: SB }) : null].filter(Boolean), { 'data-issue-kind': St(iss.kind) }), fc.length === 1 ? fc[0] : fc]
    }), { [`${DT}issues`]: St(list.length) })
  }
  const summaryView = (s, c, onRef, onUpg, fb) => {
    const cnt = s?.counts ?? null, iss = Array.isArray(s?.issues) ? s.issues.slice(0, 3) : []
    const kids = [el('h3', c.title), P(c.hint), P(el('strong', St(s?.plain || s?.headline || '')), { [`${DT}tone`]: St(s?.tone || 'unknown') })]
    if (cnt) kids.push(countsTbl(cnt, c), ...(cnt.rows === 0 ? [P(c.empty)] : []))
    if (!iss.length) kids.push(P(c.noIssues))
    else kids.push(el('h4', c.issues), issuesTbl(iss, c, fb), ...(s.more > 0 ? [P(fill(c.more, { n: s.more }))] : []))
    if (cnt?.unknown > 0) kids.push(P(c.unknownSuffix))
    if (Array.isArray(s?.next) && s.next.length) kids.push(el('h4', c.next), tbl(c.nextColumns, s.next.map((x) => [St(x.label), el('code', St(x.command))])))
    kids.push(P(c.source), btn(c.upgradeButton, onUpg, { [`${DT}action`]: U }), btn(c.reload, onRef))
    return wrap('summary', kids)
  }
  const msgView = (tab, c, msg, r, onBtn, btnLbl, kind) => wrap(tab, [
    el('h3', kind === 'err' ? c.title : c.upgradeButton), P(kind === 'err' ? c.hint : c.upgradeHint), P(msg),
    ...(r?.detail ? [P(`${c.failed}: ${St(r.detail)}`)] : []), btn(btnLbl, onBtn),
  ], { [`${DT}kind`]: St(kind === 'err' ? (r ? r.kind : 'pending') : (r?.kind || kind)) })
  const failureView = (r, c, onRef) => {
    const k = r ? r.kind : 'pending'
    return msgView('error', c, k === 'route-missing' ? c.noWeb : k === 'no-summary' ? c.errorEmpty : k === 'pending' ? c.pending : c.unreachable, r, onRef, c.reload, 'err')
  }
  const upgradeView = (r, c, onBack) => {
    const up = r?.upgrade, kids = [el('h3', fill(c.upgradeTitle, { version: up?.target?.version ? St(up.target.version) : '?' })), P(c.upgradeHint)]
    if (up?.counts) kids.push(tbl(c.upgradeBucketColumns, Object.keys(UKEY).map((b) => {
      const n = up.counts[UKEY[b]] ?? 0
      return [S(c.upgradeBucketLabels[b], { [`${DU}label`]: b }), el('strong', St(n), { [`${DU}bucket`]: b, [`${DU}count`]: St(n) }), S(c.upgradeBucketMeanings[b])]
    }), { [`${DT}upgrade`]: '1' }), ...(up.more > 0 ? [P(fill(c.upgradeMore, { n: up.more }))] : []))
    kids.push(P(c.upgradeBoundary), P(c.upgradeSource), btn(c.upgradeBack, onBack))
    return wrap(U, kids)
  }
  return { summaryView, failureView, upgradeView, upgradeFailureView: (st, r, c, onBack) => msgView(st === 'loading' ? `${U}-loading` : `${U}-error`, c, st === 'loading' ? c.upgradePending : c.upgradeOffline, r, onBack, c.upgradeBack, st) }
}
function makeTab(react, jsxRt) {
  if (!react || !jsxRt) return null
  const { useState, useEffect, useCallback } = react, v = makeViews(jsxRt), U = 'upgrade'
  lastViews = v
  return function CompatTriageTab(props) {
    const c = props.copy, [st, setS] = useState({ status: 'idle', result: null }), [scr, setScr] = useState('summary'), [upg, setU] = useState({ status: 'idle', result: null }), [cb, setCb] = useState(null)
    const onCopy = useCallback((id, fix) => copyText(fix, (o) => setCb({ id, ok: o.ok, error: o.error })), [])
    const run = (set, fn, pre) => {
      let dead = false
      if (pre) pre()
      set((p) => ({ ...p, status: 'loading' }))
      Promise.resolve().then(fn).then(
        (r) => { if (!dead) set({ status: r?.ok ? 'ready' : 'failed', result: r }) },
        (e) => { if (!dead) set({ status: 'failed', result: { ok: false, kind: 'thrown', detail: String(e?.message || e) } }) },
      )
      return () => { dead = true }
    }
    const load = useCallback(() => run(setS, props.load), [props]), loadU = useCallback(() => run(setU, props.loadUpgrade, () => setScr(U)), [props]), back = () => setScr('summary')
    useEffect(() => load(), [load])
    if (scr === U) return upg.status !== 'ready' || !upg.result?.ok || !upg.result?.upgrade ? v.upgradeFailureView(upg.status, upg.result, c, back) : v.upgradeView(upg.result, c, back)
    const r = st.result
    return st.status !== 'ready' || !r?.ok || r.summary === null ? v.failureView(st.status === 'idle' ? null : r, c, load) : v.summaryView(r.summary, c, load, loadU, { state: cb, onCopy })
  }
}
async function fetchRoute(url, hdrs, emptyKey, fld, parse, onMark) {
  const done = (r) => (onMark(r), r), errR = (kind, detail) => done({ ok: false, kind, [fld]: null, detail })
  let res
  try { res = await fetch(url, { credentials: 'include', headers: hdrs }) } catch (e) { return errR('thrown', String(e?.message || e)) }
  if (!res.ok) {
    let detail = `HTTP ${res.status}`
    try {
      const b = await res.json()
      if (typeof b?.error === 'string') detail = `${res.status}: ${b.error}`
    } catch {}
    return errR(res.status === 404 ? 'route-missing' : 'http', detail)
  }
  const val = parse(await res.json())
  return val === null ? errR(emptyKey, null) : done({ ok: true, kind: null, [fld]: val, detail: null })
}
function register(ctx, require) {
  if (!ctx || typeof ctx !== 'object') return false
  const { slots, locale } = ctx
  if (!slots?.inject || !slots?.register || !locale?.register) return false
  let react, jsxRt
  try {
    react = require('react')
    jsxRt = require('react/jsx-runtime')
  } catch { return false }
  const Tab = makeTab(react, jsxRt)
  if (!Tab) return false
  const regDicts = () => locale.register(NS, { zh, en })
  if (typeof ctx.effect === 'function') ctx.effect(regDicts, `${NS}:dictionaries`)
  else regDicts()
  const t = locale.bind(NS), loc = t('tab') === zh.tab ? 'zh' : 'en', dict = loc === 'zh' ? zh : en, copy = {}, TAB = 'settings.plugins.tab'
  for (const k of Object.keys(dict)) copy[k] = typeof dict[k] === 'string' && k !== 'none' ? t(k) : dict[k]
  const injected = () => ({
    locale: loc, copy,
    load: () => fetchRoute(SUMMARY_URL, { accept: 'application/json', [CLIENT_MARKER_HEADER]: CLIENT_MARKER_VALUE }, 'no-summary', 'summary', (p) => (p?.summary ? p.summary[loc] || p.summary.en || null : null), (r) => mark({ data: { ok: r.ok, kind: r.kind ?? null, tone: r.summary?.tone ?? null, counts: r.summary?.counts ?? null } }, false)),
    loadUpgrade: () => fetchRoute(UPGRADE_URL, { accept: 'application/json', [CLIENT_MARKER_HEADER]: CLIENT_MARKER_VALUE }, 'no-upgrade', U, (p) => (p?.counts && p?.target ? p : null), (r) => mark({ [U]: { ok: r.ok, kind: r.kind ?? null, target: r.upgrade?.target?.version ?? null, counts: r.upgrade?.counts ?? null } }, false)),
  })
  slots.inject(TAB, () => slots.register({ name: TAB, id: NS, order: 90, label: () => t('tab'), locale: NS, inject: injected }, Tab))
  return true
}
function apply(ctx) {
  try {
    const ok = register(ctx, require)
    mark(ok ? { registered: true, slot: TAB_SLOT, id: NS, route: SUMMARY_URL, [U]: UPGRADE_URL } : { registered: false, reason: 'contract-missing', id: NS }, true)
    return ok
  } catch {
    mark({ registered: false, reason: 'contract-mismatch', id: NS }, true)
    return false
  }
}
return { NS, inject, apply, register, views: () => lastViews }
  },
})
