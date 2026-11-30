# Task Packet: GitHub issue #1：请 CyrusCCSY 复跑 0.3.15 的 Windows 默认发现

> **来源**: 个人知识库 Personal Hub (自动派发)
> **工单ID**: TSK-20261130-025
> **优先级**: HIGH
> **派发时间**: 2026-11-30

---

## 任务
GitHub issue #1：请 CyrusCCSY 复跑 0.3.15 的 Windows 默认发现

## 上下文（只给必需，勿倒整仓）
- 关联工单: `TSK-20261130-025`
- 交付标准: 把 docs/copy/drafts/2026-11-30-issue1-r133-windows-rerun-request.md 的 paste 块发到 https://github.com/jjjjjjjjnnjnn/dsh-triage/issues/1；请报告者在 E:\deepseekharness 上不设 DSH_TRIAGE_ASAR、用 dsh-triage@0.3.15 跑默认 dsht why，并贴 dsht env --json 的 dshSource / kernelProbe.state / kernelProbe.path；发完用 kb promo record 登记 URL 与结果，不改文案、不加链接。
- 关联信息来源: 

## 边界
- 遵循本仓库 `.agents/` 规约与门禁要求。

## 验收命令
```powershell
pnpm run verify
node scripts/gate.mjs --mutate
```
