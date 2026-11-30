<!-- facts: docs/copy/facts/2026-11-30-issue1-windows-custom-asar.md -->

# issue #1 · 2026-11-30 reply draft（未发布）

> **状态**：`draft` · 未发。回帖权归 `agent-promotion`；本仓只交事实包与草稿。
> **语言**：中文（贴到本仓 issue #1）。
> **边界**：Linux 侧是报告者的实测，不是我们的；Windows 默认发现尚未实现，不承诺版本。

<!-- paste:start -->
谢谢这两条实测，信息很完整。分开看：

**1）Linux 全局 npm（本 issue 最初的环境）**

你的 0.3.13 读数确认了修复：0 WARN / 0 BLOCK，0.3.12 那三条 "listed in dsh.profile.bundles but not installed under the profile" 已消失；`dsh-base` / `dsh-experimental-session-search` 变成 UNKNOWN 是因为它们没有 DSH 版本声明，说明包已经解析到了。这跟我这边构造布局的 before/after 一致。谢谢你按两套布局分别跑，这比只在一套上确认有用得多。

**2）Windows 自定义安装（`E:\deepseekharness`）**

这个缺口在代码里确认了：默认探测只查 `%LOCALAPPDATA%\Programs\DeepSeek Harness\resources\app.asar` 和 `%PROGRAMFILES%\DeepSeek Harness\resources\app.asar`，不含自定义盘符/目录。`DSH_TRIAGE_ASAR` 本来就是给这种情况的手动后备，但确实没写进 README —— 这是我的疏漏，已在仓库的根 README 和 npm 页补上（下一次发版才会到 npm 页面）。

你提的默认发现方向我同意：从 Windows 卸载注册表项（`DisplayName` / `InstallLocation` / `DisplayIcon`）和 `where dsh` / `dsh.cmd` 的祖先路径推导 `resources\app.asar`；标准两处仍排在最前，`DSH_TRIAGE_ASAR` 仍最优先，找不到 / 读不到都不猜。这会改变内核来源与 verdict，属于判据轮；我会先写 spec 和负对照，再实现，不先承诺版本。

`runtime.json` 的 `0.2.1-rc.2` 与 asar 的 `0.2.0-rc.2` 不一致，我们只并列记录、不拿 `runtime.json` 当版本源（M14-C5）；这条不需要额外动作。

如果你方便，补一句 `where dsh` / `where dsh.cmd` 的输出，以及 `E:\deepseekharness` 是安装器选的还是手动拷的 —— 这决定默认发现要不要读卸载注册表，还是只追 PATH。

这不是你那台机器的实测，是你贴的读数；我们只核对了代码行。
<!-- paste:end -->
