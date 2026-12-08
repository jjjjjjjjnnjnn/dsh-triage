/** CLI spec & arg parser. */

type S = string
export type OutcomeMode = 'off' | 'local'
export type Locale = 'en' | 'zh'
export type Flags = Readonly<{
  json: boolean; all: boolean; strict: boolean; execute: boolean; dshHome: S | null; profile: S
  stamp: S | null; locale: Locale; noRedact: boolean; snapshot: S | null; explain: boolean
  dshMain: S | null; noHttp: boolean; browser: S | null; port: number | null; host: S | null
  allowHosts: readonly S[]; results: S | null; allowExecute: boolean; apply: boolean; undo: S | null
  audit: boolean; noAudit: boolean; readinessTimeoutMs: number | null; unsettledReadinessMs: number | null
  copyProfile: S | null; profileExplicit: boolean; out: S | null; outcomes: OutcomeMode | null
  enable: boolean; disable: boolean; purge: boolean; status: boolean; to: S | null; registry: boolean; card: boolean
}>
export type Parsed = Readonly<{ command: S; positionals: readonly S[]; flags: Flags }>
export type CommandSpec = Readonly<{ usageEn: S; usageZh: S; descEn: S; descZh: S }>
export type FlagSpec = Readonly<{
  flag: S; aliases?: readonly S[]; argEn?: S; argZh?: S
  descEn: S; descZh: S; kind: 'bool' | 'string' | 'int' | 'enum' | 'append'
  min?: number; max?: number; values?: readonly S[]; field?: keyof Flags
}>

export const CLI_COMMANDS: readonly CommandSpec[] = (
  [
    ['', '', 'profile summary & next steps', '一屏诊断结论与建议'],
    ['status', 'status', 'profile summary', '输出一屏诊断结论'],
    ['env', 'env', 'env fingerprint', '查看环境指纹'],
    ['why', 'why', 'row admission attribution', '逐行准入归因'],
    ['check <pkg[@version]>', 'check <包[@版本]>', 'pre-install check', '安装前预检'],
    ['audit', 'audit', 'compatibility ledger (--all)', '全量台账 (--all)'],
    ['probe <pkg[@version]>', 'probe <包[@版本]>', 'isolated probe (dry-run)', '沙盒实测 (默认 dry-run)'],
    ['serve', 'serve', 'local evidence panel', '本地诊断面板'],
    ['badge <pkg[@version]>', 'badge <包[@版本]>', 'SVG evidence badge', '生成 SVG 徽章'],
    ['index', 'index', 'format-1 market index', '导出格式 1 索引'],
    ['outcomes', 'outcomes', 'local outcome store', '本地回流管理'],
    ['upgrade --to <ver>', 'upgrade --to <版本>', 'upgrade impact', '升级兼容预检'],
    ['upgrade --to next|latest', 'upgrade --to next|latest', 'upgrade via npm tag', '用 npm tag 预检'],
    ['fix', 'fix', 'autofix (--apply/--undo)', '自动修复'],
    ['rescue', 'rescue', 'trim bundles (--apply/--undo)', '裁剪第三方 bundle'],
  ] as const
).map(([u, z, descEn, descZh]) => ({ usageEn: u ? `dsh-triage ${u}` : 'dsh-triage', usageZh: z ? `dsh-triage ${z}` : 'dsh-triage', descEn, descZh }))

type RawFlag = readonly [flag: S, descEn: S, descZh: S, kind?: FlagSpec['kind'], arg?: S, extra?: Partial<Pick<FlagSpec, 'field' | 'min' | 'max' | 'values' | 'aliases'>>]

const RAW_FLAGS: readonly RawFlag[] = [
  ['--json', 'JSON output', 'JSON 输出'],
  ['--all', 'full output', '完整输出'],
  ['--apply', 'apply changes', '写入改动'],
  ['--undo', 'revert journal', '回滚日志', undefined, '<journal>|<日志>'],
  ['--strict', 'exit 1 on findings', '非 go 退出 1'],
  ['--profile', 'profile (web)', 'Profile (web)', undefined, '<name>|<名称>'],
  ['--dsh-home', 'DSH_HOME path', 'DSH_HOME 路径', undefined, '<path>|<路径>'],
  ['--locale', 'en | zh', '语言 en | zh', 'enum', '<en|zh>', { values: ['en', 'zh'] }],
  ['--no-redact', 'keep paths', '保留路径'],
  ['--stamp', 'ISO timestamp', 'ISO 时间戳', undefined, '<iso>'],
  ['--snapshot', 'snapshot JSON', '快照 JSON', undefined, '<file>|<文件>'],
  ['--explain', 'registry drift', '标签漂移'],
  ['--execute', 'run sandbox probe', '执行沙盒实测'],
  ['--dsh-main', 'dsh entry JS', 'dsh 入口', undefined, '<path>|<路径>'],
  ['--no-http', 'skip HTTP check', '跳过 HTTP'],
  ['--browser', 'Chromium path', 'Chromium 路径', undefined, '<path>|<路径>'],
  ['--readiness-timeout', 'settled timeout ms', '稳态超时 ms', 'int', '<ms>', { field: 'readinessTimeoutMs', min: 1_000, max: 120_000 }],
  ['--unsettled-timeout', 'unsettled timeout ms', '未稳态超时 ms', 'int', '<ms>', { field: 'unsettledReadinessMs', min: 1_000, max: 300_000 }],
  ['--copy-profile', 'copy profile (T-304)', '复制 profile', undefined, '<name>|<名称>'],
  ['--port', 'bind port', '监听端口', 'int', '<n>|<端口>', { min: 0, max: 65_535 }],
  ['--host', 'bind address', '绑定地址', undefined, '<addr>|<地址>'],
  ['--allow-host', 'allowed Host', '允许 Host', 'append', '<name>|<名字>', { field: 'allowHosts' }],
  ['--results', 'results dir', '证据目录', undefined, '<dir>|<目录>'],
  ['--out', 'output file', '输出文件', undefined, '<file>|<文件>'],
  ['--allow-execute', 'enable actions', '启用执行'],
  ['--no-audit', 'skip live audit', '跳过实时审计'],
  ['--audit', 'expose /api/audit', '暴露 /api/audit'],
  ['--outcomes', 'off | local', '回流 off|local', 'enum', '<mode>|<模式>', { values: ['off', 'local'] }],
  ['--enable', 'enable outcomes', '开启回流'],
  ['--disable', 'disable outcomes', '关闭回流'],
  ['--purge', 'purge outcomes', '清空回流'],
  ['--status', 'outcomes status', '回流统计'],
  ['--to', 'target version', '目标版本', undefined, '<ver>|<版本>'],
  ['--registry', 'npm metadata', 'npm 元数据'],
  ['--card', 'Markdown card', 'Markdown 卡片'],
  ['--help', 'show help', '显示帮助', 'bool', undefined, { aliases: ['-h'] }],
]

