<div align="center">

# PocketSwift

**OpenAI Codex Cloud 的 iPhone 应用预览，开源替代。**


[![CI](https://github.com/aliarmo/PocketSwift/actions/workflows/ci.yml/badge.svg)](https://github.com/aliarmo/PocketSwift/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Status: alpha](https://img.shields.io/badge/status-alpha-orange.svg)

![用一句话让 coding agent 写出习惯打卡应用，然后直接在浏览器里操作](docs/agent.webp)

<sub>一次真实会话，从发送到完成共 55 秒，等待过程已加速。</sub>

[快速开始](#快速开始) · [功能](#功能) · [对比](#和-codex-cloud-对比) · [速度](#和-xcode-对比速度) · [示例](#示例) · [路线图](#路线图) · [使用指南](docs/guide.zh-CN.md) · [English](README.md)

</div>

PocketSwift 把 SwiftUI 变成能在浏览器里操作的 iPhone 应用，在你自己的电脑上运行，不需要 Xcode。你可以让自己的 coding agent（Claude Code 或 Codex）来写，也可以打开已有的 Swift 代码，然后直接预览。目前支持 SwiftUI 的[一个子集](#目前能做到什么)。

## 快速开始

需要 Apple 芯片的 Mac、[Node.js](https://nodejs.org) 22+ 和 Chrome。Linux 上可以[用 Docker 运行](docs/guide.zh-CN.md#安装与运行边界)，不含 Agent。

1. **安装并启动。** 

   ```sh
   git clone https://github.com/aliarmo/PocketSwift.git
   cd PocketSwift
   npm ci
   npm start
   ```

2. **做一个应用。** 打开终端里显示的地址，在 **Agent** 里描述你想要的应用。可以在输入框下方切换 Agent。没有 Agent？选一个示例，或者打开自己的 Swift 文件。
3. **直接用。** 在预览里点击、输入、滚动。想改哪里，再发一条消息。

### 在 Claude Code 或 Codex 里直接用

不想离开终端，可以让自己的 Agent 打开预览，然后在原来的对话里继续改。编译错误和崩溃会回到这个对话。同样需要 Apple 芯片的 Mac、Node.js 22+ 和 Chrome。

Claude Code 安装插件，内含 skill 和 MCP：

```text
/plugin marketplace add aliarmo/PocketSwift
/plugin install pocketswift@pocketswift
```

重启 Claude Code，然后说“用 PocketSwift 做一个习惯打卡应用”。首次使用需要准备几分钟。

Codex 在终端里安装同一个插件，然后重启 Codex：

```sh
codex plugin marketplace add aliarmo/PocketSwift
codex plugin add pocketswift@pocketswift
```

详见[使用指南](docs/guide.zh-CN.md#在自己的-agent-里预览)。

只想看看？[下载离线试玩包](docs/Bloom-Play.zip?raw=true)。其他选项见[安装说明](docs/guide.zh-CN.md#安装与运行边界)。

## 工作原理

```text
 描述 ─► 你的 Agent  ─► Swift 源码 ─► swiftc ─► WebAssembly ─► 浏览器 Worker
              ▲                         │                          │
              └──── 编译错误、崩溃 ─────┴──────────────────────────┤
                                                                   ▼
                                            Rust 比对场景 ─► DOM、Canvas、WebGL
```

应用在 Worker 里运行，死循环不会卡住编辑器。详见[架构说明（英文）](docs/architecture.md)和[实现与基准](docs/scene-engine.md)。

## 功能

- **和自己的 coding agent 对话。** 可以随时切换。描述想要的界面，再继续修改。编译错误和崩溃会自动交给 Agent，最多自动修 3 次。每一轮都能恢复。
- **是真的应用，不是图片。** 点击、输入、滚动、弹窗、导航和动画都由编译后的 Swift 执行。
- **手机、平板、折叠屏。** 可以旋转、折叠，也可以自定义尺寸。
- **打开自己的代码。** 支持 Swift 文件、文件夹和源码 ZIP。
- **和 iOS 对照。** 装有 Xcode 时，可以用 iOS 模拟器运行同一份源码，联动点击，查看像素差异。看看[示例报告](docs/iOS-Compare.zip?raw=true)。
- **调参不用重新编译。** 在数字后面写 `// @tune 3...15`，拖动滑块时应用状态不变。
- **一个文件就能分享。** 导出 HTML，断网也能在沙箱里运行。
- **在 Xcode 里继续。** 用同一份源码导出 Xcode 工程。

![同一个应用在浏览器和 iOS 模拟器中联动运行](docs/compare.png)

## 和 Codex Cloud 对比

| | PocketSwift | Codex Cloud 的 iPhone 预览 |
| --- | --- | --- |
| 开源 | 是，MIT | 否 |
| 价格 | 免费，Agent 用你自己的 coding agent 账号 | 需要 ChatGPT Plus、Pro 或 Business，每月 20 美元起 |
| 在哪里编译 | 你自己的电脑 | OpenAI 管理的云端电脑 |
| 谁来写 Swift | 你自己或你的 coding agent | OpenAI 的云端 Agent |
| SwiftUI | 一个子集，编译成 WebAssembly | 一个子集，编译成 WebAssembly |
| 编译速度 | 见[下表](#和-xcode-对比速度) | 官方没有公布 |
| 手机、平板、折叠屏 | 支持 | 支持 |
| 导出 Xcode 工程 | 支持 | 支持 |
| 和 iOS 模拟器并排对照 | 内置 | 官方资料未提及 |

Codex Cloud 的信息来自 [OpenAI 帮助文档](https://help.openai.com/en/articles/20001545-using-codex-cloud)和官方预览插件 0.2.25，截至 2026 年 12 月。

## 和 Xcode 对比速度

同一台电脑、同一份源码。“更新”是改一处标题后重新运行。

| 示例 | PocketSwift 初次 | Xcode 初次 | PocketSwift 更新 | Xcode 更新 |
| --- | ---: | ---: | ---: | ---: |
| Tide，1 个文件，59 行 | **1.4 秒** | 10.5 秒 | **1.2 秒** | 4.2 秒 |
| Daybook，1 个文件，193 行 | **1.6 秒** | 10.4 秒 | **1.3 秒** | 4.7 秒 |
| Closet，3 个文件，399 行 | **2.6 秒** | 11.2 秒 | **2.4 秒** | 5.8 秒 |

两边都计到标题显示在屏幕上。PocketSwift 的初次包含打开页面。Xcode 一列包含 `xcodebuild` Debug 构建、安装到 iOS 模拟器和启动应用，逐帧采集模拟器画面来判断标题何时出现。启动 PocketSwift 服务和模拟器开机都不计入。每项是 3 次的中位数，用 `npm run bench:xcode` 复测。Apple M3 Pro，Xcode 27.3，低电量模式，2026 年 12 月 31 日。PocketSwift 只实现了 SwiftUI 的一个子集，上架前仍要用 Xcode 构建和检查。

## 示例

21 个示例的源码都在 [examples](examples) 里，启动后可以从左上角的菜单打开。下面 20 个动图由 `npm run gifs` 录制：每个示例先导出成离线页面，再断网操作，蓝色圆圈是点击的位置。

### 内置示例

<table>
<tr>
<td align="center" width="25%"><a href="examples/Slope"><img src="docs/examples/Slope.webp" width="170" alt="Slope"><br><b>Slope</b></a><br><sub>3D 单板滑雪游戏</sub></td>
<td align="center" width="25%"><a href="examples/Bloom.swift"><img src="docs/examples/Bloom.webp" width="170" alt="Bloom"><br><b>Bloom</b></a><br><sub>生成艺术，实时调参</sub></td>
<td align="center" width="25%"><a href="examples/Prism"><img src="docs/examples/Prism.webp" width="170" alt="Prism"><br><b>Prism</b></a><br><sub>3D 模型和材质</sub></td>
<td align="center" width="25%"><a href="examples/Orbit.swift"><img src="docs/examples/Orbit.webp" width="170" alt="Orbit"><br><b>Orbit</b></a><br><sub>Canvas 动画和拖动</sub></td>
</tr>
<tr>
<td align="center" width="25%"><a href="examples/Relay.swift"><img src="docs/examples/Relay.webp" width="170" alt="Relay"><br><b>Relay</b></a><br><sub>弹簧动画</sub></td>
<td align="center" width="25%"><a href="examples/Closet"><img src="docs/examples/Closet.webp" width="170" alt="Closet"><br><b>Closet</b></a><br><sub>搭配手记，中文界面</sub></td>
<td align="center" width="25%"><a href="examples/Daybook.swift"><img src="docs/examples/Daybook.webp" width="170" alt="Daybook"><br><b>Daybook</b></a><br><sub>笔记，导航和持久化</sub></td>
<td align="center" width="25%"><a href="examples/Queue.swift"><img src="docs/examples/Queue.webp" width="170" alt="Queue"><br><b>Queue</b></a><br><sub>阅读清单，输入和重排</sub></td>
</tr>
<tr>
<td align="center" width="25%"><a href="examples/Swatches.swift"><img src="docs/examples/Swatches.webp" width="170" alt="Swatches"><br><b>Swatches</b></a><br><sub>色卡，网格和标签页</sub></td>
<td align="center" width="25%"><a href="examples/Tide.swift"><img src="docs/examples/Tide.webp" width="170" alt="Tide"><br><b>Tide</b></a><br><sub>喝水记录</sub></td>
<td align="center" width="25%"><a href="examples/Kit.swift"><img src="docs/examples/Kit.webp" width="170" alt="Kit"><br><b>Kit</b></a><br><sub>出门清单</sub></td>
<td align="center" width="25%"><a href="examples/FieldNotes"><img src="docs/examples/FieldNotes.webp" width="170" alt="FieldNotes"><br><b>FieldNotes</b></a><br><sub>观察笔记，照片和定位</sub></td>
</tr>
</table>

Slope 对应 [OpenAI 演示视频](https://x.com/openaidevs/status/2137619257206976604)里唯一出现的应用：一款单板滑雪游戏，左右转向，腾空时点 Flip 做后空翻，加 500 分。视频里是 3D 画面。Slope 按同样的玩法用 SceneKit 重新写成，滑手是在 Blender 里做的 USDZ 模型文件，带骨骼动画，雪地、树和远山是代码生成的 3D 网格，云和雪面、岩石的纹理也由代码画出。名称、角色和画面都是自己的，不是那款游戏的移植，画面也不能和它相比。

### 用 Agent 做的应用

这些应用由 Claude Code 在 PocketSwift 里根据一到三条消息写成，源码未经手工修改。一共 9 个，这里是其中 8 个。看看[生成它们的消息](examples/Agent/README.md)。

<table>
<tr>
<td align="center" width="25%"><a href="examples/Agent/Habits"><img src="docs/examples/Habits.webp" width="170" alt="Habits"><br><b>Habits</b></a><br><sub>习惯打卡</sub></td>
<td align="center" width="25%"><a href="examples/Agent/Recipes"><img src="docs/examples/Recipes.webp" width="170" alt="Recipes"><br><b>Recipes</b></a><br><sub>今天吃什么</sub></td>
<td align="center" width="25%"><a href="examples/Agent/Workouts"><img src="docs/examples/Workouts.webp" width="170" alt="Workouts"><br><b>Workouts</b></a><br><sub>健身记录</sub></td>
<td align="center" width="25%"><a href="examples/Agent/Trips"><img src="docs/examples/Trips.webp" width="170" alt="Trips"><br><b>Trips</b></a><br><sub>旅行计划</sub></td>
</tr>
<tr>
<td align="center" width="25%"><a href="examples/Agent/Reading"><img src="docs/examples/Reading.webp" width="170" alt="Reading"><br><b>Reading</b></a><br><sub>读书笔记</sub></td>
<td align="center" width="25%"><a href="examples/Agent/Water"><img src="docs/examples/Water.webp" width="170" alt="Water"><br><b>Water</b></a><br><sub>喝水提醒</sub></td>
<td align="center" width="25%"><a href="examples/Agent/Todo"><img src="docs/examples/Todo.webp" width="170" alt="Todo"><br><b>Todo</b></a><br><sub>待办</sub></td>
<td align="center" width="25%"><a href="examples/Agent/Pomodoro"><img src="docs/examples/Pomodoro.webp" width="170" alt="Pomodoro"><br><b>Pomodoro</b></a><br><sub>番茄钟</sub></td>
</tr>
</table>

## 目前能做到什么

PocketSwift 还是 alpha 版，覆盖 SwiftUI 的**一个子集**，最适合从零开始写的应用，Agent 知道哪些 API 可以用。已有项目可能需要修改才能编译。

| 范围 | 状态 |
| --- | --- |
| 布局、文字、控件、列表、表单、弹窗、导航、标签页 | 支持，和 iOS 有少量差异 |
| 状态、Observation、Combine、SwiftData、异步任务 | 支持常见用法 |
| 图形、Canvas、Charts、动画、手势 | 支持常见用法 |
| UIKit | 基础视图、标签、按钮、输入框和部分锚点约束 |
| SceneKit | 常见几何体、自定义网格、贴图、USDZ 模型和骨骼动画、平行光阴影、雾。没有物理和粒子效果 |
| Metal | SwiftUI 着色器里的简单颜色效果，不能直接调用 Metal 渲染 |
| CryptoKit | SHA-256 和 HMAC-SHA256，没有 AES 等加密 |

## 路线图

目标是支持更多 Apple 库和 API，让更多 Swift 代码不用改就能预览。

1. **支持 PencilKit。** 包括手写画布、工具栏和 `PKToolPickerCustomItem`。
2. **补上 Apple Pencil、SceneKit 和侧栏的 API。** `.inspector`、`UIPencilInteraction`、`SCNView.Option` 和 `SCNRenderingAPI`。
3. **补上常用的 SwiftUI API。** 先做 `phaseAnimator`、`draggable`、`dropDestination` 和 `AnyTransition.modifier`。
4. **支持更多库。** 先做 SpriteKit 和 Core Image，再做 ModelIO 和 RealityKit 的 3D 显示。
5. **把已有的库做完整。** UIKit、SceneKit、Metal 和 CryptoKit 还缺不少 API，现状见[上表](#目前能做到什么)。
6. **支持更大的已有项目。** 改进 SwiftPM、CocoaPods 和多 target，每个版本公布真实项目的编译通过率。

ARKit 依赖真机的相机和传感器，暂不计划支持。Core ML 目前要用 iOS 模拟器。

## 文档

- [用 Agent 做的应用](examples/Agent/README.md)：9 个应用和生成它们的消息
- [使用指南](docs/guide.zh-CN.md)：编辑器、Agent、导入限制、导出命令、示例
- [实现与基准](docs/scene-engine.md) · [原生预览](docs/native-preview.md) · [分享](docs/sharing.md#中文说明)
- [更新记录](CHANGELOG.md)

## 参与

欢迎用中文或英文反馈问题、缺失的 API 和最小 Swift 示例。请先看 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 许可

[MIT](LICENSE)。随附组件保留[各自的许可](notices)。
