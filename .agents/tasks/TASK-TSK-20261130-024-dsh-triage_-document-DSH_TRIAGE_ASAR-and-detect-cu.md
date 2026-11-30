# Task Packet: dsh-triage: document DSH_TRIAGE_ASAR and detect custom desktop install for kernel root

> **来源**: 个人知识库 Personal Hub (自动派发)
> **工单ID**: TSK-20261130-024
> **优先级**: HIGH
> **派发时间**: 2026-11-30

---

## 任务
dsh-triage: document DSH_TRIAGE_ASAR and detect custom desktop install for kernel root

## 上下文（只给必需，勿倒整仓）
- 关联工单: `TSK-20261130-024`
- 交付标准: External user CyrusCCSY (2026-11-29/30) verified 0.3.13 fixes the Linux nested-layout false warns (0 WARN / 0 BLOCK). Two real gaps he reported: (1) DSH_TRIAGE_ASAR is not documented in README - a user cannot guess the variable name; add it with an example. (2) Default kernel-root detection only tries %LOCALAPPDATA%\Programs and %PROGRAMFILES%, so a custom desktop install (e.g. E:\deepseekharness) resolves as 'dsh unknown' + 2 'kernel root is unresolved' warns; propose deriving resources\app.asar from the installed dsh.cmd / main program path instead of relying only on process.resourcesPath (dsht is a profile CLI, often not inside Electron, so that field is often empty). Also record the observed asar 0.2.0-rc.2 vs runtime.json 0.2.1-rc.2 mismatch side by side, no conclusion. Do not change user env; document and implement detection only.
- 关联信息来源: 

## 边界
- 遵循本仓库 `.agents/` 规约与门禁要求。

## 验收命令
```powershell
pnpm run verify
node scripts/gate.mjs --mutate
```
