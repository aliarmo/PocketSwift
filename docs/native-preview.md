# 本机 iOS 预览和对照

## 准备

使用 Apple Silicon Mac，选择完整 Xcode 作为开发目录，安装至少一个 iOS 17 或更高版本的 Simulator runtime。Prism 等带 `.metal` 源码的项目还需要 Metal Toolchain。先检查本机已有的组件。

```sh
xcode-select -p
xcrun --sdk iphonesimulator --show-sdk-path
xcrun simctl list runtimes
xcrun --sdk iphonesimulator metal --version
```

缺少 Metal 工具时可在 Xcode 的组件设置中安装，或运行 `xcodebuild -downloadComponent MetalToolchain`。构建使用仓库里的 Rust 工具和 npm 安装的 [serve-sim](https://github.com/EvanBacon/serve-sim) 本机扩展。执行 `npm start`，保持默认的 `127.0.0.1` 监听地址和本机 HTTP 来源。访问 `/capabilities` 可检查 `native` 和 `foldable`。在浏览器中通过其他主机名、私网地址或外部代理访问时，原生通道关闭。

![真实 SwiftUI 与浏览器预览同时运行 Prism](compare.png)

## 三种方式

- **Browser** 只启动 Swift/WASI 和 Rust/WASM。浏览器运行时支持的项目可以导出 HTML，运行期间无需持续连接开发服务器。
- **iOS Simulator** 直接编译原生目标。遇到浏览器兼容层不认识的组件、系统框架或 UIKit 入口，可以在这里单独运行。使用 iOS SDK 真实实现，但仍受模拟器本身能力限制。
- **Compare** 要求两端都能构建。两份实例各自管理状态、权限和持久化数据。**Link touches** 默认为关。开启后从 Browser 一侧转发触点和滚动，按归一化坐标映射到原生屏幕。点开关文字时会将触点平移到原生开关的滑轨中央。键盘、密码框、相机和选图等敏感交互保持独立。两侧布局不同或系统弹窗遮挡时应关掉联动。

切换到 iOS 会将浏览器专用预设映射到可用的原生设备。**iPhone Duo** 还依赖匹配的设备类型、运行时和辅助程序。展开和折叠使用两个物理画面的正确方向，保留运行中应用的状态。换机型时，从对应模拟器的独立容器启动。旋转时等待系统动画结束后再点击。

## 交互和采集

- 单指点击、拖动、滚动和双指手势由 HID 发给当前模拟器。Option/Alt 拖动会产生对称的第二触点。点击原生画面后可用常用键位输入。
- 中文或表情先点原生文本框，再点 **◐ → Type on iOS → Insert**。每次最多 128 个 UTF-16 单元、480 个 UTF-8 字节。启动时在应用临时目录建立两个命名管道，打开后移除路径。只有前台场景里已获焦的 `UIKeyInput` 响应者接收文本。不会读取已有内容，也不改系统剪贴板。
- **◐ → Record iOS** 录制当前方向的无声 MP4。点 **Stop** 保存，最长 60 秒。录像期间禁用重新构建、旋转和换机。下载地址一次有效，60 秒后清理临时文件。**Save PNG** 对当前画面截图，Compare 下可保存两侧。
- **◐ → Performance metrics** 显示最近的活跃窗口。浏览器端是 Worker 往返和提交次数、Swift 求值、Rust 比对、DOM 提交和补丁字节数。iOS 端统计视频传输流量与送入画布的帧。它们对应不同工作量。
- **Inspect** 同时抓取当前两侧画面，切换 **Browser / Split / Difference / iOS**。拖动分割线可对齐轮廓。移动鼠标可读像素，**Threshold** 改变差异阈值，**Exclude safe area insets** 排除设备边缘区域。指标按 RGB 最大通道绝对差大于阈值的像素占比统计，同时显示所有采样通道的平均绝对误差。比较分辨率为逻辑点，超过 1,048,576 个点时等比缩小。
- **Save report** 把两张实际截图、差异指标和 Rust 比较器封装为双语 HTML。断网打开后可切换并排和分割视图，调整阈值或排除安全区。排除安全区只改变统计范围，报告仍会保存完整画面。分享前请检查内容。参见[多场景离线样本](iOS-Compare.zip?raw=true)。

![使用分割线和像素差异工具定位渲染差异](inspect.png)

**测量建议** 先同步方向、主题、字体及应用状态，再暂停时间相关的动画。抓帧不会暂停两个应用时钟。画面中的时间、系统图标、视频压缩、字体栅格化、滚动位置和两个独立启动的动画都会影响结果。画面差异不等于功能覆盖率。

## 实现

1. [源码入口](../web/swift.js) 选择 App 或独立组件。浏览器兼容层只参与 WASI 构建。原生构建接收 Swift、Metal 和图片集。选择组件时在临时副本中更换入口，保留私有声明的文件作用域。
2. [Rust 构建程序](../scene/src/bin/preview-build.rs) 用 `xcrun` 选择 iOS Simulator SDK。Swift 目标为 `arm64-apple-ios17.0-simulator`。为了缩短编辑等待，采用 `-Onone`，原生运行数据代表预览构建。Metal、资源目录和主程序可并行处理。Metal 编译成 `default.metallib`，图片由 actool 处理。没有运行上传项目中的 Shell 阶段。
3. [会话服务](../native/server.js) 在 Compare 中并行准备原生构建和 WASI 构建，通过分阶段响应报告状态。浏览器端首次提交成功后才申请安装和启动。构建结果按输入内容复用，已安装的相同目标重启时可跳过安装。鼠标悬停底部时间栏可查看 compile、boot、install、activate。存在并行阶段，各段耗时不能直接相加。
4. [启动观察器](../native/Ready.m) 收到应用激活事件后等待两次 display link 回调，再写一次性就绪标记。浏览器收到首张有效画面后才将状态改为 Live。首帧计时含浏览器调度、安装、激活和连接开销。
5. [采集与输入](../native/stream.js) 使用 serve-sim 的 SimCapture 和 SimHID。通过本机一次性令牌建立 WebSocket。优先传递 H.264 AVCC 数据，由[浏览器](../web/simulator.js) 的 WebCodecs 解码，呈现前只保留最新已解码帧。增量视频包不能任意丢弃，连接持续积压会关闭。无对应解码能力时使用 JPEG 路径。
6. [对照工具](../web/compare.js) 把抓取的两幅画面交给 [Rust](../scene/host/compare.rs) 分析。调节阈值只需重算热图，应用无需重新构建。

## 生命周期与限制

专用设备以 `PocketSwift · iPhone`、`PocketSwift · iPad` 和 `PocketSwift · Foldable` 命名。服务在 `.tools/devices/` 中保存创建的设备 ID，并用设备名复核。不接受浏览器提交的 UDID，也不操作全局 `booted` 设备。Bundle ID 按项目作用域和入口名生成。示例重启复用容器，每次重新导入项目创建独立作用域。

一个服务同时只保留一个原生显示会话。在另一个标签启动原生预览会断开旧会话。服务存活时，断开连接后通常在 20 秒后结束应用、10 分钟后关闭闲置专用模拟器。退出服务时会尝试结束应用。设备及其本地数据仍保留在 CoreSimulator 中。需要手动释放资源时，请先检查 `xcrun simctl list devices booted`，仅对已确认的专用设备 ID 执行 `xcrun simctl shutdown <UDID>`。

本项目没有提供云端 iOS 集群、真机安装、App Store 签名、完整 Xcode 工作区解析或仅真机具备的硬件。首启可能花费数十秒甚至数分钟，取决于运行时准备和系统负载。

## 复核联动

先关闭正在使用同一批专用模拟器的预览，再执行 `npm run test:native`。这组测试覆盖十个示例的原生编译、折叠与旋转、原生交互、中文输入、录屏、编译失败恢复、两种解码路径和 Xcode 导出。设备配置会影响以下两项测试。

- [折叠屏测试](../tests/duo.mjs)需要 iPhone Duo。开机和切换面板时在四个位置检查色块。折叠旋转到横屏后，一旦出现正确的首帧就发送点击。原生端用专用应用的输入通道确认前台窗口方向和 UIKit 转场状态。刚开机的 Duo 首次旋转还会出现系统暂时丢弃触摸的情况，首个过早到达的手势会排队至旋转后 1.25 秒。后续旋转不使用这段额外保护。每个手势只发送一次。
- [iOS WebKit 测试](../tests/mobile.mjs)通过专用应用将已导出的 Bloom 页面放进本地临时目录，使用 WKWebView 以 file 协议打开。测试通过模拟器触摸暂停应用和选择配色，再检查页面宽度、顶部安全区和导出的 Swift 数值。这项测试不覆盖真机 Safari。
- [工具栏和菜单](../tests/toolbar.mjs)在 iOS 27 的 iPhone 17 上验证。测试只点击 Browser 侧，逐步检查右侧视频里的色块是否随计数器变色。其他机型或系统版本的菜单位置可能不同，因此会跳过该项。手工复核步骤见 [README](guide.zh-CN.md#复核)。

运行 `npm run bench:interaction` 可测量两边从松开指针到画布变色的延迟。运行 `npm run bench:fidelity` 后，直接打开 `dist/fidelity/index.html` 即可逐张对照。两项基准应分别执行。[测试条件与结果](scene-engine.md)包含计时方法、阈值和误差来源。
