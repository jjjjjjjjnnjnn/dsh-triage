# Task Packet: dsh-remedy：发布 P-0001 外部印证 X 帖（只发 X，先过 kb promo check）

> **来源**: 个人知识库 Personal Hub (自动派发)
> **工单ID**: TSK-20261121-018
> **优先级**: HIGH
> **派发时间**: 2026-11-21

---

## 任务
dsh-remedy：发布 P-0001 外部印证 X 帖（只发 X，先过 kb promo check）

## 上下文（只给必需，勿倒整仓）
- 关联工单: `TSK-20261121-018`
- 交付标准: 1) 素材：docs/research/intake-r85-triage.md 与 docs/research/negative-feedback-2026-11-21.md 的 #13983 段落；docs/PROMOTION.md §1 事实卡。事实：公开报告在 DSH 0.2.2-rc.5 上贴出 Received arguments 后两个完整 JSON 对象（P-0001 形状），报告测到 18/39 轮挂掉、重试 2/2 成功并建议保留错误文本；本机 scripts/record_external_fusion.mjs 用 shipped engine 复现该脱敏形状，两段各自 parse、两个唯一 id（data/results/live-external-fusion-2026-11-21T16-25-00.000Z.json）。版本 0.4.20、两包 latest、55 补丁全 verified、465 tests/6 gates/6-6、cli verify OK 8。2) 写英文与中文根帖各一条，每条 <=270 字符（URL 按 23 计），按 X ai_text_policy=allowed；但不许声称我们驱动了对方的网关，不许把对方的 18/39 写成本机测量，不许说有新补丁或新版本。3) 发帖前跑 kb promo plan dsh-remedy 与 kb promo check <draft>，七道门禁全过才发；X 冷却已于 2026-11-20 到期。4) 只发 X：dev.to 冷却至 11-26、Reddit 冷却至 11-26 且 r/SideProject 停投、HN/V2EX 人写人发、不碰其他渠道。5) 发后用 oEmbed 验证，kb promo record 记 URL 与结果；评论进 Promotion/inbound 待分诊，不在仓库 ledger 里写。6) 不刷票、不重发、不换标题再试。
- 关联信息来源: 

## 边界
- 遵循本仓库 `.agents/` 规约与门禁要求。

## 验收命令
```powershell
pnpm run verify
node scripts/gate.mjs --mutate
```
