# 发布 / 回滚 规范（Object-Atlas）

> **来源与权威**：公共条款见 `ReSerendipity/.github` 的 `REPOSITORY_GUIDELINES.md` §10（发布 / 分发统一规范）。
> 本文件只写**本仓特有**内容，不重写、不抵触 §10 的公共条款。

## 0. 远端优先

本仓当前 `distribution=none`：没有远端发布链，`dist/index.html` 属构建产物、不入库。首次需要对外分发时，先在 GitHub Actions 建链，再按 §10 改为 tag 驱动；本地 `npm run build` 仅用于预览。

## 1. 版本号规范

- **唯一权威版本位**：`package.json` 的 `version`（当前 `1.0.0`）。
- 其它需同步版本位：无（`package-lock.json` 的 `name` / `version` 随 npm 维护）。
- 版本一致性校验入口：无（待定：负责人 Doro；触发条件：出现第二个版本位或首次发版）。
- 自动化方式：手动 tag（人工）。

## 2. CHANGELOG 管理

- 遵循 **Keep a Changelog**；每次合并 `main` 在 `[Unreleased]` 追加，`feat→Added`、`fix→Fixed`、`refactor→Changed`。
- 发版时 `[Unreleased]` → `[VERSION] - YYYY-MM-DD`。

## 3. 发布流程（远端）

当前未建链：待定（负责人 Doro；触发条件：首次对外分发）。建链后固定为：

1. 确认 `[Unreleased]` 完整、`package.json` 版本已更新
2. 本地 `git tag v<X.Y.Z>` → `git push origin v<X.Y.Z>`
3. 远端凭 tag 触发发布 workflow，构建单文件 `dist/index.html`
4. 远端建 draft Release 并挂资产（含 `SHA256SUMS.txt`）→ 人工审核后 `published`
5. `gh run list` 盯到终态；红了当场修或 revert 止损

## 4. 分发产物与完整性

| 产物 | 构建位置 | 标签 / 命名 | 完整性手段 |
|---|---|---|---|
| 单文件 `index.html` | 远端 Actions（待建链） | 随 `v<X.Y.Z>` tag | `SHA256SUMS.txt` |

- 不推容器镜像、不发 npm 包。
- 不使用 GPG 分离签名（§10.6）。

## 5. 回滚

- **判定**：待定（负责人 Doro；触发条件：首次线上部署）。
- **执行**：`git revert <bad-commit>`（保历史、可再 forward）；已有静态托管时回滚到上一版 tag 的产物。
- **破坏性动作**：重指向 / 删除 tag、移动任何远端 ref → 须仓库所有者单独授权。
- **回滚后验证**：`npm test` 与 `npm run check:layout` 全绿。

## 6. SLA / 错误预算

暂不适用：私有仓、`distribution=none`、无在线部署。转为在线服务时按 §10.4 重新评级并补齐目标。

## 7. 发布前检查清单

- [ ] `package.json` 版本已更新
- [ ] CHANGELOG `[Unreleased]` 已改版本 + 日期
- [ ] `npm test` 通过
- [ ] `npm run check:layout` 输出 PASS
- [ ] `npm run build` 可复现
- [ ] 本地未产出任何发布交付物（正式发布全部远端构建）
