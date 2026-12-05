# 发布 / 回滚 规范（Object-Atlas）

> **来源与权威**：公共条款见 `ReSerendipity/.github` 的 `REPOSITORY_GUIDELINES.md` §10（发布 / 分发统一规范）。
> 本文件只写**本仓特有**内容，不重写、不抵触 §10 的公共条款。

## 0. 远端优先

本仓当前 `distribution=none`：发布 workflow 已存在（`.github/workflows/release.yml`，只由 `v*` tag 推送触发），但尚无首个已推送的 `v*` tag / Release，首次对外分发未发生。本机有一个 2026-11-10 创建、未推送的 `v1.0.0` 旧标签；它不代表远端 tag 或 Release，首次正式发版前须核对版本与当前代码，不得直接假定该标签可用于发布。`dist/index.html` 仍属构建产物、不入库，本地 `npm run build` 仅用于预览。首次正式分发按 §3 推 tag 走完链路，首个 Release 经人工 `published` 后，再按 §10 更新 `distribution`。

## 1. 版本号规范

- **唯一权威版本位**：`package.json` 的 `version`（当前 `1.0.0`）。
- 其它需同步版本位：无（`package-lock.json` 的 `name` / `version` 随 npm 维护）。
- 版本一致性校验入口：`.github/workflows/release.yml` 的「版本一致性校验（tag ↔ package.json）」步骤——tag 去掉 `v` 前缀后必须等于 `package.json` 的 `version`，不等即 fail，两端都不自动改写（想要新版本号就改 `package.json` 后重打 tag）。
- 自动化方式：人工 `git tag v<X.Y.Z>` 与推送；版本校验、构建、校验和、draft Release 全部由上述 workflow 在远端完成。

## 2. CHANGELOG 管理

- 遵循 **Keep a Changelog**；每次合并 `main` 在 `[Unreleased]` 追加，`feat→Added`、`fix→Fixed`、`refactor→Changed`。
- 发版时 `[Unreleased]` → `[VERSION] - YYYY-MM-DD`。

## 3. 发布流程（远端）

链路已建：`.github/workflows/release.yml`（`name: release`，单 job `draft-release`，触发条件 `push.tags: ['v*']`，权限只有 `contents: write`；不设 `workflow_dispatch`——手动触发没有 tag ref，版本一致性无从比较）。固定为：

1. 确认 `[Unreleased]` 完整、`package.json` 的 `version` 已更新
2. 本地 `git tag v<X.Y.Z>` → `git push origin v<X.Y.Z>`
3. 远端凭 tag 触发 workflow：「版本一致性校验（tag ↔ package.json）」不符即 fail → `npm ci` → `npm run build` 产出单文件 `dist/index.html`
4. 「生成 SHA256SUMS.txt 并自校验」对 `dist/index.html` 取 sha256，随即 `sha256sum -c` 反查（先确认产物非空）
5. 「创建 draft Release 并上传资产」用 `gh release create --draft` 挂 `index.html` + `SHA256SUMS.txt`；tag 已有 Release 时报错退出，不覆盖
6. 「核验 Release 为 draft 且资产齐全」查远端真状态（`isDraft=true` 且两个资产名都在），不看命令退出码
7. **人工**在 GitHub 上审阅资产与说明，确认后才把 draft 改为 `published`（workflow 自身不发布）
8. `gh run list` 盯到终态；红了当场修或 revert 止损

### 3.1 2026-11-09 决策：本轮不发首个 tag

- **结论**：本轮**不发首个 tag**，推送动作冻结。
- **理由**：发布链与回滚判定已就绪（§3 步骤 1–8、§5.1 A–F），但首次正式发版评审尚未进行；`distribution=none`、无在线部署、无 tag / Release 基线，首个发布属破坏性不可逆动作（§5 执行条），须在评审通过后再执行。
- **解冻条件**：仓库所有者 **Doro** 明确同意推送 tag。
- **责任人**：Doro。

## 4. 分发产物与完整性

| 产物 | 构建位置 | 标签 / 命名 | 完整性手段 |
|---|---|---|---|
| 单文件 `index.html` | 远端 Actions（`.github/workflows/release.yml`，tag 推送触发） | 随 `v<X.Y.Z>` tag | `SHA256SUMS.txt` |

- `SHA256SUMS.txt` 内容为单行 `<sha256>  index.html`；复核时把两个文件放同一目录，`sha256sum -c SHA256SUMS.txt` 应输出 `index.html: OK`。
- 不推容器镜像、不发 npm 包。
- 不使用 GPG 分离签名（§10.6）。

## 5. 回滚

- **执行**：`git revert <bad-commit>`（保历史、可再 forward）；已有静态托管时回滚到上一版 tag 的产物。
- **破坏性动作**：重指向 / 删除 tag、移动任何远端 ref → 须仓库所有者单独授权。
- **回滚后验证**：`npm test` 与 `npm run check:layout` 全绿。

### 5.1 回滚判定（2026-11-09 草案）

> 适用前提：本仓 `distribution=none`、无在线部署（§0 / §6），本节为**首次线上部署前**的预置判定规则；当前无 tag、无 Release，尚未发生任何一次发布，故以下阈值尚无实测基线。发布链自身在推 tag 后即由远端完成校验与 draft 创建（§3），本节只覆盖「draft 已 publish 之后」与「将来出现静态托管之后」的判定。

**A. 触发条件（满足任一即进入回滚评估，不自动执行）**

