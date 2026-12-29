> **状态：暂时归档（Temporary Archive）｜2026-12-29**
>
> 本仓库处于 GitHub 只读归档状态。这是**暂时归档**，不是永久归档，也不代表项目终止。
> 归档期间，代码、提交历史以及已有的 Release / Pages 保持可访问；公开仓可克隆、Star、Fork，私有仓仅限现有协作者。不能提交代码、发起 Issue / PR、评论或发布新版本。
> 恢复开发时，由仓库所有者解除归档（unarchive），更新本声明，并同步修改治理台账中的 `lifecycle`。
> 治理口径见 [ReSerendipity/.github 治理规范 §15.7](https://github.com/ReSerendipity/.github/blob/main/governance/REPOSITORY_GUIDELINES.md)。
# 解物志 · Object Atlas

> 治理规范：[ReSerendipity/.github/governance](https://github.com/ReSerendipity/.github/tree/main/governance)
>
> 治理定位：`delivery=service`、`lifecycle=archived`、`distribution=none`（公开仓，暂时归档；以 `governance/desired-state.json` 为准）。

把食物与日常物件拆成可旋转、可展开的 3D 图鉴，最终构建为单文件 HTML。

## 功能

- **图鉴浏览**：内置展品在「合拢态 / 展开态」间切换，支持旋转、缩放与部件点选。
- **页内搭建台**：导入 / 替换模型 → 新建展品 → 加件 → 一键落稳 → 一键展开 → 体检 → 预览 → 加入图鉴或导出 JSON。
- **GLB 接入**：支持 Draco / KTX2 / meshopt 压缩资源与多部件拆分。
- **本地存档**：图鉴与草稿保存在浏览器本地，不上传。

## 快速开始

```bash
npm install
npm test                 # 单元测试（node:test）
npm run build            # 生成 dist/index.html（构建产物不入库）
npm run clean            # 将构建缓存和 node_modules 移入用户目录备份
npm run clean -- --dry-run
npm run test:clean       # 清理器临时目录安全性测试
npm start                # 本地预览
npm run check:layout     # 展品布局探针（硬门禁，0 红灯才算通过）
npm run test:browser     # 浏览器验收与截图，输出到 output/（不入库）
```

动画调试：运行 `npm start` 后打开 `http://127.0.0.1:4173/?debug=animation`，可查看实时进度、目标、阶段、操作模式与自动旋转状态；配置说明见 [`docs/animation.md`](docs/animation.md)。

## 目录

| 路径 | 作用 |
|---|---|
| `src/` | 页面、查看器、配方与布局审计规则 |
| `tests/` | 单元测试、浏览器验收脚本与 GLB 夹具 |
| `scripts/build.mjs`、`scripts/serve.mjs` | 单文件构建与本地预览；对应 `npm run build` / `npm start` |
| `scripts/inspect-exhibit.mjs` | 展品布局探针 CLI |
| `docs/` | `animation.md`（动画配置）、`agent-contract.md`（公开契约）、`release-governance.md`（发布 / 回滚规范）与 [`CREDITS.md`](docs/CREDITS.md)（素材与许可） |
| `dist/`、`output/` | 构建与验收产物，均不入库 |

## 治理

- 本地 `AGENTS.md`、`.qoder/` 仅本地保留，不入库；`local/agents/GOTCHAS.md` 与 `local/agents/REVISION_LOG.md` 按白名单入库，其余 `local/agents/**` 不入库。
- 私有仓且无远端部署；`.github/workflows/release.yml` 的 tag 驱动发布链已存在，但尚无首个已推送的 `v*` tag / Release，首次对外分发尚未发生。发布与回滚按 [`docs/release-governance.md`](docs/release-governance.md) 执行；首个 Release 人工发布后再更新 `distribution` 口径。
