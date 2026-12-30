<div align="center">

# PocketSwift

**描述一个 iOS 应用，一分钟后就能在浏览器里用。**

开源、本地运行的 SwiftUI 预览工具，不需要 Xcode。

[![CI](https://github.com/aliarmo/PocketSwift/actions/workflows/ci.yml/badge.svg)](https://github.com/aliarmo/PocketSwift/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Status: alpha](https://img.shields.io/badge/status-alpha-orange.svg)

[快速开始](#快速开始) · [支持范围](#目前能做到什么) · [使用指南](docs/guide.zh-CN.md) · [架构](docs/architecture.md) · [English](README.md)

![用一句话让 Claude Code 写出习惯打卡应用，然后直接在浏览器里操作](docs/agent.webp)

<sub>一次真实会话，从发送到完成共 55 秒，等待过程已加速。</sub>

</div>

PocketSwift 把 SwiftUI 编译成 WebAssembly，在编辑器旁边直接运行。你可以和自己的 [Claude Code](https://code.claude.com/docs) 对话，也可以自己写 Swift。项目保存在本机，随时能导出到 Xcode。

## 功能

- **对话生成应用。** 描述想要的界面，再继续修改。编译错误和崩溃会自动交给 Claude，最多自动修 3 次。每一轮都能恢复。
- **真的能操作。** 点击、输入、滚动、弹窗、导航和动画都由编译后的 Swift 执行，支持手机、折叠屏和平板尺寸。
- **和 iOS 对照。** 在 Apple Silicon Mac 上用 iOS 模拟器运行同一份源码，联动点击，查看像素差异。
- **调参不用重新编译。** 在数字后面写 `// @tune 3...15`，拖动滑块时应用状态不变。
- **一个文件就能分享。** 导出可离线运行的 HTML，或导出 Xcode 工程继续开发。

## 快速开始

**只想看看？** 下载[离线试玩包](docs/Bloom-Play.zip?raw=true)，解压后打开 `index.html`，什么都不用装。

想做自己的应用，需要：

- Apple 芯片的 Mac
- [Node.js](https://nodejs.org) 20 或更高版本，以及 Chrome
- 已登录的 [Claude Code](https://code.claude.com/docs)，用来对话生成应用。只自己写 Swift 可以不装。

```sh
git clone https://github.com/aliarmo/PocketSwift.git
cd PocketSwift
npm ci
npm start
```

没有 Git？直接[下载 ZIP](https://github.com/aliarmo/PocketSwift/archive/refs/heads/main.zip)。

第一次启动会把约 200 MB 的 Swift 工具下载到项目目录，共占用约 1 GB 磁盘空间。打开终端里显示的地址，把这句话粘贴到 **Agent**：

> 做一个习惯打卡应用，顶部有进度环，列出三个可以打勾的习惯，点加号能新增。

Agent 使用你自己的 Claude Code 登录和额度，消息与项目文件会发给 Claude。

**不需要 Xcode，也不需要 iOS 模拟器**，PocketSwift 不会下载它们。如果电脑上已经装了，**iOS Simulator** 和 **Compare** 会自动启用，否则按钮置灰。

**Linux** 是实验性支持。先安装 Swift 6.3 和 Rust 的 `wasm32-unknown-unknown` 目标，或使用 [Dockerfile](Dockerfile)。[安装选项](docs/guide.zh-CN.md#安装与运行边界)

## 和 iOS 对照

![同一个应用在浏览器和 iOS 模拟器中联动运行](docs/compare.png)

点 **Compare** 同时运行两边。[示例报告](docs/iOS-Compare.zip?raw=true)可离线打开，并排展示 12 个画面和实测差异。

## 目前能做到什么

PocketSwift 还是 alpha 版。它用自己的运行时实现了 SwiftUI 的**一个子集**，最适合从零开始写的应用。Agent 会拿到支持的 API 清单，并被要求只在这个范围内写代码。

已有项目往往需要修改。我们原样编译了 [Hacking with Swift](https://github.com/twostraws/HackingWithSwift) 的 17 个教程应用，**17 个里有 6 个编译通过**（2026 年 12 月 30 日）。这里只检查编译。

| 范围 | 状态 |
| --- | --- |
| 布局、文字、控件、列表、表单、弹窗、导航、标签页 | 支持，和 iOS 有少量差异 |
| 状态、Observation、Combine、SwiftData、异步任务 | 支持常见用法 |
| 图形、Canvas、Charts、动画、手势 | 支持常见用法 |
| UIKit、SceneKit、Metal | 小部分 |
| Core ML、Core Image | 浏览器不支持，请用 iOS 模拟器 |
| `phaseAnimator`、自定义 `AnyTransition.modifier`、`UITextChecker` | 尚未支持 |
| SwiftPM、CocoaPods、多 target | 有限支持或需手动处理 |

预览正常不代表能通过 App Store 构建，发布前请在 Xcode 里检查。发现问题时，最有用的是一个[能复现的最小示例](CONTRIBUTING.md)。

## 工作原理

```text
 描述 ─► Claude Code ─► Swift 源码 ─► swiftc ─► WebAssembly ─► 浏览器 Worker
              ▲                         │                          │
              └──── 编译错误、崩溃 ─────┴──────────────────────────┤
                                                                   ▼
                                            Rust 比对场景 ─► DOM、Canvas、WebGL
```

应用在 Worker 里运行，死循环不会卡住编辑器。详见[架构说明（英文）](docs/architecture.md)和[实现与基准](docs/scene-engine.md)。

## 安全

服务会编译代码，而且没有登录。请只在自己的电脑上运行，只打开可信的项目。Agent 只有项目目录的文件工具，不能执行命令。详见 [SECURITY.md](SECURITY.md)。

## 文档

- [使用指南](docs/guide.zh-CN.md)：编辑器、Agent、导入限制、导出命令、示例
- [实现与基准](docs/scene-engine.md) · [原生预览](docs/native-preview.md) · [分享](docs/sharing.md#中文说明)
- [更新记录](CHANGELOG.md)

## 路线图

1. 扫码在手机上打开实时预览，使用一次性密钥。
2. 让更多已有项目不改代码就能编译，每个版本公布通过率。
3. 验证 Linux 和 Docker 构建。

## 参与

欢迎用中文或英文反馈问题、缺失的 API 和最小 Swift 示例。请先看 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 许可

[MIT](LICENSE)。随附组件保留[各自的许可](notices)。

PocketSwift 受 Codex Cloud 的 iPhone 应用预览启发，是独立项目，与 OpenAI、Anthropic、Apple 没有关联，也未获其认可。
