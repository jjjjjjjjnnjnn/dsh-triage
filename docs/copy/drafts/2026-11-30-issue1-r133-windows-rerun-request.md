<!-- facts: docs/copy/facts/2026-11-30-issue1-r133-windows-rerun-request.md -->

# issue #1 · 2026-11-30 复跑请求（未发布）

> **状态**：`draft` · 未发。回帖权归 `agent-promotion`；本仓只交事实包与草稿。
> **语言**：中文（贴到本仓 issue #1）。
> **边界**：报告者的机器上还没验过；不声称默认发现已修好。

<!-- paste:start -->
0.3.14 / 0.3.15 已发布。0.3.14 实现了你提的默认发现方向：Windows 上标准两处都不存在时，会从卸载注册表项（`DisplayName` 含 `DeepSeek Harness`）与 `where dsh` / `dsh.cmd` 的祖先目录（最多 3 层）找 `resources\app.asar`；显式 `DSH_TRIAGE_ASAR` 仍最优先，标准两处仍排在最前，只有真实默认 home 才会触发发现。0.3.15 只改文档，把 npm 页上「自动发现尚未实现」那句改对。

如果你方便，在 `E:\deepseekharness` 那台机器上升级到 `dsh-triage@0.3.15`，**不要**设置 `DSH_TRIAGE_ASAR`，然后贴两段：

1. `dsht why --profile desktop` 的头部与那 2 条 `kernel root is unresolved` 是否还在；
2. `dsht env --profile desktop --json` 里的 `dshSource` / `kernelProbe.state` / `kernelProbe.path` / `runtimeJsonVersion`（可选再贴 `where dsh` / `where dsh.cmd`）。

以上是仓内构造/注入与解析层的验证，不是你那台机器的实测；0.3.15 是否修好，需要你的默认读数才能确认。谢谢。
<!-- paste:end -->
