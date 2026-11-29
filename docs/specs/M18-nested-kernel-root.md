# M18 · 嵌套内核 root 在 `inferred` 布局下也要被搜索

> **状态**: `accepted`（2026-11-29 签字，见 `audit/SIGNOFF.md` 的 R130 行；同日实现）
> **提出**: R129（2026-11-29），依据是 issue #1 的新报告（`CyrusCCSY`，2026-11-29T16:34:44Z / 16:38:52Z）
> **轮型**: **判据轮**（会改变 verdict：三个内核自带 bundle 从「未找到」变成「解析到」）→ 实现前需 HUMAN 签字
> **本文件不改任何阈值或 admission 语义**；它只定义「包能被解析到哪里」的输入边界。
> **R130 签字时的口径澄清**：C1 的「provenance 仍标 inferred」指 **`dshSource`**（一屏的 `(inferred)` 标签）。
> bundle 层的 provenance 沿用 M16-C5 的三个值（`kernel` / `profile` / `shared`），不新增第四值；
> nested root 按它所在的缓存标 `profile` 或 `shared`。这样既不升格成 `kernel`，也不改动已签的 M16-C5。

---

## 1. 问题（可复现的现象）

**环境**（报告者实测）：Linux 全局 npm 安装（不是桌面版）、DSH **`0.2.3-alpha.2`**、`dsh-triage@0.3.12`、`dsh` 不在 profile 内（profile 只装插件）。

**现象**：`dsht why` 稳定 **3/3** 报 warn，头部 `dsh 0.2.3-alpha.2 (inferred)`，三个包被判「未找到」：

- `@deepseek-ai/dsh-base`
- `@deepseek-ai/dsh-web-app`
- `@deepseek-ai/dsh-experimental-session-search`

**这三个包确实存在**，位置是嵌套的：

```
<prefix>/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-base
<dsh-home>/profiles/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-base
```

---

## 2. 根因（代码层，逐行）

| 位置 | 现状 | 后果 |
|---|---|---|
| `packages/core/src/env.ts:89-94` `kernelAnchorRoots()` | 含 `join(anchor.dshDir, 'node_modules')` 与 `anchor.nodeModules` | 这两个根**本可以**覆盖嵌套层 |
| `packages/core/src/env.ts:272` | `const kernelRoots = anchor.source === 'kernel' ? kernelAnchorRoots(anchor) : []` | **`inferred` 布局下 kernelRoots 恒为空** |
| `packages/core/src/env.ts:273` | `paths = [...kernelRoots, profileNodeModules, sharedNodeModules]` | 嵌套层 `<...>/@deepseek-ai/dsh/node_modules` 不在 paths 里 |
| `packages/plugin/src/load.ts:119-134` `moduleRoots()` | `for (const root of env.kernelRoots ?? []) add(root, 'kernel')` | kernelRoots 空 → 嵌套根不进解析 |
| `packages/plugin/src/load.ts:169-175` | `resolvePackageDir` 返回 null → push error | 误报，且文案写 "no copy was found in the profile, the shared layer, **or the kernel**" |

**为什么会走到 `inferred`**：`resolveKernelAnchor()`（`env.ts:108-156`）按入口祖先链找 `node_modules/@deepseek-ai/dsh`；在全局安装布局下先命中 `<dsh-home>/profiles/node_modules`（共享缓存），该 root 在 `known` 集合里 → `isCache()` 为真 → `source: 'inferred'`。这个判定**是对的**（见 `env.ts:115-122` 的注释：把缓存叫 kernel 是更大的谎）。

**真正的缺陷是下一步**：`inferred` 的 anchor 仍然有有效的 `dshDir`（`<shared>/@deepseek-ai/dsh`），它下面的 `node_modules` 就是内核自带 bundle 的真实位置；但因为 `source !== 'kernel'`，这一层被整个丢掉。

---

## 3. 判据（实现必须满足）

- **C1 加法而非升格**：`inferred` 布局下，`<anchor.dshDir>/node_modules` **可以**作为额外解析根被搜索；但 provenance **不得**升格为 `kernel` —— `dshSource` 仍标 `inferred`（缓存副本就是缓存副本）。bundle 层的 provenance 用 M16-C5 的既有三值，nested root 按所在缓存标 `profile` / `shared`。
- **C2 kernel 布局零变化**：`source === 'kernel'`（桌面壳 asar / `process.argv` 命中内核）的搜索根与 verdict **逐字节不变**。
- **C3 只做加法、不猜**：原有 `profileNodeModules` / `sharedNodeModules` 的顺序与语义不变；新根作为「另一个解析根」追加，找不到仍返回 `null`，不合成路径。
- **C4 文案不许说假话**：`kernelRoots` 为空时，错误文案**不得**声称查过 kernel；必须能区分「kernel root unresolved（只查了 profile 与 shared）」与「三处都查过」。
- **C5 不改 admission**：只改变「包能否被解析到」的输入；`admission.ts`、四桶、D5 阈值、金标一字不动。
- **C6 来源标签不变**：`dshSource` 保持 `inferred`；一屏 `(inferred)` 标签不变。不能因为搜到了嵌套层就把它叫 `kernel`。

---

## 4. 负对照（实现时要能各自真红）

