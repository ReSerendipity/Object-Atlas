# 架构 — Object-Atlas

> 治理定位：`delivery=service`、`lifecycle=active`（`governance/desired-state.json`）。
> 本文按 2026-12-05 的实际目录结构复核；数据流与边界须由维护者在实现变更时同步复核。

## 1. 定位

把食物与日常物件拆成可旋转、可展开的 3D 图鉴，最终构建为单文件 HTML。

## 2. 组件与依赖方向

```text
应用层：src/ (13)
工具层：scripts/ (4)
测试层：tests/ (25)
支撑层：docs/ (5)、.github/ (3)
其他层：.githooks/ (1)
根级层：根级文件 (11)
```

| 组件 | 目录 | 文件数 | 代表文件 |
|---|---|---|---|
| `tests` | `tests/` | 25 | `tests/assets.test.js`, `tests/audit.test.js`, `tests/browser.mjs` |
| `src` | `src/` | 13 | `src/assets.js`, `src/audit.js`, `src/builder.js` |
| 根级文件 | `/` | 11 | `.editorconfig`, `.gitattributes`, `.gitignore`, `package-lock.json` |
| `docs` | `docs/` | 5 | `docs/animation.md`, `docs/agent-contract.md`, `docs/release-governance.md`, `docs/CREDITS.md` |
| `.githooks` | `.githooks/` | 1 | `.githooks/pre-push` |
| `scripts` | `scripts/` | 4 | `scripts/build.mjs`, `scripts/serve.mjs`, `scripts/inspect-exhibit.mjs`, `scripts/setup-hooks.mjs` |

依赖方向：入口层（应用 / 页面）调用领域层（业务模块），领域层依赖基础设施层（脚本、配置、模型资产）；反向引用不允许。

## 3. 数据流

```text
index.html + src/main.js + src/style.css
  → esbuild 打包 JS/CSS
  → 内联 Three.js、Draco、Basis
  → dist/index.html
  → scripts/serve.mjs（127.0.0.1）或直接 file:// 打开
```

运行期：

```text
内置 recipes / 本地 IndexedDB / JSON / GLB
  → validateRecipe / AssetLibrary
  → main.applyRecipe
  → viewer.load
  → animate + getLayerPosition(progress, explodeCtx)
  → Three.js 场景与 UI 状态
```

`viewer.load()` 先在局部变量中构建新场景与爆炸上下文，成功后才提交状态；`updateLayer()` 会重建上下文并按当前进度重算所有层。页面体检与 CLI 共用 `src/audit.js`。

## 4. 外部依赖

| 依赖 | 用途 | 不可用时 |
|---|---|---|
| Node.js / npm | 构建脚本 | 无法产出单文件 HTML |
| Three.js | 运行时渲染、GLB 与压缩纹理解码 | 无法显示三维场景 |
| esbuild | JS/CSS 单文件打包 | 无法生成内联产物 |

## 5. 边界与非目标

- 不承担其他仓的职责；跨仓协作只走文档与接口约定。
- 运行时不把密钥写入仓库或日志。
- 不入库：密钥 / token / 口令 / 连接串、本机绝对路径、`AGENTS.md`、构建产物；`local/` 仅两份维护台账按白名单入库，其余内容不入库。
- 治理正文只在 `ReSerendipity/.github/governance`，本仓不复制规则正文。

## 6. 变更影响面

| 改什么 | 必须同步 | 由谁校验 |
|---|---|---|
| 目录结构 / 入口 | 本文「组件与依赖方向」与「数据流」 | 维护者 |
| CI 与门禁 | 本仓 `README.md` 的测试命令；`.github/workflows/ci.yml` 与 `.githooks/pre-push` 保持同一命令序列；治理仓 §20 远端载体口径 | `audit-drift.py` |
| 依赖清单 | 锁文件 `package-lock.json`（漏洞扫描载体待立项，尚无 `.github/dependabot.yml`） | 维护者 |
| README 展示图 | §8.1 真实性红线（图必须来自真实运行） | 治理仓 `readme-image-provenance` |
| 动画常量 / 接线 / 调试入口 | `docs/animation.md`、`tests/viewer.test.js`、`tests/browser.mjs` | `npm test` + `npm run test:browser` |
| GLB 容器与外链策略 | `src/assets.js`、`tests/assets.test.js` | `npm test` + 浏览器 0 外链请求断言 |
