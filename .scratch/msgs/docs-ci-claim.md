docs: README 的 CI 说明改成事实——workflow 还没在 GitHub 生效的位置

GitHub 只识别仓库根目录的 .github/workflows/，而 ci.yml 现在位于
campus-life/.github/workflows/，仓库根只有 campus-life/，所以 Actions 从未运行过
（/actions/runs 的 total_count 是 0）。原句「GitHub Actions 自动运行核心逻辑、
语法与构建检查」不成立，这里改成写明 CI 关卡在哪、为什么还没自动跑起来。

把 workflow 挪到仓库根才会真正开始把关，那是另一件事，本提交没做。

Co-Authored-By: Claude Code <noreply@anthropic.com>