| ID | 构造 | 期望 |
|---|---|---|
| **N1** | inferred 布局：`dsh` 在 shared，三个 bundle 嵌在 `dsh/node_modules` | 修复前：`kernelRoots: []` + 三个 `row-missing`；修复后：解析到、`provenance: inferred`、不再 warn |
| **N2** | kernel 布局（asar 或 argv 命中） | 修复前后 verdict / 搜索根**逐字节相同** |
| **N3** | 把修复写成「inferred 也标 kernel」 | provenance 断言必须红 |
| **N4** | kernelRoots 为空时文案仍写 "or the kernel" | 文案断言必须红 |
| **N5** | `<anchor.dshDir>/node_modules` 不存在 | 仍返回 `null`，不猜、不合成 |

---

## 5. 边界（如实写）

1. **报告者是 alpha 通道**（`0.2.3-alpha.2`）：按 `BS-65` 我们**不判、不引用 alpha 作为兼容基线**；但本条讲的是**目录布局**，与版本号无关，布局分析成立。
2. **本机无法直接复现**：本机是 Windows 桌面壳 `kernel-asar`（`audit-2026-11-19T09-25-00.000Z.json`：79 verdict 全 unknown / 0 denied），不是 Linux 全局安装的 `inferred` 布局。验证只能靠**构造布局**（纯函数 + 沙盒 fixture），不能声称「在报告者的机器上复现过」。
3. **这是 issue #1 的第二次报告**：第一次（桌面壳 bundle 漏判）由 R91/R101/R102 修过（补 kernel root）；本条指出**同一缺陷在 inferred 布局下走不到**。修复应沿用「只做加法」的形状，不推翻 M11/M14/M16。
4. **不是新功能**：这是「归因」在 mission 内的输入修正，不是加命令或改判据语义。

---

## 6. 验收（实现那一轮的出口）

- `pnpm run verify` 全绿 + `gate.mjs --mutate` 10/10；
- N1–N5 各自真红后逐字节还原；
- 一台**真实 Linux 全局安装**的 `dsht why` 读数（若拿不到，如实写 `unmeasured`，不许说「已修复」）；
- 一屏文案在 `kernelRoots` 为空时不再出现 "or the kernel"；
- `audit` 的 `dshSource` 仍是 `inferred`。

---

## 7. 实施记录（R130，2026-11-29）

**落地形状（只做加法）**

- `packages/core/src/types.ts`：新增 `EnvFingerprint.inferredRoots?: readonly { root: string; provenance: 'profile' | 'shared' }[]`。只在 anchor 为 `inferred` 且 `dshDir` 可读时出现；kernel / unresolved **不新增 key**，所以这两种指纹的 JSON 与旧版逐字节相同（C2）。
- `packages/core/src/env.ts`：`inferredRoots = [{ root: join(anchor.dshDir, 'node_modules'), provenance: sameRoot(anchor.nodeModules, profileNodeModules) ? 'profile' : 'shared' }]`；`paths = [...kernelRoots, ...inferredRoots, profileNodeModules, sharedNodeModules]`。`moduleRoots()` 用同一顺序（kernel → inferred → profile → shared），避免 layer 与 row 各看一套。
- `packages/plugin/src/load.ts`：`moduleRoots()` 在 kernelRoots 之后加 `env.inferredRoots`，带缓存 provenance；缺失 bundle 文案抽成 `missingBundleMessage(name, { kernel, inferred })` —— kernelRoots 为空时写 `(the kernel root is unresolved)`，不再出现 "or the kernel"。
- `packages/core/src/redact.ts`：新字段是绝对路径，按 `kernelRoots` 同一规则脱敏。
- **未动**：`admission.ts`、四桶、D5 三个阈值、`data/gold/`（C5）。

**证据**

| 项 | 结果 |
|---|---|
| N1–N5 | 先写真红：N1/N3/N4 红（`inferredRoots` 不存在 / provenance / 文案），N2/N5 作为 kernel 零变化与防合成守卫；实现后 `node --test tests/unit/kernel-resolution.test.ts` **19/19** |
| 变异对照 | `mutation-controls-2026-11-29T18-13-01.900Z.json` **30/30**（新增 M18-N1..N5；同轮抓到 M11-N1、M11-N1/N7、M11-N6 三条 `from` 被本轮改动弄陈旧，27/30 的成因如实写、修正后 30/30） |
| 构造布局（修前） | `audit-2026-11-29T18-12-44.101Z.json`：`dshSource: inferred`、`kernelRoots: []`、`scanned.bundles: 0`、3 条 "no copy was found … or the kernel" |
| 构造布局（修后） | `audit-2026-11-29T18-12-55.423Z.json`：3 bundle / 3 行 / 0 error、`inferredRoots: [{ provenance: 'shared' }]`、`dshSource: inferred` |

**验收口径**

- `pnpm run verify` **1016 测试 / 10 门 ALL GREEN**；`gate.mjs --mutate` **10/10**。
- 一台**真实 Linux 全局安装**的 `dsht why` 读数：**`unmeasured`**。本机是 Windows 桌面壳 `kernel-asar`；WSL 里只有挂载的 Windows npm，没有 Node 工具链。构造布局不是报告者的机器，**不声称已在他的环境复现**（`BS-78`）。
- 发版后请报告者复跑；回复由 `agent-promotion` 发，本仓只交事实包与草稿。
