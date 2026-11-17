# 素材与许可（Credits）

本作品 **解物志 · Object Atlas** 的代码、展品数据、图标与文案由 **ReSerendipity** 以 **MIT License** 发布（见仓库根目录 `LICENSE`，Copyright © 2026 ReSerendipity）。

下列第三方组件与字体按其各自许可使用，**未随本作品重新许可**。清单同时可在页面底部「素材与许可」入口中查看（离线可用）。

## 代码与运行时组件

| 组件 | 作者 / 来源 | 许可 | 用途 |
|---|---|---|---|
| [Three.js](https://github.com/mrdoob/three.js) 及 examples 组件（GLTFLoader / DRACOLoader / KTX2Loader / MeshoptDecoder / SkeletonUtils） | mrdoob 及 Three.js 贡献者 | MIT | 3D 渲染与 GLB / 压缩资源加载 |
| [Google Draco](https://github.com/google/draco) | Google | Apache-2.0 | Draco 网格解码器（构建时内联进产物） |
| [Basis Universal](https://github.com/BinomialLLC/basis_universal) | Binomial LLC | Apache-2.0 | KTX2 / Basis 纹理解码器与转码器（构建时内联进产物） |
| [esbuild](https://esbuild.github.io) | Evan Wallace | MIT | 构建工具（单文件 HTML 打包，不随产物分发） |

## 字体

| 字体 | 来源 | 许可 | 说明 |
|---|---|---|---|
| Noto Serif SC | [Google Fonts](https://fonts.google.com/noto/specimen/Noto+Serif+SC) | SIL OFL 1.1 | 正文衬线字体（由系统提供时调用，页面不下载字体文件） |
| Songti SC / STSong / SimSun | 系统预装 | 系统许可 | macOS / Windows 系统字体，随系统授权 |
| Segoe UI / Microsoft YaHei | Microsoft | 系统许可 | Windows 系统字体，随系统授权 |

页面不下载任何网络字体，仅调用运行设备上的系统字体栈。

## 3D 模型 / 贴图 / 音频

本作品**不包含任何第三方 3D 模型、贴图或音频文件**。全部展品几何体（食物与通用物件）均由 Three.js 程序化生成，为原创内容，随本作品以 MIT 发布。

## 说明

- 第三方组件保持其原有许可；MIT 发布仅适用于本作品自身的代码与数据。
- 构建产物 `dist/index.html` 内联了 Three.js、Draco 解码器与 Basis 转码器，其许可与版权信息不受影响，按上表对应许可执行。
