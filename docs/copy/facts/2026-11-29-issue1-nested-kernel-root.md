# 事实包：issue #1 第二次报告 —— inferred 布局下的嵌套内核 root

> **来源**：本仓 issue #1「bundle 解析漏掉内核自带包」（作者 `CyrusCCSY`，2026-11-29T16:34:44Z / 16:38:52Z 两条新评论）。
> **用途**：交接给下一个会话按**判据轮**处理；本文件只核事实，不改代码、不发帖。
> **判据草案**：`docs/specs/M18-nested-kernel-root.md`（`proposed`，需 HUMAN 签字）。

---

## 1. 报告者的原话（可逐条核对）

- 环境：**Linux 全局 npm 安装**（不是桌面版），DSH **`0.2.3-alpha.2`**，`dsh-triage@0.3.12`，`dsh` 不在 profile 内。
- 现象：`dsht why` 稳定 **3/3** 报 warn，头部 `dsh 0.2.3-alpha.2 (inferred)`，三个包被判「未找到」：`@deepseek-ai/dsh-base`、`@deepseek-ai/dsh-web-app`、`@deepseek-ai/dsh-experimental-session-search`。
- 位置：三个包**确实存在**，但在 `dsh` 包自己的 `node_modules` 里（嵌套）。
- 根因（他的原话指到行）：`resolveKernelAnchor()` 先命中共享缓存 → `source='inferred'`；紧接 `const kernelRoots = anchor.source === 'kernel' ? kernelAnchorRoots(anchor) : []` → 嵌套层永远进不了 `paths`。
- 建议：inferred 分支也把 `<anchor.dshDir>/node_modules` 加进 paths（provenance 仍 inferred），或对每个 root 追加 `root/@deepseek-ai/dsh/node_modules`；并把 warn 文案从 "no copy was found in the profile, the shared layer, or the kernel" 改成 "kernel root unresolved (searched profile and shared layer only)"。

评论 URL（两条）：
- `https://github.com/jjjjjjjjnnjnn/dsh-triage/issues/1#issuecomment-7259013684`
- `https://github.com/jjjjjjjjnnjnn/dsh-triage/issues/1#issuecomment-7259068041`

---

## 2. 我们的核实（逐行对代码，不是复述）

| 他说的 | 代码里的位置 | 核实结果 |
|---|---|---|
| `kernelRoots` 只在 `source === 'kernel'` 时非空 | `packages/core/src/env.ts:272` | **成立**，与原文逐字相同 |
| `kernelAnchorRoots()` 里本来就有 `join(anchor.dshDir,'node_modules')` | `packages/core/src/env.ts:89-94` | **成立**（第 91 行） |
| inferred 时嵌套层永远进不了 paths | `packages/core/src/env.ts:273` + `packages/plugin/src/load.ts:119-134` | **成立**：`moduleRoots()` 只读 `env.kernelRoots`，空则不加 `kernel` 根 |
| warn 文案在没搜 kernel 时仍说 "or the kernel" | `packages/plugin/src/load.ts:173` | **成立**，这是文案假话 |
| 头部 `(inferred)` 是唯一线索 | `env.ts:283-288`（`dshSource`） | **成立**，`inferred` 标签不区分「缓存副本」与「布局没搜全」 |

**结论**：这是**真缺陷**，报告准确到行。修复会改变三个包的 verdict（从「未找到」到「解析到」），属于**判据轮**，不是文案轮。

---

## 3. 边界（必须写死，防止下一轮过度声明）

1. **本机无法直接复现**：本机是 Windows 桌面壳 `kernel-asar`（`data/results/audit-2026-11-19T09-25-00.000Z.json`：79 verdict 全 `unknown` / 0 `denied`），不是 Linux 全局安装的 `inferred` 布局。验证只能靠**构造布局**的纯函数/沙盒 fixture，**不许**说「在报告者机器上复现过」。
2. **报告者是 alpha 通道**（`0.2.3-alpha.2`）：按 `BS-65`，alpha 不作为兼容基线、不判、不引用；但本条讲的是**目录布局**，与版本号无关。
3. **不是 first report**：这是 issue #1 的第二次报告。第一次（桌面壳 bundle 漏判）由 R91/R101/R102 修过；本条指出同一缺陷在 `inferred` 布局下走不到，修复必须沿用「只做加法」，不推翻 M11/M14/M16。
4. **不是新功能**：它是「归因」的输入修正，在 mission 范围内；不加命令、不改阈值。

---

## 4. 本轮动作（交接轮，不改代码）

- 判据草案：`docs/specs/M18-nested-kernel-root.md`（C1–C6 / N1–N5，`proposed`，需签字）。
- 本文件：事实包（工程侧，供下一会话写 spec 实现与回复）。
- **本仓不直接回复 issue**：回复文案需与修复一起给（「已修 + 版本」比「会修」更有用）；发帖/回帖权归 `agent-promotion`，本仓只交事实与草稿。若下一会话决定先回一条技术确认，按 `docs/copy/README.md` 的 copy 通道走。

---

## 5. 产物指针

- `data/results/audit-2026-11-19T09-25-00.000Z.json`（本机 kernel-asar 布局的实测，边界证据）
- `data/results/remedy-probe-2026-11-19T06-54-24-786Z.json`（rc.3 pin 在 rc.5 上 denied，说明「解析到」与「准入」是两层）

**复算**：

```powershell
node scripts/check_listing.mjs --stamp <UTC> --tests 1011
node --test tests/governance/copy-channel.test.ts
```
