# Changelog

本文件遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)。

## [Unreleased]

### Added

- 初始仓库骨架：治理引用、agent 契约、发布 / 回滚规范与本地台账。
- 布局探针迁入 `scripts/inspect-exhibit.mjs`，可在 fresh clone 中运行。
- 最小 CI：`.github/workflows/ci.yml`（install→test→check:layout→build；push main / PR / 手动触发）。
- pre-push 钩子接入质量门禁（`npm test` + `npm run check:layout`）；`npm install` 经 `scripts/setup-hooks.mjs` 条件接线 `core.hooksPath=.githooks`，fresh clone 自动生效。
- `src/packedLayout.js`：把每件展品的投影包围盒当卡片做逐行装箱（高度降序 + id 稳定排序、固定留白、目标行宽随视口宽高比缩放），返回以原点为中心的格子；附 `tests/packedLayout.test.js`（不重叠、确定性、128 件上限、窄视口更高）。

### Changed

- 导入 GLB 的展开态由“沿质心径向推开”改为“2D 装箱格 + 统一抬升”：同轴部件不再叠在一条射线上，128 件也能逐件落格；`tests/objectRecipe.test.js` 的旧断言改为校验格子互不重叠。
- 展开改为两段式：0–45% 先按分组（无分组时按层序）散到半径 0.48 的环上，45–100% 再从环位插值到装箱格；`getLayerPosition` 新增可选 `ctx`，不传时仍是线性插值，`audit`/CLI 行为不变。
- 拆解态操作模式：`progress ≥ 80%` 锁旋转、左键/单指改平移，回落到 `78%` 恢复轨道旋转；`data-explode-mode` 与提示文案（“拖动平移/拖动旋转”）同步。
- 拾取兜底：射线未命中时按 8 角点投影矩形兜底（点击 12 px、hover 24 px），悬停显示 pointer 光标并写 `data-hover`，拖拽中不触发。
- 自动旋转：开启后先等 3 秒无交互再转，拖拽/滚轮立即暂停并重新计时，起转 600 ms 内线性缓入；`data-auto-rotate` 输出 `off/waiting/running`。



### Fixed

- `ARCHITECTURE.md` 按实测修正：根级文件数 10→11、移除不存在的 `.github/dependabot.yml` 引用、生成日期复核到 2026-11-06。
