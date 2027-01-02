# 使用指南

[README](../README.zh-CN.md) · [English](guide.md)

## 先做一张自己的壁纸

1. 点手机里的 **Pause**，拖动 **Petals**，再选 **Tidal**。花型会跟着变化，应用仍处于暂停状态。
2. 点 **Petals** 标签，查看对应的 Swift 常量。选 **下载 Xcode 工程**，就能拿到自己改过的源码。
3. 点 **保存壁纸**，重置后把 PNG 原图拖回页面。也可以选 **导入花型**，输入 `B1-5-35-Q-1` 试试八瓣蓝花。

壁纸和分享卡片都能恢复四个参数。压缩图片后如果参数被平台删掉，可以用卡片上印的花型码。拖动角度、暂停状态、运行时输入和临时选取的照片不会随花型码传递。详见[导出和分享](sharing.md)。

写教程时可以把[静态试玩页](launch.md)放到 HTTPS 网站，在 **分享 → 嵌入网页** 里复制代码。读者能在文章里操作示例，再点 **完整试玩** 带着调好的参数去下载 Swift 工程。[嵌入说明](sharing.md#中文说明)

## 运行自己的 Swift

浏览器端把 Swift 编译为 WebAssembly，Rust 计算界面变化、布局、动画和图像差异。在 Apple Silicon Mac 上还可以使用 Apple SDK 构建同一份源码，将浏览器与原生 iOS 模拟器并排操作。

![同一份 Prism 源码在浏览器和 iOS 模拟器上联动运行](compare.png)

从源码启动需要 Node.js 22+。推荐使用较新的 Chrome。只体验浏览器版时无需 Xcode、Apple ID 和模型密钥。

```sh
npm ci
npm start
```

以终端打印的地址为准。默认可打开[试玩页](http://127.0.0.1:4173/play)、[搭配手记](http://127.0.0.1:4173/?example=Closet) 或 [Prism](http://127.0.0.1:4173/?example=Prism)。默认端口为 4173。默认本地启动遇到占用时会顺次尝试后面的端口。也可以用 `PORT=4174 npm start`，再打开 [4174 上的示例](http://127.0.0.1:4174/?example=Closet)。更新后端或编译脚本后请重启旧服务。`/capabilities` 会列出当前服务支持的预览模式。

1. 在 **搭配手记** 里选“周末”，点“换个配色”，再点爱心。选好日期后点“保存”，从右上角日历打开计划。重启后再查看收藏和计划。照片由你从本地选择，示例只在当前预览里显示照片。
2. 在文件名旁把 **App entry** 切成 **#Preview · 配色速览**，单独试用配色卡。切回 App entry 可运行整个应用。
3. 打开 **Prism**，点 **Switch finish** 更换材质。支持本机原生模式时选 **Compare**，打开 **Link touches** 后在左侧再点一次。点 **Inspect**，拖动分割线或选 **Difference**。暂停旋转后再比较静态画面。
4. 编辑源码，按 **Run** 或 ⌘/Ctrl + Enter。编译失败会显示诊断，并尽量保留上一版可操作画面。**Restart** 重新启动上一次成功构建。编辑器里的草稿只保留在当前页面，刷新前先导出。

窄屏可切换 **Code / Preview**。**◐** 可改深浅色、文字大小、查看性能、保存 PNG 或隐藏工具栏。按 Esc 或点 **Show controls** 恢复工具栏。切换浏览器尺寸与旋转会保留运行状态。原生切换机型会在对应的专用模拟器上重新启动应用。

想看细节可以选 100% 或 125%。如果设备超出可见区域，点 **Pan** 后拖动画面，触摸不会传给应用。再点一次或按 Esc 回到操作模式。试试[折叠横屏](http://127.0.0.1:4173/?example=Closet&device=foldable&fold=folded&orientation=landscapeLeft)，展开后再旋转。Swift 代码可以用 `@Environment(\.horizontalSizeClass)`、`displayScale`、`UIScreen` 和 `UIDevice` 读取对应参数。

## 和你的编程 Agent 对话开发

先装好并登录 [Claude Code](https://code.claude.com/docs) 或 [Codex](https://developers.openai.com/codex)，再启动 PocketSwift。点编辑器上方的 **Agent**，描述想要的应用。默认用 Claude Code，如果只装了 Codex 就选 Codex。Agent 每写完一批文件，预览就会自动更新。编译失败、启动失败或运行中崩溃时，会把错误和崩溃前的操作发回同一会话，每条消息之后最多自动修 3 次。编译失败期间保留上一版可操作画面。如果你手动改过代码，崩溃后要点 **Fix with Claude** 或 **Fix with Codex** 才会修。

- 接着发消息就能继续修改。每轮都有版本，可点 **Restore** 退回。刷新页面后对话仍可继续。
- 在输入框下方切换 Claude Code 和 Codex，项目会记住选择。切换后，新的 Agent 会收到最近的对话文字，并重新读取当前文件。
- 文件和对话记录保存在 `~/PocketSwift/<项目>`，其中 `App` 目录是 Swift 源码。可用 `POCKET_AGENT_HOME` 改位置。
- Claude Code 只有读写文件的工具，且限于该项目的 `App` 目录，不能执行命令。Codex 要通过 shell 读文件，由它自带的沙箱把命令限制在该目录和系统文件内，不能联网。
- Codex 运行时不读取你的 `config.toml`，所以用的是默认模型和服务商。
- 代码和消息会发给你选的 Agent，并使用你自己账号的额度。
- 只在本机地址启动时可用。`HOST` 或 `ORIGIN` 指向其他地址时会关闭。

## 在自己的 Agent 里预览

`mcp/server.js` 是一个本地 MCP 服务，让 Claude Code、Codex 等 Agent 把 PocketSwift 当作实时预览。安装方法见 [README](../README.zh-CN.md#在-claude-code-或-codex-里直接用)。

| 工具 | 作用 |
| --- | --- |
| `open_preview` | 启动服务，在浏览器里打开应用，返回可用的 SwiftUI API。首次调用会安装依赖 |
| `update_preview` | 编译当前文件并更新预览，返回编译错误、最近一次崩溃，以及你在网页里改过的文件和聊过的内容 |
| `close_preview` | 关闭服务 |

- 其他支持 MCP 的 Agent 可以克隆仓库，把启动命令设为 `node /你的路径/PocketSwift/mcp/server.js`。
- Swift 源码放在你的工作区里，每个应用一个目录，只编译目录顶层的文件。版本保存在 `~/PocketSwift`，可在网页里点 **Restore** 退回。
- 每次更新时，你的 Agent 会附上你的需求和它的改动说明，网页按版本显示。这不是逐字的对话记录。
- 在网页里发消息会用 Claude Code 或 Codex 开一个新会话，带上这些说明，修改同一个目录。原来的 Agent 下次更新时会收到你在网页里聊过的内容和改过的文件。你也可以在网页里改代码、拖滑块。
- 不要让两边同时改。网页里的 Agent 工作时，`update_preview` 会让原来的 Agent 等待，但拦不住它直接写文件。
- 应用崩溃后告诉 Agent 一声，它会取到错误和崩溃前的操作。也可以在网页里点 **Fix with Claude** 或 **Fix with Codex**。
- 服务随 Agent 会话结束而关闭。下次用同一个目录打开，会接着原来的版本。
- 你自己的 Agent 写文件时，权限由它的设置决定。网页里的 Agent 仍受上一节的限制，只是可用的目录换成这个应用的目录。

## 给 Swift 常量加滑块

在本地数值常量的行尾加一条注释，浏览器会生成控件。拖动时复用已编译的程序，保留应用状态。切换到模拟器、导出源码时会写入普通的 Swift 数值。在 Xcode 里可以直接运行这份代码。

```swift
import SwiftUI

struct Stamp: View {
    var body: some View {
        let diameter = 144.0  // @tune 48...280 step 2
        let paint = 0         // @tune Orange | Blue
        Circle()
            .fill(paint == 0 ? Color.orange : Color.blue)
            .frame(width: diameter, height: diameter)
    }
}
```

在 **Open** 里导入上面的 `Stamp.swift`，或者打开 [Bloom](http://127.0.0.1:4173/?example=Bloom) 和 [Orbit](http://127.0.0.1:4173/?example=Orbit) 试试。点击控件标签能跳到对应源码。

在 M3 Pro 和无头 Chrome 159 上，断网连续调整 Bloom 试玩页的花瓣数 60 次。输入到 Swift 新场景提交的中位数为 **1.0 ms**，到下一次动画帧回调为 **9.3 ms**。测量会检查文字和图形更新，未计入显示器延迟。[复测方法](scene-engine.md#调节-swift-常量) · [测试脚本](../bench/tune.mjs)

## 选择输入和输出

| 任务 | 操作 |
| --- | --- |
| 导入源代码 | **Open → Files or ZIP** 或 **Project folder**。支持单个 SwiftUI 应用、独立 View 和多个具名 `#Preview`。多文件项目用 **＋** 添加源码、Metal 或图片 |
| 使用 3D 模型 | 导入 `.usdz` 文件，或者把它放进 Agent 的项目目录，再用 `SCNScene(named: "Rider.usdz")` 读取。支持节点层级、多边形网格、颜色贴图、法线贴图、粗糙度和金属度。颜色要放在贴图里，因为 iOS 的 SceneKit 不读 USDZ 里的顶点颜色。骨骼动画会自动循环播放，也可以用 `animationPlayer(forKey:)` 控制播放、停止、速度和混合比例。每个文件放一段动画，其他动作放在骨头名称相同的单独文件里，再用 `addAnimationPlayer` 加到同一副骨架上，写法见 [Slope](../examples/Slope)。表情变形和不带骨骼的物体动画不会播放。其他格式先在 Blender 里导出成 USDZ |
| 打开已有离线包 | **Open → Offline preview…**，选择 PocketSwift HTML、离线 ZIP 或兼容的 Swift Preview 包。检查模块摘要后点 **Run locally**。包内的 Restart 或 Reload 保留布局，外层 **Reopen** 重置整个查看器。有内嵌源码的 Play 文件可以选择 **Edit saved source**，纯编译产物没有可编辑的 Swift 源码 |
| 独立窗口 | **↗ Preview** 生成沙箱快照。再次点 **↻ Update** 可在相同地址更新，保留设备参数。Shift 点击打开另一份。服务进程重启或缓存淘汰后链接失效 |
| 保存可交互预览 | **↓ HTML** 下载自包含网页，**↓ Offline ZIP** 同时附带单独的许可文件。打开 HTML 即可离线交互。它包含可执行应用和运行时，不含编辑器 |
| 和别人一起改 | **Share…** 可导出带实时控件的 Play 页面。**文件含完整工程源码及打包资源，请先检查再发送** |
| 保存对照报告 | 在 **Compare → Inspect** 里点 **Save report**。独立 HTML 包含两侧截图和差异工具，分享前检查画面里的私人信息 |
| 交给 Xcode | **↓ Xcode ZIP** 保存当前源码及最小 iOS 工程。原有 App 保留原始入口和 `#Preview`。独立 View 自动生成入口，引用文件私有声明时在同一文件的导出副本末尾追加。上真机前设置自己的团队和 Bundle ID |
| 原生截图和录像 | 在 **iOS Simulator** 或 **Compare** 的 **◐** 菜单里选 **Save PNG** 或 **Record iOS**。MP4 只录模拟器画面，最长 60 秒 |

### 命令行离线导出

无需启动服务。输入可以是文件、单个 target 的目录或源代码 ZIP。默认使用项目内的 Swift 编译器。如果环境中显式设置了 `ORIGIN`，命令会将源码发给该地址编译。

```sh
npm run export -- examples/Closet dist/Closet.html --xcode --zip --wasm
node offline.js examples/Closet dist/Palette.html --preview 1
node offline.js examples/Prism dist/Prism.html --xcode --zip --wasm
node offline.js examples/Bloom.swift dist/MyBloom.html --play --zip --xcode
```

第一条输出 `Closet.html`、`Closet.zip`（Xcode）、`Closet-Offline.zip`（`index.html` 和 `licenses.txt`）、`Closet.wasm`。`--preview` 接受从 1 开始的序号或 `Illustration.swift:1`。WASM 模块依赖对应的宿主和 Worker。离线交互请打开 HTML。

### 内置示例

按[发布指南](launch.md)准备素材后打开 `dist/Launch.html`，选一张分享卡片就能试玩对应花型、保存壁纸、复制中英文文案或下载演示视频。

运行 `npm run gallery` 后打开 `dist/Examples.html` 可浏览中英双语示例集。把 `dist/PocketSwift-Demos.zip` 发给同事，解压后就能离线操作 25 个示例、单独预览一个组件，或下载对应的 Xcode 工程。

示例菜单的 **Agent 生成** 分组里有 9 个由 Claude Code 在这里写出的应用，其中 4 个另有英文版。[查看生成它们的消息](../examples/Agent/README.md)。

| 示例 | 适合验证的功能 |
| --- | --- |
| [Bloom · 绽放](../examples/Bloom.swift) | 实时调参、矢量壁纸、从 PNG 恢复花型、分享 Swift 工程 |
| Closet · 搭配手记 | 中文排版、分段选择、矢量绘图、照片、收藏、日历与组件预览 |
| Prism | 多文件、3D 模型、灯光、动画、UIKit 布局和 Metal 色彩效果 |
| FieldNotes | 拍照、选择照片、定位、捏合与旋转。桌面用 Option/Alt 拖动模拟双指 |
| Daybook | 新增、搜索、导航、删除确认、Codable 和本地持久化。打开笔记，点右上角 **More** 执行 **Rename** 或 **Duplicate** |
| Swatches | 颜色、网格、标签页与状态 |
| Relay | 弹簧、计时和交互动画 |
| Orbit | Canvas、GeometryReader、TimelineView 与拖动 |
| [Slope](../examples/Slope) | 游戏循环、Blender 做的 USDZ 人物和骨骼动画、SceneKit 自定义网格、阴影和雾、按住拖动转向、计分和重新开始 |
| Queue | 输入法、列表重排和按 ID 保留子视图状态 |
| Tide / Kit | 按钮、开关、禁用状态和条件布局 |

## 安装与运行边界

- `npm start` 会自动准备 `.tools/` 里的工具。Apple 芯片的 Mac 会下载精简过的官方 Swift 6.3 工具链（130 MB）和 SwiftWasm SDK（75 MB），并用固定的 SHA-256 校验。精简方法见 [scripts/pack-tools.sh](../scripts/pack-tools.sh)。想用 Swift.org 完整包（1.5 GB）可运行 `POCKET_SWIFT=official npm start`，也可以用 `SWIFTC` 指定自己的 Swift 6.3。Linux 可以用 Docker，或先装好 `gcc`、`curl`、`unzip`、`shasum` 和 [Swift 6.3](https://www.swift.org/install/linux/)，版本必须正好是 6.3，不能是 6.3.1 或更高。
- Rust 模块已为 Apple 芯片预编译，源码没改过就直接使用。修改 Rust 源码或设置 `POCKET_RUST=source` 后会在本机编译，这时需要 Xcode Command Line Tools。缺少可用 Rust 目标时，`rust.sh` 会把 1.88.0 和 wasm32-unknown-unknown 安装在项目内，不修改 shell 配置。
- [原生预览](native-preview.md) 需 Apple Silicon Mac、完整 Xcode 和可用 iOS 17+ 模拟器运行时。带 Metal 源码的应用还需要 Xcode Metal Toolchain。只在 `127.0.0.1` 的本地服务中启用。`POCKET_NATIVE=0 npm start` 可关闭。
- 每个项目最多 128 个文件，Swift 和 Metal 源码合计 2 MiB，PNG/JPEG 合计 8 MiB，源代码 ZIP 最大 32 MiB。支持常见图片集中的分辨率和深色变体。按文件名合并一个 target，跨目录同名文件需先改名。不会执行导入工程里的构建脚本、插件或包清单。
- 浏览器实现 SwiftUI 和若干框架的子集。系统字形、手势仲裁、布局、权限、原生转场和渲染可能不同。依赖未实现 Apple API 的代码可直接试 **iOS Simulator**。两条路径均不自动解析 SwiftPM、Pods、多 target 或签名授权配置。范围见[兼容性和基准](scene-engine.md)。
- 只编译和运行可信代码。服务面向单用户，没有账户。`HOST` 不是本机地址时，每个请求都需要启动时打印的链接里的密钥。密钥每次启动都会更换，可用 `POCKET_KEY` 固定。编译器可以访问服务进程可读的文件，原生应用可以使用模拟器获准访问的资源。沙箱快照和已有离线包的运行环境更受限。不要把编译端口暴露到公网，不能把摘要匹配当成作者身份验证。
- 浏览器模式可通过可信私网访问。例如 `HOST=192.168.1.25 ORIGIN=http://192.168.1.25:4173 npm start`。相机、定位和部分摘要校验需要本机回环地址或 HTTPS。镜像构建可用 `docker build -t pocketswift .`，运行用 `docker run --rm --init -p 127.0.0.1:4173:4173 pocketswift`，然后打开打印出的完整链接（含 `?key=`）。`-p` 里要保留 `127.0.0.1`，否则 Docker 会把端口开放到局域网。容器里不能使用 Agent 和 iOS 模拟器。
- 单文件里的 **Draft** 是可选功能。仅在主动配置 `OPENAI_API_KEY` 并提交草稿请求后才会把当前源码、要求和兼容层定义发给选定模型服务。可用 `OPENAI_MODEL` 和 `OPENAI_BASE_URL` 修改模型与服务地址。

## 复核

```sh
npm test
npm run showcase
npm run check:showcase
npm run gallery
npm run bench:tune
npm run test:native
npm run test:ios-web
npm run bench:fidelity
npm run bench:native
npm run bench:interaction
npm run bench:reorder
npm run bench:regression
npm run bench -- http://127.0.0.1:4173
npm run bench:start -- http://127.0.0.1:4173
npm run bench:offline -- dist/Closet.html dist/Prism.html
```

三组同机对照需要本地 Git 历史里有 5f404a4。浏览器测试需要本机 Chrome，或通过 `CHROME_PATH` 指定。原生测试和三项原生基准会创建或复用本项目的专用模拟器，请逐项执行。`bench:start` 最好对刚启动的服务执行。离线基准需要先生成对应 HTML。`bench:interaction` 在联动模式测量从指针松开到两端画布变色的延迟。

`npm run bench:fidelity` 在 `dist/fidelity/` 生成可直接打开的交互报告 `index.html`、原始数据 `results.json` 和每个场景的三张 PNG。报告可以单独复制，断网后也能切换场景、并排查看和拖动分割线，调整差异阈值，切换是否排除安全区。可用 `CASES=Prism,Closet FRAMES=dist/check npm run bench:fidelity` 只复核指定画面。

要复现工具栏联动，可用 **Open → Files or ZIP** 打开 [Toolbar.swift](../tests/fixtures/Toolbar.swift)。选择 **Compare**，开启 **Link touches**。在左侧点 **Add**、**Actions → Add two**，再选 **Actions → Reset → Remove 3**。每次等系统弹出菜单后再点击。iPhone 17、iOS 27.3 的两个色块应依次显示红、绿、蓝、红。其他系统版本可能在不同位置显示确认按钮，可关掉联动单独操作。

[如何参与](../CONTRIBUTING.md) · [静态发布与素材](launch.md) · [实现与性能](scene-engine.md) · [原生工作流](native-preview.md)

项目使用 MIT 许可。依赖包括 [Swift](https://www.swift.org/)、[SwiftWasm SDK](https://github.com/swiftwasm/swift/releases/tag/swift-wasm-6.3-RELEASE)、[Rust](https://www.rust-lang.org/)、[ICU](https://github.com/unicode-org/icu/blob/release-76-1/LICENSE)、[browser_wasi_shim](https://github.com/bjorn3/browser_wasi_shim)、[serve-sim](https://github.com/EvanBacon/serve-sim)、ws、highlight.js、fflate、esbuild 和 playwright-core。离线产物附带运行时声明。
