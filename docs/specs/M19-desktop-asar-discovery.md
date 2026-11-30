# M19 · 自定义桌面安装的 `app.asar` 默认发现

> **状态**：`implemented`（R133，2026-11-30；判据 `accepted` 于 R132，实现记录见 §6）
> **提出**：R132（2026-11-30），依据是 issue #1 的报告（`CyrusCCSY`，2026-11-30T06:01:26Z 评论 `7270227423`）
> **轮型**：**判据轮**（会改变 `kernelProbe` 的来源与 `dshSource`，进而改变 verdict）
> **本文件不改 admission、四桶、D5 或金标**；它只定义「从哪里找桌面版的 `app.asar`」。

---

## 1. 问题（可复现）

报告者的 Windows 桌面版装在 **`E:\deepseekharness`**，`app.asar` 在
`E:\deepseekharness\resources\app.asar`；`%LOCALAPPDATA%\Programs\DeepSeek Harness` 与
`%PROGRAMFILES%\DeepSeek Harness` 两处默认路径都没有 asar。

默认探测下：

- `dsht why --profile desktop` 头部 `dsh unknown`；
- 2 条 WARN（`dsh-base` / `dsh-web-app`，文案 `kernel root is unresolved`）；
- 25 条 UNKNOWN（「运行时版本未知」）；
- `env --json`：`dshSource=unresolved`、`kernelProbe.state=absent`、`path=null`、`runtimeJsonVersion=0.2.1-rc.2`。

仅在本进程设置 `DSH_TRIAGE_ASAR=E:\deepseekharness\resources\app.asar` 后：

- `0.2.0-rc.2 (kernel-asar)`、`kernelProbe.state=read`；
- 2 条 WARN 清零；27 bundles / 249 loader rows / 212 import targets；
- 剩余 96 条 UNKNOWN 都是 `admission-unconstrained` / `admission-row-scope`（插件未声明区间），与「宿主找不到包」不同。

**代码核对成立**：`packages/core/src/kernel-probe.ts:43-60` 的 `candidatePaths()` 只检查两处标准路径；`DSH_TRIAGE_ASAR` 在 `:47` 读取，但此前未写进 README（R132 已补）。

---

## 2. 判据（实现必须满足）

- **C1 显式最优先**：`asarPath`（调用方）与 `DSH_TRIAGE_ASAR` 的优先级不变；给了显式路径就只读它，不做默认发现。
- **C2 标准路径不变**：`%LOCALAPPDATA%\Programs\DeepSeek Harness\resources\app.asar` 与
  `%PROGRAMFILES%\DeepSeek Harness\resources\app.asar` 仍是默认候选的**前两位**，顺序与含义不变。
- **C3 有界发现**：在标准两处都不存在时，允许从以下来源**追加**候选路径：
  - Windows 卸载注册表项 `HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall`、
    `HKLM\Software\Microsoft\Windows\CurrentVersion\Uninstall`（含 `WOW6432Node`）中
    `DisplayName` 匹配 `DeepSeek Harness`（大小写不敏感）的项：取 `InstallLocation` 或
    `DisplayIcon` 的目录，拼 `resources\app.asar`；
  - `where dsh` / `where dsh.cmd` 的结果：从该路径向上最多 3 层，检查 `resources\app.asar`。
  - **禁止**盘符通配扫描、递归搜索用户目录、读取与上述键无关的注册表数据。
- **C4 不猜**：追加的候选必须 `existsSync` 才进入读取；不存在就忽略，不合成路径；存在但不可读仍记 `unreadable`，不退回「absent」。
- **C5 作用域不变**：默认发现仍只对「真实默认 home」生效（`DSH_HOME` 未覆盖且 `dshHome` 是账户自己的 `~/.dsh`）；fixture / CI / 沙盒 pin 了 home 时行为不变，显式 `asarPath` / `DSH_TRIAGE_ASAR` 仍可在任何 home 使用。
- **C6 非 Windows 不变**：`process.platform !== 'win32'` 时没有注册表 / `where` 发现，候选与 verdict 与旧版逐字节相同。
- **C7 只换来源**：`runtime.json` 仍只并列记录（M14-C5），不因发现成功就改成版本源；`admission.ts`、四桶、D5、金标一字不动。

---

## 3. 负对照（实现时要能各自真红）

