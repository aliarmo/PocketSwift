# PocketSwift

在浏览器中编辑 SwiftUI 子集，运行 Swift 编译出的 WebAssembly，导出同一份源码的 iOS 工程。单用户开发原型，MIT 许可。

![PocketSwift 编辑器和饮水示例](preview.png)

## 先试一下

从源码启动需要 Node.js 20+、npm、bash、curl、unzip 和 shasum。

```sh
npm ci
npm run setup
npm start
```

打开 <http://127.0.0.1:4173>。点击 **Add 250 ml**，确认读数从 750 变为 1000。把源码中的 `cups = 3` 改成 `cups = 5`，按 **Run** 或 ⌘/Ctrl + Enter，初始读数会变成 1250。切换 iPad 或旋转会保留状态。Restart 重新载入上一次成功的构建。编译失败时旧预览仍可操作。

- macOS 默认下载并解包 Swift.org 6.3 工具链和 SwiftWasm SDK 到项目的 `.tools/`。下载约 1.6 GB，预留 8 GB 磁盘空间。脚本校验 SHA-256，不更改系统工具链。移动目录后重新执行 setup。
- Linux 请预装 Swift.org Swift 6.3 RELEASE（含 wasm-ld）。也可以用 `SWIFTC=/absolute/path/to/swiftc npm run setup` 指定匹配的工具链。系统 Xcode 自带的 swiftc 可能缺少 wasm-ld。
- 预览无需 Xcode、Apple ID、模拟器或模型密钥。首次编译需要建立模块缓存。服务只在内存保留最近 8 个编译结果。编辑内容只保留到页面刷新，记得导出。
- **Export ZIP** 导出编辑器当前文本及最小 Xcode 工程，即使当前编辑未编译成功。原生构建、签名和安装仍需 Mac 与 Xcode。使用自己的 Bundle ID 和开发团队。

### 分享可离线运行的 HTML

保持服务运行，在另一个终端执行以下命令。输入为本地 Swift 文件，默认使用 Tide。

```sh
node offline.js examples/Tide.swift dist/Tide.html
```

用现代 Chrome 直接打开 HTML。它内嵌 WASM、Worker 和渲染器，无需网络或编译器。离线文件只提供交互和重启。要改代码请回到编辑器。仅导出你信任的程序。

### 在手机上开发

手机与服务器需通过可信私有网络连接。在服务器上用实际的私有接口地址代替示例中的 IP，随后在手机浏览器打开 ORIGIN 指定的完整地址。

```sh
HOST=192.168.1.25 ORIGIN=http://192.168.1.25:4173 npm start
```

窄屏用 **Code / Preview** 切换。若使用私有 HTTPS 反向代理，设置 ORIGIN 为外部来源（不带末尾斜杠），保留 Host 请求头。用 PORT 修改端口。附带的 Dockerfile 是 Linux 部署起点，本地测试可用以下命令。

```sh
docker build -t pocketswift .
docker run --rm -p 127.0.0.1:4173:4173 pocketswift
```

**安全边界**　这是单用户工具。只编译可信代码，只允许自己访问端口。服务没有账户鉴权和租户隔离，Host/Origin 检查无法阻止非浏览器客户端。编译器能访问服务用户可读的文件。不要直接暴露到公网或接收陌生人提交的代码。部署给多人前需要认证、逐任务隔离、资源配额、网络限制与独立密钥管理。

### 可选 AI 编辑

在启动服务前由环境变量提供 OPENAI_API_KEY。可设置 OPENAI_MODEL（默认 gpt-4.1-mini）和 OPENAI_BASE_URL（默认 https://api.openai.com/v1，接口需兼容 Chat Completions）。在底部输入“改为紫色，目标调整为每天十杯”，点 Draft。当前源码、要求和兼容层定义会发给所选模型服务，可能产生费用。检查草稿后点 Run。每次只传当前源码和本次要求，没有单独的聊天历史。

## 实现依据与边界

[OpenAI Developers 的演示](https://x.com/OpenAIDevs/status/2137619257206976604)展示移动端与桌面端交互预览。[官方说明](https://help.openai.com/en/articles/20001545-using-codex-cloud)限定了 SwiftUI 子集与原生构建边界。PocketSwift 是独立实现。下述编译参数、协议和布局算法均为本项目的设计，无法据此推断 Codex Cloud 内部架构。

1. `server.js` 识别单文件的 `@main struct Name: App`，仅在临时副本中去掉入口标记与独立的 `import SwiftUI` 行，再追加 boot 入口。导出时使用未经转换的原文。
2. `compile.sh` 将副本与 `runtime/Preview.swift` 一起编译为 wasm32-unknown-wasip1 reactor。服务端只编译，不启动用户的 App。WASM 经过 gzip 返回。
3. `web/worker.js` 使用 browser_wasi_shim 在独立 Worker 中初始化 WASI，未挂载宿主目录。Swift 的 result builder 生成视图，按钮闭包保存在 Swift 数组中。启动和点击输出 JSON 树，每项为 [类型、值、动作编号、子节点]。
4. `web/render.js` 用 DOM 和 CSS 排版。按钮将编号发回同一 WASM 实例，Swift 修改状态并重建视图。点击不需要服务端往返。新 Worker 首次成功渲染后才替换旧实例。

| 已实现 | 范围 |
| --- | --- |
| 结构 | App、WindowGroup、单个根 View、VStack / HStack / ZStack、ScrollView、Spacer、Divider |
| 交互 | Text、Button、Toggle、根视图 @State、条件、ForEach(data, id:) |
| 修饰符 | 常见字体、颜色、padding、frame、background、cornerRadius、opacity、disabled 等，签名见 runtime/Preview.swift |
| 尺寸 | iPhone、iPad 与折叠屏的近似视口，支持旋转 |

布局和字体为近似效果。没有 UIKit、系统权限、原生导航、传感器、资源目录和第三方 Swift 包支持。没有完整的 SwiftUI 视图身份机制，嵌套视图重新创建时其状态可能丢失。每次重绘重建 DOM，焦点和滚动位置可能重置。兼容层通过编译不能保证原生 SwiftUI 也通过编译。

## 测试与贡献

运行 `npm test` 需要本机 Chrome，或用 CHROME_PATH 指定 Chromium。测试会另起本地端口，编译两个示例，覆盖点击、错误恢复、重新编译、旋转、手机尺寸、开关、源码导出、跨来源拒绝和断网 HTML。新增控件时请同时修改 Swift 接口、DOM 渲染器和回归用例，并在有 iOS SDK 时检查原生构建。

依赖 [Swift](https://www.swift.org/)、[SwiftWasm SDK](https://github.com/swiftwasm/swift/releases/tag/swift-wasm-6.3-RELEASE)、[browser_wasi_shim](https://github.com/bjorn3/browser_wasi_shim)、highlight.js、fflate、esbuild 和 playwright-core。各依赖保留原许可证。离线导出包含 notices 中的声明。