export const CLI_FLAGS: readonly FlagSpec[] = RAW_FLAGS.map(([flag, descEn, descZh, k, arg, extra]) => {
  const kind = k ?? (arg === undefined ? 'bool' : 'string')
  const [argEn, argZh] = arg === undefined ? [undefined, undefined] : arg.includes('|') && !arg.startsWith('<en') ? arg.split('|', 2) : [arg, arg]
  const field = flag === '--help' ? undefined : (extra?.field ?? (flag.slice(2).replace(/-([a-z])/g, (_, c: S) => c.toUpperCase()) as keyof Flags))
  return { flag, kind, ...(field === undefined ? {} : { field }), descEn, descZh, ...(argEn === undefined ? {} : { argEn, argZh }), ...(extra ?? {}) }
})
const FMAP = new Map<S, FlagSpec>()
for (const s of CLI_FLAGS) {
  FMAP.set(s.flag, s)
  for (const a of s.aliases ?? []) FMAP.set(a, s)
}

export function buildHelpText(locale: Locale): S {
  const zh = locale === 'zh'
  const lines = [zh ? 'dsh-triage · 本地插件兼容分诊台' : 'dsh-triage — DeepSeek Harness plugin triage', '', zh ? '用法 (Usage)' : 'Usage']
  for (const c of CLI_COMMANDS) lines.push(`  ${(zh ? c.usageZh : c.usageEn).padEnd(34)} ${zh ? c.descZh : c.descEn}`)
  lines.push(zh ? '参数 (Flags)' : 'Flags')
  for (const f of CLI_FLAGS) {
    const arg = zh ? f.argZh : f.argEn
    lines.push(`  ${(arg === undefined ? f.flag : `${f.flag} ${arg}`).padEnd(24)} ${zh ? f.descZh : f.descEn}`)
  }
  lines.push('', zh ? '退出码: 0 正常 · 1 异常 · 2 参数错误 · 3 不可用' : 'Exit codes: 0 ok · 1 findings · 2 usage · 3 unavailable', '')
  return lines.join('\n')
}

export function parseArgs(argv: readonly S[]): Parsed | null {
  const positionals: S[] = [], allowHosts: S[] = [], st: Record<S, unknown> = { profile: 'web', locale: process.env['DSH_TRIAGE_LOCALE'] === 'en' ? 'en' : 'zh', allowHosts }
  for (const s of CLI_FLAGS) if (s.field !== undefined && !(s.field in st)) st[s.field] = s.kind === 'bool' ? false : null
  st['profileExplicit'] = false
  let help = false
  for (let i = 0; i < argv.length; i++) {
    const tok = argv[i]
    if (tok === undefined) break
    if (!tok.startsWith('-')) {
      positionals.push(tok)
      continue
    }
    const eq = tok.indexOf('='), spec = FMAP.get(eq === -1 ? tok : tok.slice(0, eq))
    if (spec === undefined) return null
    if (spec.kind === 'bool') {
      if (spec.flag === '--help') help = true
      else if (spec.field !== undefined) st[spec.field] = true
      continue
    }
    let raw = eq === -1 ? null : tok.slice(eq + 1)
    if (raw === null) {
      const next = argv[++i]
      if (next === undefined || next.startsWith('-')) return null
      raw = next
    }
    const f = spec.field
    if (spec.kind === 'enum') {
      if (!spec.values?.includes(raw)) return null
      if (f !== undefined) st[f] = raw
    } else if (spec.kind === 'int') {
      const n = Number(raw)
      if (!Number.isInteger(n) || (spec.min !== undefined && n < spec.min) || (spec.max !== undefined && n > spec.max)) return null
      if (f !== undefined) st[f] = n
    } else if (spec.kind === 'append' || f === 'host') {
      const t = raw.trim()
      if (t === '') return null
      if (spec.kind === 'append') allowHosts.push(t)
      else st['host'] = t
    } else if (f !== undefined) {
      st[f] = raw
      if (f === 'profile') st['profileExplicit'] = true
    }
  }
  const flags = st as unknown as Flags
  return help ? { command: 'help', positionals: [], flags } : { command: positionals.shift() ?? 'status', positionals, flags }
}
