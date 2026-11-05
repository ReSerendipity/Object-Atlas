# 架构 — Object-Atlas

> 治理定位：`delivery=service`、`lifecycle=active`（`governance/desired-state.json`）。
> 本文按 2026-11-06 的实际目录结构生成；数据流与边界须由维护者在实现变更时同步复核。

## 1. 定位

把食物与日常物件拆成可旋转、可展开的 3D 图鉴，最终构建为单文件 HTML。

## 2. 组件与依赖方向

```text
应用层：src/ (12)
工具层：scripts/ (2)
测试层：tests/ (24)
支撑层：docs/ (2)、.github/ (2)
其他层：.githooks/ (1)
根级层：根级文件 (11)
```

| 组件 | 目录 | 文件数 | 代表文件 |
|---|---|---|---|
| `tests` | `tests/` | 24 | `tests/assets.test.js`, `tests/audit.test.js`, `tests/browser.mjs` |
| `src` | `src/` | 12 | `src/assets.js`, `src/audit.js`, `src/builder.js` |
| 根级文件 | `/` | 11 | `.editorconfig`, `.gitattributes`, `.gitignore` |
| `docs` | `docs/` | 2 | `docs/agent-contract.md`, `docs/release-governance.md` |
| `.githooks` | `.githooks/` | 1 | `.githooks/pre-push` |
| `scripts` | `scripts/` | 2 | `scripts/inspect-exhibit.mjs`, `scripts/setup-hooks.mjs` |

依赖方向：入口层（应用 / 页面）调用领域层（业务模块），领域层依赖基础设施层（脚本、配置、模型资产）；反向引用不允许。

## 3. 数据流

条目数据 → 构建脚本渲染 3D 模型与图鉴页 → 输出单文件 HTML。

## 4. 外部依赖

| 依赖 | 用途 | 不可用时 |
|---|---|---|
| Node.js / npm | 构建脚本 | 无法产出单文件 HTML |

## 5. 边界与非目标

- 不承担其他仓的职责；跨仓协作只走文档与接口约定。
- 运行时不把密钥写入仓库或日志。
- 不入库：密钥 / token / 口令 / 连接串、本机绝对路径、`local/` 与 `AGENTS.md`、构建产物。
- 治理正文只在 `ReSerendipity/.github/governance`，本仓不复制规则正文。

## 6. 变更影响面

| 改什么 | 必须同步 | 由谁校验 |
|---|---|---|
| 目录结构 / 入口 | 本文「组件与依赖方向」与「数据流」 | 维护者 |
| CI 与门禁 | 本仓 `README.md` 的测试命令；`.github/workflows/ci.yml` 与 `.githooks/pre-push` 保持同一命令序列；治理仓 §20 远端载体口径 | `audit-drift.py` |
| 依赖清单 | 锁文件 `package-lock.json`（漏洞扫描载体待立项，尚无 `.github/dependabot.yml`） | 维护者 |
| README 展示图 | §8.1 真实性红线（图必须来自真实运行） | 治理仓 `readme-image-provenance` |
