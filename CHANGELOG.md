# Changelog

本文件遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)。

## [Unreleased]

### Added

- 初始仓库骨架：治理引用、agent 契约、发布 / 回滚规范与本地台账。
- 布局探针迁入 `scripts/inspect-exhibit.mjs`，可在 fresh clone 中运行。
- 最小 CI：`.github/workflows/ci.yml`（install→test→check:layout→build；push main / PR / 手动触发）。
- pre-push 钩子接入质量门禁（`npm test` + `npm run check:layout`）；`npm install` 经 `scripts/setup-hooks.mjs` 条件接线 `core.hooksPath=.githooks`，fresh clone 自动生效。

### Fixed

- `ARCHITECTURE.md` 按实测修正：根级文件数 10→11、移除不存在的 `.github/dependabot.yml` 引用、生成日期复核到 2026-11-06。
