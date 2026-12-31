<div align="center">

# PocketSwift

**OpenAI Codex Cloud 的 iPhone 应用预览，开源替代。说出来，就能点。**


[![CI](https://github.com/aliarmo/PocketSwift/actions/workflows/ci.yml/badge.svg)](https://github.com/aliarmo/PocketSwift/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Status: alpha](https://img.shields.io/badge/status-alpha-orange.svg)

![用一句话让 coding agent 写出习惯打卡应用，然后直接在浏览器里操作](docs/agent.webp)

<sub>一次真实会话，从发送到完成共 55 秒，等待过程已加速。</sub>

[快速开始](#快速开始) · [功能](#功能) · [对比](#和-codex-cloud-对比) · [路线图](#路线图) · [使用指南](docs/guide.zh-CN.md) · [English](README.md)

</div>

PocketSwift 把 SwiftUI 变成能在浏览器里操作的 iPhone 应用，在你自己的电脑上运行，不需要 Xcode。你可以让自己的 coding agent（claude code，codex） 来写，也可以打开已有的 Swift 代码。代码会编译成 WebAssembly，在编辑器旁边直接运行。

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

重启 Claude Code，然后说“用 PocketSwift 做一个习惯打卡应用”。首次使用会下载约 200 MB，需要几分钟。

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
| 手机、平板、折叠屏 | 支持 | 支持 |
| 导出 Xcode 工程 | 支持 | 支持 |
| 和 iOS 模拟器并排对照 | 内置 | 官方资料未提及 |
| 在手机上打开实时预览 | 不支持 | 支持，通过私有链接 |

Codex Cloud 的信息来自 [OpenAI 帮助文档](https://help.openai.com/en/articles/20001545-using-codex-cloud)和官方预览插件 0.2.25，截至 2026 年 12 月。

### 实测数据

| PocketSwift | 结果 | 命令 |
| --- | ---: | --- |
| 首次编译到出现画面，11 个示例 | 中位数 0.96 秒，范围 0.8–1.7 秒 | `npm run bench:start` |
| 重启应用 | 中位数 23 ms | `npm run bench:start` |
| 更新 2,000 行列表上方的计数器 | P50 1.9 ms | `npm run bench:regression` |
| 离线打开 OpenAI 官方示例 Brew | 139 ms，文件 7.1 MB | `npm run bench:offline` |
| 和 iOS 有明显差异的像素，12 个画面 | 中位数 1.2%，范围 0.8–6.0% | `npm run bench:fidelity` |

Apple M3 Pro，Chrome 159，2026 年 12 月 30 日。iOS 对照来自[较早的一次测试](docs/scene-engine.md)。以上都是 PocketSwift 自己的数据，没有测过 Codex Cloud 的速度。

## 目前能做到什么

PocketSwift 还是 alpha 版，覆盖 SwiftUI 的**一个子集**，最适合从零开始写的应用，Agent 知道哪些 API 可以用。多数已有项目需要修改才能编译。

| 范围 | 状态 |
| --- | --- |
| 布局、文字、控件、列表、表单、弹窗、导航、标签页 | 支持，和 iOS 有少量差异 |
| 状态、Observation、Combine、SwiftData、异步任务 | 支持常见用法 |
| 图形、Canvas、Charts、动画、手势 | 支持常见用法 |
| UIKit、SceneKit、Metal | 小部分 |

## 路线图

离目标还差这些：

1. **让更多已有项目不改代码就能编译。** 每个版本公布通过率。
2. **补齐缺失的 API。** 先做 `phaseAnimator`、自定义 `AnyTransition.modifier` 和 `UITextChecker`。Core ML 和 Core Image 目前要用 iOS 模拟器。
3. **更接近 iOS。** 继续缩小布局和控件上的差异。
4. **支持更大的工程。** SwiftPM、CocoaPods 和多 target 目前支持有限，或需要手动处理。

## 文档

- [用 Agent 做的应用](examples/Agent/README.md)：9 个应用和生成它们的消息
- [使用指南](docs/guide.zh-CN.md)：编辑器、Agent、导入限制、导出命令、示例
- [实现与基准](docs/scene-engine.md) · [原生预览](docs/native-preview.md) · [分享](docs/sharing.md#中文说明)
- [更新记录](CHANGELOG.md)

## 参与

欢迎用中文或英文反馈问题、缺失的 API 和最小 Swift 示例。请先看 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 许可

[MIT](LICENSE)。随附组件保留[各自的许可](notices)。