| # | 触发条件 | 可观测信号 | 阈值 / 判定方式 |
|---|---|---|---|
| T1 | 产物哈希不符 | 下载 Release 资产 `index.html` 后与 `SHA256SUMS.txt` 比对（§4：`sha256sum -c` 应输出 `index.html: OK`） | `sha256sum -c` 输出非 `OK` 或哈希值不等 → 判红，直接触发 |
| T2 | 校验和缺失 | `gh release view <tag> --json assets --jq '.assets[].name'`（§3 步骤 6 的同一查法） | 资产清单缺 `index.html` 或 `SHA256SUMS.txt` 任一 → 判红，直接触发 |
| T3 | 首屏白屏 | 浏览器打开产物地址，观察 `#stage` 的 `data-ready` 属性与画布像素 | `#stage[data-ready="true"]` 在 30s 内未出现 → 判红；画布着色像素占比低于 `tests/browser.mjs` 的既有断言口径（食物场景 `assertFoodPixels` > 0.015、通用场景 `content` > 0.005）→ 判红 |
| T4 | 关键交互不可用 | 手工点选：切换内置展品、展开 / 合拢、部件查看 / 隐藏 / 单独查看、拖拽旋转 | 任一操作无响应或抛出 `pageerror` / `console.error` → 判红（与 `tests/browser.mjs` 的 `runtime has no page errors` 断言同口径） |
| T5 | 发布链远端终态非绿 | `gh run list --workflow release.yml` 的结论 | 终态为 `failure` / `cancelled`，或 draft 未被核验为 `isDraft=true` 且资产齐全（§3 步骤 6）→ 判红 |
| T6 | 版本一致性校验 fail | workflow 首步「版本一致性校验（tag ↔ package.json）」的 `::error::` 输出 | 出现该 error 即判红（tag 与 `package.json` 的 `version` 不等） |

**B. 判定责任人与确认方式**

- **判定责任人**：Doro（仓库所有者；`.github/CODEOWNERS` 当前唯一指派 `@ReSerendipity`）。
- **确认方式**：**人工判定**——由 Doro 依 A 表逐项取证（命令与输出留档），不委托自动化结论；单人仓无第二复核人，故要求取证材料可回溯（命令、输出、截图或 `output/browser-results.json`）。
- **无法量化的项**（T4 的关键交互清单、T3 的白屏观感）一律按上表给出的**具体检查动作**执行，判定人是 Doro；不得以「看起来正常」结案。

**C. 回滚目标**

- **首选目标**：上一版已 `published` 的 tag 对应的 Release 资产（不可变，§10.1 禁止 floating `latest`）。
- **执行路径**：把线上分发指回上一版 tag 的 `index.html`（静态托管 / 分发入口的指针切换）；代码侧用 `git revert <bad-commit>` 保历史、可再 forward（§5 执行条）。
- **尚无上一版 tag 时**（即首次发布即判红）：**无上一版可回**，按 D 节降级处理。

**D. 无法回滚时的降级说明**

本仓为**单文件静态站**、无服务端状态（`scripts/serve.mjs` 仅本地 `127.0.0.1` 预览；`src/storage.js` 走浏览器 IndexedDB，不上传、无后端）：

- **不存在服务端回滚动作**：没有可回滚的数据库迁移、接口版本或服务端配置，回滚不涉及数据一致性补偿。
- **降级手段只有「撤回分发」**：把已 `published` 的 Release 改回 **draft**（或删除该 Release，属破坏性动作须所有者单独授权），使产物不再对外可见；必要时把 tag 指向的代码用 `git revert` 处理。
- **影响面有界**：用户本地 IndexedDB 中的草稿 / 图鉴不随版本回退丢失，最坏情况是「页面功能不可用」，不会造成数据损坏。
- **首次发布即失败时**：直接不 publish（draft 阶段拦住，§3 步骤 7），不进入回滚判定——此时应回到 §7 发布前检查清单重跑门禁。

**E. 回滚后必须补的记录项**

在 `docs/execution/RELEASE_VERIFICATION.md`（§10.5 发布验证产物，家族白名单放行路径）补记：

1. **原因**：命中的触发条件编号（T1–T6）与取证输出；
2. **影响版本**：判红的 tag / Release 与对应 commit；
3. **回滚动作**：指回的上一版 tag、执行的 `git revert` commit（若有）、Release 状态变更（published → draft）；
4. **验证结果**：`npm test` 与 `npm run check:layout` 的实际输出（§5 回滚后验证条），以及线上复测 T3 / T4 的结果。

**F. 与既有流程的一致性**

- 触发条件 T2 / T5 复用 §3 步骤 6 与步骤 8 的既有查法，不新增工具；
- 回滚目标与 §10.1 / §10.2 一致（tag 驱动、不可变、`git revert` 为主、远端 ref 动作为破坏性）；
- 破坏性动作（删除 Release、移动 tag / ref）仍须仓库所有者单独授权（§5 执行条）；
- 阈值一律取自仓内既有断言口径（`tests/browser.mjs`、`scripts/inspect-exhibit.mjs`），不新造数字。

## 6. SLA / 错误预算

暂不适用：私有仓、`distribution=none`、无在线部署。转为在线服务时按 §10.4 重新评级并补齐目标。

## 7. 发布前检查清单

- [ ] `package.json` 版本已更新
- [ ] 要打的 tag 与该版本一致（`v<version>`；发布 workflow 自动校验，不一致 fail）
- [ ] CHANGELOG `[Unreleased]` 已改版本 + 日期
- [ ] `npm test` 通过
- [ ] `npm run check:layout` 输出 PASS
- [ ] `npm run build` 可复现
- [ ] 本地未产出任何发布交付物（正式发布全部远端构建）
