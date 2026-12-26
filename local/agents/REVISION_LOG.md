# REVISION_LOG（自进化修订记录）

> 本文件由自进化协议维护：每次更新根 `AGENTS.md` 后追加一行，不删不改历史行。
> 路径优先 `local/agents/REVISION_LOG.md`；存量 `docs/agents/REVISION_LOG.md` 视为历史分片。
> 顶部「自进化版本」必须与最后一行版本对应；有 `scripts/check_revision_log.py` 的仓继续用机械闸。

| 自进化版本 | 日期 | 触发原因 | 更新内容摘要 | 对应项目版本 | 已校验 |
| :---: | ---------- | --- | --- | :---: | :-: |
| v1.0 | YYYY-MM-DD | 初始化台账 | 建立 GOTCHAS / REVISION_LOG 标准表头 | 当前版本 | — |
| v1.1 | 2026-11-01 | 同步治理 §17 自主收口条款（ADR-0015） | 根 AGENTS.md §6 增「提交 / 推送 / 合并 / CI 监控在任务结尾自主完成，不询问用户」一行 | — | ✅ |
| v1.2 | 2026-11-06 | 本轮整改（2026-11-05 夜单：门禁接线 / 建 CI / E2E 重跑 / 架构漂移 / hooksPath 入库） | §1.2 按实测改读本机说明（无 local/README.internal.md）；§3、§4、§5 更新为「pre-push 钩子强制门禁 + ci.yml 远端兜底」 | — | ✅ |
| v1.3 | 2026-12-05 | 发布状态与脚本目录治理 | §5 改为「release workflow 已存在、尚无首个已推送 tag / Release」；补充 `scripts/build.mjs` / `scripts/serve.mjs` 与 `docs/CREDITS.md` | — | 160 tests + layout + build + HTTP 200 |
