/** Localized message catalog for verdict and upgrade rendering. */

export type Locale = 'en' | 'zh'
export interface MessageCatalog { readonly locale: Locale; readonly messages: Readonly<Record<string, string>> }

const PEER = '@deepseek-ai/dsh*', PM_E = 'pnpm', PM_Z = '包管理器', MORE_E = '; pass --json for all', MORE_Z = '；加 --json 看全量'
const ROW_E = 'row {rows} imports {module}', ROW_Z = 'row {rows} 引入', ENT_E = 'entry "{entryId}" ({module})', ENT_Z = 'entry「{entryId}」（{module}）'
const PRE_E = 'preset "{preset}" row {entryId} ({module})', PRE_Z = 'preset「{preset}」行 {entryId}（{module}）', SEC_E = 'secondary evidence only: ', SEC_Z = '仅次要证据：'
const ENG = 'engines.dsh', COM = 'compatibility.json', UNP = 'behaviour unproven', ZUN = '行为未实测', ZRT = '当前运行时', DT = ' ({detail})', ZDT = '（{detail}）', CP_E = 'copied profile ', CP_Z = '复制组合', UG = '个单元', UNE = 'unit(s)', IFE = 'install failed (', IFZ = '安装失败（'
const RT = '{runtime}', PR = '{profile}', TG = '{target}', RGE = 'range', ZRG = '区间', ZSM = '声明', PUB = '{published}', LAT = '{latest}', NEW = '{newest}', EID = '{entryId}', MOD = '{module}'
const VER = 'version', ZVE = '版本', EX = 'excludes ', ZEX = '不含 ', ZEX2 = '排除 ', RTN = 'runtime', ZUN2 = '未知', U = 'upgrade', INS = 'install', ZIN = '安装', FLD = 'failed', ZFL = '失败'
const DEC = 'declaration', DCL = 'declare', PRB = 'probe', UNR = 'unreadable', ZBK = '不可读', DSH = 'dsh', DS = 'DSH', PRF = 'profile', FBR = 'fiber', PST = 'preset'
const CJA = ' — cannot judge admission', ZWF = '——无法判定', UB = 'unusable', PUBS = 'published', UNK = 'unknown', BLD = 'build', ZUD = '无效'

