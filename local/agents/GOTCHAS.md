# GOTCHAS（坑点台账）

> 本文件由自进化协议维护：每次踩坑 / 修 bug 后追加到表尾，不删不改历史行。
> 路径优先 `local/agents/GOTCHAS.md`；存量 `docs/agents/GOTCHAS.md` 视为历史分片。
> 不得写密钥 / token / 口令 / 连接串；限制级内容只写指路，不摘正文。

| # | 坑点标题 | 触发场景 | 现象/报错 | 正确做法 | 首次发现日期 |
|---|---|---|---|---|---|
| 1 | 示例：把「探测不到」写成「缺失即故障」 | 干净检出 / CI 里读本地文件 | 报「文件缺失」，实际是设计上不入库 | 先查 `.gitignore` 与 `git ls-files`，再判定 | YYYY-MM-DD |
| 2 | npm 吞掉钩子的 stdin，pre-push 保护分支静默失效 | pre-push 钩子先跑 `npm test` 再 `while read` 读 git 的推送清单；模拟测试用 `< file` 重定向 stdin | 钩子退出码 0，「禁止删除 main / 非快进」分支从未执行：npm 运行子进程时把 stdin 读到 EOF，后续 `read` 只拿到空 | 钩子开头先 `PUSH_INPUT=$(cat)` 一次性缓冲 stdin，main 保护先行，再跑门禁；四条路径（删除/非快进/正常/空输入）逐一用 `< file` 模拟验证退出码 | 2026-11-06 |
| 3 | 给 tag 驱动的发布链加 `workflow_dispatch` 会让版本校验失去参照 | 设计 `.github/workflows/release.yml`（WO-DOC-S01） | 手动触发没有 tag ref，「tag ↔ package.json 版本一致」这条闸无从比较；一旦放行就会产出与 tag 不对应的 draft Release | 发布链只挂 `push: tags: [v*]`，刻意不提供 workflow_dispatch；版本不一致直接 fail，不做「以 tag 为准」的自动改写、也不移动已推 tag（移动 ref 需所有者单独授权）；创建 draft Release 需 `permissions: contents: write` | 2026-11-10 |
| 4 | 台账被父目录级 ignore 挡住，`!` 反包含写了不生效 | 本仓 `.gitignore` 原为 `/local/`，按 ledger-gate 要求往台账补行后执行 `git add` | `git check-ignore -v` 仍命中 `/local/`，`git add -n` 报 paths are ignored；台账长期只存在于本机，远端无该文件 | 按 ADR-0019 改四段式：`/local/*` → `!/local/agents/` → `/local/agents/*` → `!/local/agents/GOTCHAS.md` → `!/local/agents/REVISION_LOG.md`；验收以 `git add -n` 成功为准，且同目录 `.ledger-baseline.json` 等内部件必须仍被忽略 | 2026-11-12 |
| 5 | 导入 GLB 的展开沿质心径向推开，同轴部件叠在一条射线上 | 导入 128 件 GLB 后把拆解拉满 | 大量部件互相遮挡；udit.js 对 model==='glb' 直接返回 null，布局告警根本不报 | 改成二维装箱：投影包围盒当卡片、按高降序逐行排、固定留白、整体抬升；单测断言任意两格不重叠 | 2026-11-21 |

| 6 | dataset 状态只在“active 变化”时写，手动置 false 后会卡在旧值 | 开启自动旋转后拖拽画布 | `start` 处理器把 `controls.autoRotate` 置 false，但 `data-auto-rotate` 仍是 running，看起来 3 秒计时没复位 | dataset 以“当前应处的状态字符串”每帧比对写入；`controls.autoRotate` 只当执行开关 | 2026-11-21 |
| 7 | 轻量 fake 直接调 `load()`，没有真实 renderer / mouseButtons | 新增 hover 与拆解操作模式后跑 `tests/viewer.test.js` | `Cannot read properties of undefined (reading 'domElement')`、`Cannot set properties of undefined (setting 'LEFT')` | 新逻辑对 `renderer.domElement`、`controls.mouseButtons/touches` 判空；fake 只提供最小字段也能跑 | 2026-11-21 |
| 8 | 只改 `load()` 的初始位置，漏掉 `animate()` 每帧的 `getLayerPosition` 调用 | P0-2 两段式提交后拖到 45% 截图 | 画面仍走线性插值：`load()` 只在 82% 调一次新函数，动画路径没传 `ctx`，终态 100% 又恰好一致，肉眼难发现 | 改 `getLayerPosition` 调用点要同时搜 `load` 与 `animate`；用 45% 中间帧 + 单测确认，不只看 100% 终态 | 2026-11-21 |
| 9 | `updateLayer()` 漏传 `explodeCtx`，测试还固化线性坐标 | 在 45% 静止态编辑部件位置 | 部件跳到旧线性路径；45% 实测 `[0.9,0,0]`，两段式应为 `[0,0,0.48]` | 更新配方后重建 ctx，并用当前 progress 重算所有层；viewer 测试直接断言 45% 运行时坐标 | 2026-11-28 |
| 10 | `load()` 在构建成功前替换 `explodeCtx` | GLB 资产缺失导致加载失败 | 旧模型树保留，但旧场景后续动画使用失败配方的角度和 centerY | 新场景与 ctx 先在局部变量构建，成功后再提交；失败保持旧 ctx/mixer/isolation | 2026-11-28 |
| 11 | GLB 外链预检只读首个 JSON 且只认数组资源表 | 导入重复 JSON chunk 或数字键对象 buffers 的 GLB | 预检放行，Three 读取最后 JSON 后实际发出外链请求；本机回环复现 `requests=1` | 严格校验唯一 JSON/BIN chunk 与数组形态，URI 仅允许 data，LoadingManager 再做拒绝外链兜底；反例断言 0 请求 | 2026-11-28 |
| 12 | 构建脚本迁到 `scripts/` 后只改文件读取路径，没固定 esbuild 的工作目录 | 从仓库根以外直接执行 `node <repo>/scripts/build.mjs` | esbuild 先于 `process.chdir()` 启动，报 `Could not resolve "src/main.js"` | 在 `build()` 前设置仓库根，并用 `absWorkingDir` 同时固定 esbuild 解析基准；从仓外目录复跑验证 | 2026-12-05 |
| 13 | clean 命令依赖仓库外的 Windows 脚本 [sig:clean-command-external-path] | 从新克隆或 macOS/Linux 项目目录运行清理命令 | `../scripts/clean-build-artifacts.ps1` 不随仓库发布，且依赖 Windows 盘符与 `robocopy` | 将清理器跟随项目版本控制并用 Node 实现可恢复移动；用临时目录验证 dry-run、保护路径和备份 | 2026-12-09 |
| 14 | pre-push 包装钩子残存旧布局路径，台账闸指向不存在的 .ps1 | 迁移目录后执行 `git push origin HEAD` | 报 `C:/Users/Doro/APP/repository/.github/.github/scripts/check-ledger-append.ps1` 无法识别为脚本文件名，推送被 fail-closed 拦截；随后 `npm test` 又因 `three` 缺失失败 6 例 | 按同机 Agent-Knowledge 已收口范式复制 `ledger_gate.py` 到 `local/hooks` 并改 pre-push 指向它、同步修正 ORIG 绝对路径；先 `npm ci` 恢复依赖再跑测试，禁止 `--no-verify` 绕过；旧钩子备份为 `pre-push.bak-20261227` | 2026-12-27 |