| ID | 构造 | 期望 |
|---|---|---|
| **N1** | 注册表项 `DisplayName=DeepSeek Harness`、`InstallLocation=E:\deepseekharness` | 追加 `E:\deepseekharness\resources\app.asar`，能读到 `kernel-asar` |
| **N2** | `where dsh` 返回 `E:\deepseekharness\dsh.cmd` | 从祖先拼出 `resources\app.asar`，能读到 |
| **N3** | 同时存在 `DSH_TRIAGE_ASAR` 与注册表项 | 只读显式路径；发现逻辑不运行 |
| **N4** | 标准两处存在 asar | 仍先用标准路径，顺序/读数逐字节不变 |
| **N5** | 注册表项指向不存在的目录 | 候选被忽略，不合成路径；结果仍是 `absent`（不是 `unreadable`） |
| **N6** | 发现的 asar 存在但损坏 | `unreadable` + 文件级 detail；不退回 `absent`、不猜版本 |
| **N7** | `DSH_HOME` 覆盖 / fixture home | 不读注册表、不跑 `where`，行为与旧版相同（C5） |

---

## 4. 边界（如实写）

1. **本机没有自定义桌面安装**：只能构造注册表 / `where` 输出与 asar 夹具；不声称在报告者的 `E:\deepseekharness` 上跑过。
2. **Windows 专有**：注册表与 `where` 是 Windows 行为；Linux/macOS 仍走原有路径（无桌面 asar）。
3. **`DSH_TRIAGE_ASAR` 仍是手动后备**：M19 不删除它；它继续用于测试、非标准 home 和发现失败时的显式指定。R132 已把它写进 README。
4. **版本不一致不是缺陷**：asar 的 `0.2.0-rc.2` 与 `runtime.json` 的 `0.2.1-rc.2` 只记 `disagrees: true`，两者都不被选中。
5. **这不是新功能**：它是「内核来源」的输入修正，不加命令、不改判定语义。

---

## 5. 验收（实现那一轮的出口）

- `pnpm run verify` 全绿 + `gate.mjs --mutate` 10/10；
- N1–N7 各自真红后逐字节还原；
- 报告者在 `E:\deepseekharness` 上的默认 `dsht why` 读数（若拿不到，如实写 `unmeasured`，不许说「已修复」）；
- 标准路径 / 非 Windows / fixture home 的读数与旧版逐字节相同；
- `admission.ts` / 四桶 / D5 / `data/gold/` 一字未动。

---

## 6. 实施记录（R133，2026-11-30）

- **文件**：只改 `packages/core/src/kernel-probe.ts`（新增 `KernelDiscoveryInput`、`discoveredWindowsCandidates()`、`parseUninstallEntries()`、`readWindowsInstallLocations()`、`readWindowsDshExecutables()`）与 `tests/unit/kernel-probe.test.ts`；`env.ts` 的调用签名不变。
- **顺序**：`asarPath` → `DSH_TRIAGE_ASAR` → 标准两处（`%LOCALAPPDATA%\Programs\DeepSeek Harness`、`%PROGRAMFILES%\DeepSeek Harness`）→ 仅在标准两处都不存在时，`win32` + 真实默认 home 才追加发现（C1/C2/C3/C5/C6）。
- **注册表**：只查三个 `Uninstall` 键；只读 `DisplayName` / `InstallLocation` / `DisplayIcon`；`DisplayName` 大小写不敏感匹配 `DeepSeek Harness`；优先 `InstallLocation`，否则取 `DisplayIcon` 的目录（清洗引号与 `,0` 图标索引）。
- **启动器**：`where dsh` / `where dsh.cmd` 的结果，从所在目录向上最多 3 层（含自身目录）找 `resources\app.asar`；找不到即忽略。
- **存在性**：发现的候选只有 `existsSync` 为真才进入读取；不存在就忽略，`absent` 不变成 `unreadable`；存在但损坏仍是 `unreadable`（C4）。
- **负对照**：N1–N7 与两条真实解析对照共 **18/18**（`tests/unit/kernel-probe.test.ts`）；变异对照 **38/38**（含 M19-N1..N7 与 C6）；真实 `reg query` 只读自检在本机 HKCU 命中 `C:\Users\rongj\AppData\Local\Programs\DeepSeek Harness`。
- **未测**：报告者的 `E:\deepseekharness` 默认读数（本机只有标准安装）；Linux / macOS 仍走旧路径（C6）。
- **边界**：`runtime.json` 仍只并列记录（C7）；`admission.ts` / 四桶 / D5 / `data/gold/` 一字未动。