const GROUPS: Readonly<Record<string, Readonly<Record<string, readonly [en: string, zh: string]>>>> = {
  conclusion: {
    go: [`${INS}able`, '可装'], risky: [`${INS}able with caveats`, '有风险'],
    blocked: ['not usable as-is', '不可用'], unknown: ['not enough evidence', '证据不足'],
  },
  admission: {
    admitted: [`${DCL}d ${RGE} matches ${RT}`, `${ZSM}含${ZRT}（${RT}）`],
    denied: [`${DCL}d ${RGE} rejects ${RT}`, `${ZSM}拒绝${ZRT}（${RT}）`],
    unconstrained: [`no ${DS} ${DEC}${CJA}`, `无 ${DS} ${ZVE}${ZSM}${ZWF}`],
    indeterminate: [`${RTN} ${ZUN2}${CJA}`, `运行时${ZUN2}${ZWF}`],
    'declared-only': [`${DEC} passes only; ${RTN} unproven (run ${PRB})`, `仅${ZSM}通过；运行期未测（需 ${PRB}）`],
    'row-scope': [`loader ${ROW_E} (in {source})`, `loader ${ROW_Z} ${MOD}（{source}）`],
    exempted: [`exact ${VER} exempted for ${RT} in ${COM} (${MOD}@{version}) — ${UNP}`, `已在 ${COM} 对 ${RT} 豁免（${MOD}@{version}）——${ZUN}`],
    'row-declared-by': [`"${MOD}" ${INS}ed via {by} ({fields})`, `「${MOD}」由 {by} 的 {fields} ${ZSM}引入`],
    'row-missing': [`${ROW_E} (not ${INS}ed)`, `${ROW_Z}的 ${MOD} 未${ZIN}`],
    'row-unverifiable': [`${ROW_E} from another ${RTN} — unjudged`, `${ROW_Z}的 ${MOD} 属另一运行时——无法核对，暂不判`],
    'row-unconstrained': [`${ROW_E} with no ${PEER} ${RGE} — silence is not a pass`, `${ROW_Z}的 ${MOD} 无 ${PEER} ${ZRG}——沉默不等于通过`],
    'compat-channel': [`${SEC_E}${DSH}.compatibility ${DCL}s {claim} (${RTN} ${RT})`, `${SEC_Z}${DSH}.compatibility ${ZSM} {claim}（运行时 ${RT}）`],
    'compat-channel-mismatch': [`${SEC_E}${DSH}.compatibility ${DCL}s {claim}, ${EX}${RT}`, `${SEC_Z}${DSH}.compatibility ${ZSM} {claim}，${ZEX}${RT}`],
    'range-exact-pin': [`peer {key} exact pin {${RGE}}: prefer a ${RGE} with an upper bound`, `peer {key} 精确钉死 {${RGE}}：建议带上界`],
    'range-unbounded': [`peer {key} ${RGE} {${RGE}} has no upper bound`, `peer {key} ${ZRG} {${RGE}} 没有上界`],
    'unmet.engines': [`${ENG} {${RGE}} ${EX}${RT}`, `${ENG} {${RGE}} ${ZEX}${RT}`],
    'unmet.peer': [`peer {key}@{${RGE}} ${EX}${RT}`, `peer {key}@{${RGE}} ${ZEX}${RT}`],
    'failure.empty-range': [`empty ${RGE}`, `空${ZRG}`],
    'failure.invalid-range': [`invalid semver ${RGE}`, `${ZUD} semver ${ZRG}`],
    'failure.workspace-protocol': [`workspace: ${RGE} cannot be satisfied`, `workspace: ${ZRG}${ZUD}`],
    'failure.malformed-manifest': ['malformed manifest field', '清单字段格式错误'],
  },
  collision: {
    'entry-id': ['entry id "{id}" already used by {owner}', 'entry id「{id}」已被 {owner} 占用'],
    'duplicate-in-source': ['entry id "{id}" repeated {count}x in {source}', '{source} 内 entry id「{id}」重复 {count} 次'],
    'duplicate-copy': ['"{name}" has multiple versions ({versions}): {paths}', '「{name}」存在多版本（{versions}）：{paths}'],
  },
  registry: {
    'latest-behind': [`dist-tag "latest" points at ${LAT} while ${NEW} is ${PUBS}${PUB}`, `「latest」为 ${LAT}，已发布更新版 ${NEW}${PUB}`],
    'prerelease-ahead': [`"latest" is stable ${LAT}; prerelease ${NEW} ${PUBS}${PUB}`, `「latest」停在 ${LAT}；已有预发布 ${NEW}${PUB}`],
    'latest-missing': [`no "latest" dist-tag ${PUBS}`, '无「latest」dist-tag'],
    'latest-unpublished': [`"latest" names un${PUBS} ${LAT}`, `「latest」指向未发布版本 ${LAT}`],
    'latest-deprecated': [`"latest" points at deprecated ${LAT}${PUB}`, `「latest」指向已弃用版本 ${LAT}${PUB}`],
    tags: [`registry  latest ${LAT} · next {next} · newest ${NEW}${PUB}`, `registry  latest ${LAT} · next {next} · 最新 ${NEW}${PUB}`],
    'drift-none': [`"latest" matches newest ${PUBS} ${BLD}`, '「latest」即最新发布版'],
    'drift-unknown': [`registry drift ${UNK}${DT}`, `无法判定 registry tag${ZDT}`],
  },
  runtime: {
    'fiber-failed': [`${ENT_E} ${FLD}`, `${ENT_Z}启动${ZFL}`],
    'no-fiber': [`${ENT_E} enabled with no ${FBR}`, `${ENT_Z}已启用但无 ${FBR}`],
    disabled: [`${ENT_E} disabled (phase {phase})`, `${ENT_Z}已禁用（{phase}）`],
    'missing-entry': [`${ENT_E} absent from inventory`, `${ENT_Z}未出现在台账`],
    'ambiguous-entry': [`entry "${EID}" matches {count} ${RTN} rows ({candidates})`, `entry「${EID}」对应 {count} 个运行时行（{candidates}）`],
    'undeclared-entry': [`${ENT_E} undeclared (phase {phase})`, `${ENT_Z}未${ZSM}（{phase}）`],
    'preset-unjudged': [`${PST} "{preset}" ${UNR} ({reason})`, `${PST}「{preset}」${ZBK}（{reason}）`],
    'preset-conditional': [`${PRE_E} gated ({condition})`, `${PRE_Z}带条件门控（{condition}）`],
    'preset-fiber-failed': [`${PRE_E} ${FLD}`, `${PRE_Z}启动${ZFL}`],
    'preset-no-fiber': [`${PRE_E} has no live ${FBR}`, `${PRE_Z}无活 ${FBR}`],
    'preset-divergence': [`entry ${EID} diverges across ${PST}s ({presets})`, `entry ${EID} 在不同 ${PST} 相位不同（{presets}）`],
  },
  tool: { 'verdict-unavailable': [`candidate unjudged${DT} — no manifest read`, `候选未判定${ZDT}——未读清单`] },
  remediation: {
    'pin-version': [`${INS} a ${BLD} admitting ${RT} (${PRF}: ${PR})`, `${ZIN}含 ${RT} 的${ZVE}（${PRF}: ${PR}）`],
    'pin-version-unusable': [`fix {count} ${UB} ${DEC}(s) ({failures}) and admit ${RT}`, `修复 {count} 条${ZUD}${ZSM}（{failures}）以适配 ${RT}`],
    'upgrade-dsh': [`upgrade ${DS} to at least {highest} (running ${RT}, {count} req)`, `升级 ${DS} 至至少 {highest}（当前 ${RT}，{count} 条）`],
    'downgrade-dsh': [`pin/downgrade plugin ({count} req ${EX}${RT})`, `降级或钉住插件（{count} 条${ZEX2}${RT}）`],
    'allow-version': ['record explicit exemption for this pair', `记录精确${ZVE}豁免`],
    'disable-entry': ['disable entry "{id}" in later patch ({owners})', '在后置 patch 禁用「{id}」（{owners}）'],
    'declared-by': [`move ${MOD} in {by} from dependencies to peerDependencies`, `将 ${MOD} 从 {by} 的 dependencies 移至 peerDependencies`],
    'duplicate-copy': ['keep one copy of {name} ({versions}); use peerDependencies', '只留一份 {name}（{versions}）；改用 peerDependencies'],
    'remove-plugin': ['remove the plugin', '卸载该插件'],
    probe: [`exemption bypasses ${DEC} only; ${UNP} at ${RTN}`, `豁免只绕过${ZSM}；${ZUN}`],
    report: ['report mismatch to plugin author', '向作者反馈失配'],
    'install-build-refused': [`allow ${BLD} scripts (${PM_E} refused)`, `允许构建脚本（${PM_Z}拒绝执行）`],
    'declare-peer': [`${DCL} ${MOD} peer ${RGE} or run ${PRB}`, `补全 ${MOD} peer ${ZRG}或做隔离实测`],
    'install-module': [`${INS} ${MOD} admitting ${RT} or drop row {rows}`, `装适配 ${RT} 的 ${MOD} 或删 row {rows}`],
    'probe-runtime': [`verify --dsh-main points to a runnable ${DS} ${RTN}`, `确认 --dsh-main 指向可运行的 ${DS} 运行时`],
    'probe-cleanup': ['remove leftover sandbox directory and close bound port', '清理残留沙盒目录并关闭占用端口'],
  },
  missing: {
    admission: [`manifest with ${ENG} or ${PEER}`, `含 ${ENG} 或 ${PEER} 的清单`],
    runtime: [`${DS} ${RTN} ${VER}`, `${DS} 运行时${ZVE}`],
    probe: [`isolated boot ${PRB} (M3)`, '隔离启动实测（M3）'],
    'row-module': [`${INS}ed package for patch row`, 'patch row 对应包'],
    'peer-declaration': [`${PEER} peer ${RGE} or ${ENG}`, `${PEER} peer ${ZRG}或 ${ENG}`],
    inventory: ['running Host pluginInventory sample', 'Host pluginInventory 采样'],
    fiber: [`${RTN} ${FBR} phase`, `运行时 ${FBR} 相位`],
    'row-identity': [`unambiguous ${RTN} entry id`, '唯一运行时 entry id'],
    'preset-phase': [`live ${FBR} phase for ${PST} row`, `${PST} row 活 ${FBR} 相位`],
    'preset-context': [`real session ${PST} context`, `真实会话 ${PST} 上下文`],
    'cross-runtime-manifest': ['package manifest from the active runtime', `当前${ZRT}的包清单`],
    render: ['browser DOM render check', '浏览器 DOM 渲染检查'],
  },
  probe: {
    served: ['Host answered HTTP {status}; boot→sample {seconds}s', 'Host 应答 HTTP {status}；采样耗时 {seconds}s'],
    'row-active': ['row "{row}" active', 'row「{row}」为 active'],
    'row-inactive': ['row "{row}" phase is "{phase}" (not running)', 'row「{row}」相位「{phase}」（未运行）'],
    'row-missing': [`${INS}ed but produced no inventory row`, '已装但台账无此行'],
    'row-ambiguous': [`matched {count} ${RTN} rows ({rows})`, '匹配到 {count} 条运行时行（{rows}）'],
    'install-failed': [`${IFE}step {step}, exit {exit})`, `${IFZ}{step}，退出码 {exit}）`],
    'install-failed-code': [`${IFE}exit {exit}, {code}): {detail}`, `${IFZ}退出码 {exit}，{code}）：{detail}`],
    'install-build-refused': [`${PM_E} refused ${BLD} scripts ({code}): {detail}`, `${PM_Z}拒绝构建脚本（{code}）：{detail}`],
    'boot-timeout': ['no inventory sample within {seconds}s', '{seconds}s 内未产出样本'],
    'http-unreachable': ['Host unreachable on port {port}', '端口 {port} 无应答'],
    'runtime-unavailable': [`${DS} ${RTN} ${UNR}${DT}`, `读不到 ${DS} 运行时${ZDT}`],
    'runtime-mismatch': [`${PRB} ran on ${RT}, outside {${RGE}}`, `实测运行于 ${RT}，不在${ZSM}${ZRG} {${RGE}} 内`],
    'sample-unreadable': [`inventory sample ${UNR}${DT}`, `样本${ZBK}${ZDT}`],
    'cleanup-incomplete': ['sandbox cleanup incomplete (removed={removed}, portClosed={portClosed})', '沙盒未清净（removed={removed}, portClosed={portClosed}）'],
    'render-ok': ['DOM mounted ({ms}ms)', 'DOM 已挂载（{ms}ms）'],
    'render-blank': [`blank screen${DT}`, `页面白屏${ZDT}`],
    'render-unmeasured': [`render inconclusive${DT}`, `渲染未得出结论${ZDT}`],
    'port-mismatch': ['Host bound port {host} instead of planned {plan}', 'Host 端口 {host} 不同于计划 {plan}'],
    'tree-not-settled': [`inventory unsettled${DT}`, `台账未稳定${ZDT}`],
    'startup-failed': [`Host startup ${FLD}: {detail}`, `Host 启动${ZFL}：{detail}`],
    'port-unavailable': ['could not bind 127.0.0.1:{port} (probe env)', '探针无法绑定 127.0.0.1:{port}'],
    'measurement-unavailable': [`${PRB} scratch setup ${FLD}${DT}`, `探针临时目录准备${ZFL}${ZDT}`],
    'profile-copy-unusable': [`${CP_E}${PR} ${UB}${DT}`, `${CP_Z} ${PR} 不可用${ZDT}`],
    'profile-link-dangling': [`{count} dangling local dep(s) in ${CP_E}({links})`, `${CP_Z}存在 {count} 个断链本地依赖（{links}）`],
    'profile-build-refused': [`${CP_E}${BLD} scripts refused${DT}`, `${CP_Z}构建脚本被拒${ZDT}`],
  },
  ui: { 'more-reasons': [`…{count} more${MORE_E}`, `…还有 {count} 条${MORE_Z}`] },
  prior: { 'annotation-only': ['local prior annotation only; conclusion unchanged', '本地历史先验仅作注解，不改结论'] },
  upgrade: {
    header: [`target ${DSH} ${TG} · {units} ${UNE} ({bundles} bundle(s), {rows} row(s))`, `目标 ${DSH} ${TG} · {units} ${UG}（{bundles} bundle, {rows} row）`],
    'relation.same': [`same as current (${TG})`, `等于${ZRT}（${TG}）`],
    'relation.newer': [`${TG} is newer than {current}`, `${TG} 比 {current} 新`],
    'relation.older': [`${TG} is older than {current}`, `${TG} 比 {current} 旧`],
    'relation.unknown': [`current ${RTN} ${ZUN2}`, `${ZRT}${ZUN2}`],
    'profile-scope': [`${PRF} "${PR}" only (source: {source})`, `仅限 ${PRF}「${PR}」（{source}）`],
    'admitted-only': [`admitted ≠ works: ${DCL}d ${RGE}s against ${TG}; not booted`, `放行 ≠ 能用：仅比对 ${TG} ${ZSM}，未真实启动`],
    'bucket.would-be-denied': [`would-be-denied · {count} ${UNE} ${EX}${TG}`, `would-be-denied · {count} ${UG}${ZEX}${TG}`],
    'bucket.cannot-tell': [`cannot-tell · {count} ${UNE} unjudgable`, `cannot-tell · {count} ${UG}判不了`],
    'bucket.improved': [`improved · {count} ${UNE} denied now, admitted by ${TG}`, `improved · {count} ${UG}现拒/${TG}放行`],
    'bucket.likely-fine': [`likely-fine · {count} ${UNE} admit ${TG}`, `likely-fine · {count} ${UG}含 ${TG}`],
    'already-denied': ['already denied at {current}', '当前 {current} 已拒'],
    'unusable-declaration': [`${UB} ${DEC} — rejected everywhere, even ${TG}`, `${ZSM}${ZUD}——任何${ZVE}（含 ${TG}）均拒绝`],
    'registry-annotation': [`${SEC_E}{package}@{version} ${DCL}s {${RGE}} ({verdict} ${TG})`, `${SEC_Z}{package}@{version} ${ZSM} {${RGE}}（${TG} {verdict}）`],
    'more-units': [`… {count} more ${UNE}${MORE_E}`, `…还有 {count} ${UG}${MORE_Z}`],
    'more-fixes': [`… {count} more fix(es)${MORE_E}`, `…还有 {count} 条修复${MORE_Z}`],
    'nothing-sampled': [`nothing was sampled: ${PRF} "${PR}" has no bundles or rows (not a clean bill of health)`, `什么都没采到：${PRF}「${PR}」无 bundle 或 row（非「一切正常」）`],
    'guidance.headline': [`nothing was judged: ${U} needs --to <${VER}> (exit 2)`, `不判定：${U} 需要 --to <目标${ZVE}>（exit 2）`],
    'guidance.current': [`current  {version} · ${PRF} ${PR}`, `当前    {version} · ${PRF} ${PR}`],
    'guidance.current-unknown': [`current  ${UNK} · {detail}`, '当前    读不到 · {detail}'],
    'guidance.targets': [`targets  next {next} · latest ${LAT} · npm {package}`, `可选目标  next {next} · latest ${LAT} · npm {package}`],
    'guidance.targets-unknown': [`targets  ${UNK} · {detail} (no guess is made)`, `可选目标  ${ZUN2} · {detail}（不猜）`],
    'guidance.next-step': [`next     ${DSH}-triage ${U} --to next    (or --to latest, or --to <exact ${VER}> offline)`, `下一步  ${DSH}-triage ${U} --to next    （或 --to latest / 离线精确${ZVE}）`],
  },
}

const buildCatalog = (locale: Locale, idx: 0 | 1): MessageCatalog => {
  const messages: Record<string, string> = {}
  for (const [ns, map] of Object.entries(GROUPS)) for (const [k, pair] of Object.entries(map)) messages[`${ns}.${k}`] = pair[idx]
  return { locale, messages }
}

const CATALOGS: Readonly<Record<Locale, MessageCatalog>> = { en: buildCatalog('en', 0), zh: buildCatalog('zh', 1) }
export const catalogFor = (locale: Locale): MessageCatalog => CATALOGS[locale]
export const say = (locale: Locale, id: string, params?: Readonly<Record<string, string | number>>): string => {
  const tpl = CATALOGS[locale].messages[id]
  return tpl === undefined ? `?${id}` : format(tpl, params)
}
export function format(template: string, params?: Readonly<Record<string, string | number>>): string {
  if (params === undefined) return template
  return template.replace(/\{(\w+)\}/g, (match, key: string) => (params[key] === undefined ? match : String(params[key])))
}
