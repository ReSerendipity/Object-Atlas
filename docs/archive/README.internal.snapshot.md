> **归档快照说明（2026-12-29）**：本文件原为本地 `local/README.internal.md`（按治理 ADR-0019 不入库）。删除本地目录前未单独上传，现从远端 Git 历史最后一次跟踪版本（提交 `0971b52`，2026-12-05 解除跟踪前）恢复并保存于此，仅作资料留存；文中「私有仓 / 未发布」等状态描述已过时，当前状态见根 README（Public + 暂时归档）。

# Object-Atlas 对内维护说明

> 本仓是私有单文件交互图鉴项目；对外入口见根 `README.md`。
> 发布前的主要真值文件、布局规则和本机测试口径如下。

## 项目定位与状态

- 用 Three.js 展示和编辑可旋转、可展开的食物与物件图鉴。
- 私有仓，无远端部署；首次对外分发前才按发布规范建立 Release 链。
- 最终构建目标是单文件 `dist/index.html`。
- 展品配方和布局判据分别有唯一来源，不允许在页面、脚本和文档中复制多套规则。

## 目录与真值源

- 页面与查看器：`src/`。
- 展品配方：`src/recipes.js`。
- 布局判据：`src/audit.js`。
- 单元测试、浏览器验收、GLB夹具：`tests/`。
- 布局探针：`scripts/inspect-exhibit.mjs`。
- 发布与回滚规范：`docs/release-governance.md`。
- 构建产物：`dist/`。
- 浏览器截图与验收产物：`output/`。
- 两者均不入库；`node_modules/` 和本地 agent 目录同样不入库。

## 常用验证

```powershell
npm install
npm test
npm run check:layout
npm run build
npm run test:browser
npm start
```

- 提交前至少跑 `npm test` 和 `npm run check:layout`。
- 改布局时同时核对页面和 CLI探针，不能只修改其中一端。
- 改构建时核对单文件产物是否保留无外部资源依赖。
- 浏览器验收产物只写 `output/`，不得把截图误当源码提交。

## 已知边界

- 浏览器本地存档不上传服务器；草稿、图鉴和导入数据以浏览器本地存储为准。
- GLB 可能包含 Draco、KTX2 或 meshopt 压缩资源；布局探针需验证实际装载和分件边界。
- 私有仓暂不承诺公开 URL、Pages 或 GitHub Release。
- 首次发版前先完成发布规范、资产校验和回滚步骤。
