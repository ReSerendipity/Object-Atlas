# 动画配置与接线

本文说明解物志两段式拆解动画的配置、坐标计算、状态复位与回归方法。配置目前是源码常量，不通过外部 JSON 注入。

## 1. 配置位置

| 配置 | 当前值 | 位置 | 含义 |
|---|---:|---|---|
| `EXPLODE_SPLIT` | `0.45` | `src/recipe.js` | 前 45% 散环，后 55% 装箱 |
| `RING_RADIUS` | `0.48` | `src/recipe.js` | 散环半径 |
| `RING_LIFT` | `0.28` | `src/recipe.js` | 按原始高度差抬升的比例 |
| 默认拆解度 | `0.82` | `src/viewer.js` | 新展品加载后的 progress/target |
| 阻尼系数 | `7` | `src/viewer.js` | `THREE.MathUtils.damp` 的 lambda |
| 拆解操作模式 | 进入 `0.80`，退出 `0.78` | `src/viewer.js` | 双阈值避免边界抖动 |
| 自动旋转等待 | `3000 ms` | `src/viewer.js` | 用户交互后重新计时 |
| 自动旋转缓入 | `600 ms` | `src/viewer.js` | 从 0 线性升到基础速度 |

`0.82` 目前在 `load()` 的初始定位和状态复位处出现，修改默认值时必须同步两处。

## 2. 两段式坐标

设 `t = clamp(progress, 0, 1)`：

- `a = min(1, t / 0.45)`：散环进度。
- `b = max(0, (t - 0.45) / 0.55)`：装箱进度。
- 分组角度按分组首次出现顺序均匀分布；无 `group` 时以层 id 作为分组键。
- `centerY` 取所有层原始 `position[1]` 的中位数。
- 环位偏移为 `[sin(angle) * 0.48 * a, (position.y - centerY) * 0.28 * a, cos(angle) * 0.48 * a]`。
- 最终坐标为原始位置 + 环位偏移 + 向 `exploded` 目标插值的剩余部分。

`getLayerPosition(layer, progress)` 不传 ctx 时保留线性插值，供 audit/CLI 使用。查看器运行时必须传 `explodeCtx`，否则会退回线性路径。

## 3. 调用链

```text
main.setExplosion()
  → viewer.setExplosion(value)
  → animate() 阻尼 progress
  → getLayerPosition(layer, progress, explodeCtx)
  → object.position
  → positionStage() / onProgress() / syncExplodeMode()
```

展品加载链：

```text
main.applyRecipe()
  → viewer.load(recipe)
  → createExplosionContext(recipe)
  → 构建新场景
  → 成功后才提交 explodeCtx / recipe / progress / target
```

部件编辑链：

```text
main.applyEditor()
  → viewer.updateLayer(layer)
  → 更新 recipe.layers
  → 重建 explodeCtx
  → 用当前 progress 重算所有层位置
```

## 4. 状态复位规则

- 成功 `load()`：停止演示与 gizmo、停止旧 mixer、清空 hover/隔离/选择，重置 progress/target 为 0.82。
- 失败 `load()`：旧场景、旧 `explodeCtx`、旧 mixer 与隔离状态保持不变。
- `applyRecipe()`：加载成功后关闭自动旋转，按钮 `aria-pressed` 与 `data-auto-rotate` 都应为 `off`。
- `stageVisible` 与 `labelsEnabled` 是有意跨展品保留的用户偏好。
- “重置视角”只恢复视角、可见性、演示/旋转和 82% 拆解度，不撤销部件坐标编辑。

## 5. 可视化调试

启动本地预览后打开：

```text
http://127.0.0.1:4173/?debug=animation
```

也可直接打开带查询参数的 `dist/index.html` 文件 URL。浮层显示：

- `progress`：当前阻尼后的进度。
- `target`：滑块目标进度。
- `phase`：`assembled / scatter / pack / exploded`。
- `explode mode`：`orbit / pan`。
- `auto rotate`：`off / waiting / running`。
- `demo`：`on / off`。

不带 `debug=animation` 时浮层保持隐藏，默认页面布局不变。

## 6. 回归步骤

```bash
node --test tests/viewer.test.js tests/recipe.test.js
npm test
npm run check:layout
npm run build
npm run test:browser
```

人工重点：

1. 打开调试浮层，将拆解度设为 45%，确认 `phase=pack`、`progress=target=45.0%`。
2. 在 45% 静止状态编辑部件位置，确认部件仍沿两段式路径，不跳回线性坐标。
3. 在 0%、45%、82%、100% 往返，确认操作模式在 80%/78% 双阈值切换。
4. 开启自动旋转后切换展品，确认按钮与 `data-auto-rotate` 都为 off，等待 3 秒以上仍不旋转。
5. 触发一次缺失资产的 GLB 加载失败，确认旧场景继续按原两段式路径运动。
6. 开启系统“减少动态效果”，确认 progress 直接到目标且模式同步。
