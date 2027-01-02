# 预览功能、实现和实测结果

PocketSwift 提供两个执行环境。**Browser** 在浏览器 Worker 中运行 Swift 和 Rust 两个 WASM 模块。**iOS Simulator** 用 Apple SDK 构建，直接在本机模拟器内运行。**Compare** 同时运行这两个实例。用 [Inspect](native-preview.md) 检查具体画面，可以把尺寸误差、输入行为和计算性能分开判断。

## 能力对照

下表列出 PocketSwift 各环节的实现和边界。源码编译、已有离线包兼容、真实 iOS 运行各自有独立的验证方式。

| 环节 | 实现和边界 |
| --- | --- |
| 输入 | 编辑和导入多文件、目录、ZIP、PNG/JPEG 图片集、USDZ 模型与 Metal。原有 App 直接导出源文件。可给独立 View 生成入口 |
| 组件预览 | 可在 App 与多个具名 `#Preview` 之间选择。支持单行 `@Previewable @State`。提取入口时跳过注释、字符串和嵌套花括号。宏参数中的设备和 traits 没有完整语义 |
| 运行 | 本地 Swift 6.3 → WASI Preview 1。Rust 处理身份、属性、排序和布局标志 |
| 设备与窗口 | Browser 提供手机、折叠屏、平板和全窗口预设，覆盖尺寸类别、显示倍率与安全区，另有自定义尺寸、iPhone、iPad、Duo、主题和文字大小。改变布局保留当前状态。原生换设备时要重新启动 |
| 独立预览 | `↗ Preview` 生成受限快照。`↻ Update` 校验上次发布版本，失败保留旧版。一个进程最多缓存 8 份、合计 64 MiB。地址只在当前服务和缓存存活期间有效 |
| 离线文件 | 可导入并检查已有离线包，在隔离环境中运行。自己的项目可导出交互 HTML、离线 ZIP、独立 WASM 与 Xcode ZIP。加载原包使用其附带的运行时 |
| 原生检查 | Rust 在本机调度 Swift、Metal、actool 构建。iPhone、iPad 和可用的 Duo。H.264 / JPEG 画面、触控、滚动、文字、联动、分割线、热图、PNG 和无声 MP4 |
| 部署 | 本地单用户服务。不含账户、认证和发布系统。仅对可信源码使用编译服务 |

### Browser 中的 Swift 接口

| 范围 | 已接入的代表功能 | 限制与复查入口 |
| --- | --- | --- |
| 状态与视图 | `State`、`Binding`、`GestureState`、`FocusState`、`StateObject`、`ObservedObject`、`EnvironmentObject`、`AppStorage`、按 ID 保留状态的 ForEach | 用当前视图路径管理状态。已有页面的存储按项目区分，沙箱禁用本地存储时会退回内存。[表单测试](../tests/forms.test.js) |
| 布局与控件 | Stack、ScrollView、GeometryReader、网格、List、Form、TextField、SecureField、TextEditor、Slider、Toggle、Stepper、Picker、DatePicker、ProgressView、DisclosureGroup | Flex、Grid 和尺寸反馈。日期、文本、键盘和字体仍依赖浏览器。Lazy 容器没有原生的完整虚拟列表语义。[搭配手记](../tests/closet.test.js) |
| 导航与弹窗 | TabView、NavigationStack、NavigationPath、按值查找目的地、搜索、sheet、fullScreenCover、alert、confirmationDialog 和 dismiss | 有限层级的路由栈，系统转场和辅助功能细节有差异。[Daybook](../tests/daybook.test.js) |
| 工具栏和菜单 | ToolbarItem、ToolbarItemGroup、顶部、底部、主标题、返回、嵌套 Menu、禁用、取消、方向键和 Esc | 每个导航页保留自己的工具栏。根据触发元素和安全区定位。没有完整实现系统对溢出项的自动折叠、键盘工具栏、玻璃材质及呈现动画。[浏览器用例](../tests/toolbar.test.js)和[双端联动](../tests/toolbar.mjs) |
| 事件与并发 | onAppear、onDisappear、onChange、task(id:)、Swift actor、Task、计时器、延迟调用和取消 | Swift 单 Worker 执行队列，使用指定版本的实验性执行器接口。没有完整的 Combine 或多线程 GCD。[异步](../tests/async.test.js) 与[时钟](../tests/clock.test.js) |
| 手势与动画 | 拖动、双击、长按、捏合、旋转、Option / Alt 模拟双指。TimelineView、弹簧、延迟、重复、显式动画和局部动画 | 浏览器 Pointer Events 与 Web Animations 实现。手势之间的优先级和中断语义有差异。[设备](../tests/devices.test.js) 与[动效](../tests/motion.test.js) |
| 图片与设备 | 图片集的深浅色和倍率、PhotosPicker、选择图片后加载 Data、相机、定位 | 设备能力受浏览器权限、上下文及硬件限制。系统图标为自绘子集。隔离快照限制设备和网络访问。[Field Notes](../examples/FieldNotes/) |
| 2D 与 3D | Shape、Path、Canvas，WebGL2 实例绘制，SceneKit 常见几何体、自定义网格（顶点、法线、顶点颜色、贴图坐标）、颜色贴图和法线贴图、USDZ 模型文件和骨骼动画（多段可混合）、基于物理的材质（粗糙度和金属度）、一个平行光的投影阴影、雾、背景图、相机、灯光、材质和节点动画 | 简单大批量填充才使用实例绘制。3D 需要 WebGL2，缺少粒子、物理与环境光照。模型只读二进制 USD 内容，每个顶点最多跟随四根骨头，忽略表情变形、不带骨骼的物体动画、细分曲面、粗糙度贴图和透明贴图。贴图只用于带贴图坐标的自定义网格和模型，自定义网格只使用第一个材质。[网格、贴图、阴影和雾](../tests/mesh.test.js)，[模型文件](../tests/model.test.js)。没有通用 Lottie 接口。[Prism](../examples/Prism/) |
| 嵌入系统视图 | UIViewRepresentable、基础 UIView、UILabel、UIButton、部分锚点约束、简单 Metal 颜色效果 | Rust 约束求解每个根最多 128 个子视图。只转换受支持的 `[[stitchable]]` 颜色运算到 GLSL。复杂 UIKit 和 Metal 代码应使用原生模式 |

两种源码编译路径均以一个 target 为单位。不会自动安装 SwiftPM、Pods 或工程插件，也不执行第三方 Xcode 构建脚本。完整 UIKit、SceneKit、Metal 或其他 Apple API 的行为以对应版本的 Apple SDK 及设备为准。

## 浏览器更新性能

在 Apple M3 Pro、Node 22.24.0、Chrome 159.0.8154.113 无头模式下，使用同一份[基准 Swift 程序](../bench/preview.mjs)。原版取自提交 `5f404a4`，第二组只为原版的 Swift 编译添加 `-O`。新版使用 Swift 6.3 优化构建与 Rust 1.88.0 release。三组按轮次轮换运行顺序。每轮预热 15 次、测量 100 次，分别取三轮 P50 和 P95 的中位数。Chrome 的计时分辨率约为 0.1 毫秒。

| 列表行数 | 原版 P50 / P95，ms | 原版加 -O，ms | 新版，ms |
| ---: | ---: | ---: | ---: |
| 10 | 0.2 / 0.3 | 0.1 / 0.2 | 0.1 / 0.2 |
| 500 | 2.5 / 4.1 | 2.0 / 4.2 | 0.6 / 1.4 |
| 2,000 | 16.6 / 17.5 | 14.5 / 17.4 | 1.9 / 2.1 |

**测量的是更新列表外一个计数器的成本。** 从脚本点击按钮计到 MutationObserver 收到文本或子树变更，包括排队、Worker 往返、Swift 求值、Rust 比对和 DOM 提交。未计入绘制合成、实际触摸延迟和首次构建。

2,000 行三轮中，新版 P50 均为 1.9 ms，原版为 16.6、10.4、16.6 ms。以上为 2026-12-30 用 `npm run bench:regression` 重测的结果。较早版本的新版 P50 为 0.8 ms，变慢的原因尚未查明。原版每轮累计插入、移除的元素各为 400,500 个。新版均为 0，计数器仍更新到 115，按钮保持同一 DOM 对象。编译参数、Swift 的列表遍历、二进制协议、Rust 比对和 DOM 复用都参与了优化。

### 调节 Swift 常量

运行 `npm run bench:tune` 可复测[花瓣数滑块](../bench/tune.mjs)。进入 Bloom 并暂停动画，禁用网络后预热 8 次，再测 60 次。每次都确认 Swift 生成的花瓣数文字和 Canvas 绘图指令同时更新，暂停状态保持不变。两个入口各自复用一个 Worker，测量期间 HTTP 请求均为 0。

| 入口 | input 到场景提交 P50 / P95 | input 到下一次动画帧回调 P50 / P95 |
| --- | ---: | ---: |
| 编辑器，含源码回写 | 3.0 / 4.8 ms | 8.1 / 17.1 ms |
| 试玩页 | 1.0 / 1.3 ms | 9.3 / 17.7 ms |

起点为脚本派发滑块的 `input` 事件。用 MutationObserver 检查场景提交，再等待下一次 `requestAnimationFrame`。两项均不含物理输入、显示器扫描输出或首次编译时间。此路径适用于已标注的数值，任意改写 Swift 逻辑仍需重新编译。

### 更新顺序变化时

[重排基准](../bench/reorder.mjs) 使用带固定 ID 的 2,000 行，每种操作预热 5 次、测 30 次。逐次校验所有行的对象身份及排列。这里的一次移动指观察到的既有元素重新插入。

| 操作 | 每次最多移动 | P50 / P95，ms |
| --- | ---: | ---: |
| 末行移到首行 | 1 | 0.9 / 6.0 |
| 交换相邻两行 | 1 | 0.7 / 4.4 |
| 整表反转 | 1,999 | 7.0 / 12.0 |

加入最长递增子序列算法前，相同的末行移到首行会移动 1,999 个元素，耗时 2.5 / 10.7 ms。整表反转仍需移动绝大多数节点。这个场景更容易受 DOM 工作量和系统负载影响。

## 启动和重启

[启动基准](../bench/start.mjs) 对刚启动的本机服务器逐个打开项目。每个项目第一次运行的服务内程序缓存为空，预编译的 Swift 兼容层已就绪。其后测三次刷新与 Restart，列出中位数。单位为毫秒，从页面发起运行到首次 UI 提交，包含编译请求。刷新会重新请求缓存中的程序，Restart 复用已编译的模块并创建新的应用实例，没有第二次编译请求。

| 示例 | 首次运行 | 刷新 | Restart |
| --- | ---: | ---: | ---: |
| Tide | 1,744 | 55 | 21 |
| Prism | 775 | 63 | 27 |
| Daybook | 918 | 54 | 21 |
| Orbit | 791 | 124 | 25 |
| FieldNotes | 1,593 | 61 | 19 |
| Queue | 945 | 65 | 22 |
| Swatches | 869 | 57 | 24 |
| Kit | 1,056 | 59 | 21 |
| Relay | 1,206 | 61 | 23 |
| Closet | 1,706 | 141 | 25 |
| Bloom | 964 | 69 | 38 |

2026-12-30 单次运行的结果。首次运行受系统负载影响较大。

同时打开多个项目时，[编译服务](../compiler.js)会合并内容相同的任务。并行度为 8 及以上的机器最多执行两个浏览器构建，其余机器执行一个。已缓存的程序可以直接返回。HTTP 服务最多同时受理 8 个浏览器编译请求，另有一个导出或草稿请求。成功构建的压缩程序按最近使用顺序保留在内存中，最多 16 份、共 64 MiB。失败的结果不缓存。[多标签页测试](../tests/tabs.test.js)覆盖相同与不同项目并发、画面状态独立和失败后重试。

### 离线启动

用[离线基准](../bench/offline.mjs)分别打开 7 个新的 Chrome 页面，禁用网络，按 `file://` 装载单文件，计时到出现第一个视图节点。包括 HTML 解析、解压、WASM 编译和 Worker 初始化。脚本会检查页面异常以及 HTTP 请求。

| 构建 | HTML 大小，字节 | 首次提交中位数 |
| --- | ---: | ---: |
| Bloom，含源码和控件的试玩页 | 7,041,599 | 167 ms |
| Prism | 7,096,080 | 156 ms |
| Closet，保留日历和时区数据 | 13,774,448 | 237 ms |
| Closet，完整 ICU 数据 | 27,625,036 | 349 ms |

[编译器](../compiler.js)优先使用 FoundationEssentials，日历和格式化等需求会启用完整 Foundation。对于只需日历和时区的项目，可以按 Closet 的做法独占一行写 `// PocketSwift: calendar-data-only`。这样会移除与日期无关的部分字典、排序和本地化资源，依赖这些数据的项目请保留默认配置。

[Rust 工具](../scene/src/bin/calendar-data.rs)读取固定版本 SDK 的 ICU 数据对象，生成单独的精简对象。它会校验格式，失败时回退到完整数据，不改 SDK。可用 `POCKET_ICU=full node offline.js examples/Closet dist/Full.html` 强制完整构建。跨时区、跨日和夏令时测试见[导出测试](../tests/export.test.js)。

试玩页可用 `npm run showcase` 生成，再执行 `node bench/offline.mjs dist/play/index.html`。

### 原生启动与视频

[原生基准](../bench/stream.mjs) 使用 iOS 27.3、已开机的专用 iPhone 17 和持续旋转的 Prism。第一次原生画面用时 3,947 ms，包含编译、安装、启动、连接与首帧。预热 3 秒后连续三个 5 秒窗口的 H.264 解码速率分别为 59.97、59.96、60.16 帧/秒，Canvas 提交速率为 59.97、59.96、59.96 帧/秒，WebSocket 二进制流量分别为 14.97、15.49、15.70 Mb/s。窗口边界可能有一帧正在等待绘制。画布提交次数不等同于显示器刷新次数。静止页面可以减少发送帧数。

上述数字不包含冷启动 CoreSimulator 的等待。两次实测专用 iPad 从关机到首帧分别约 57 秒和 69 秒，热机约 3 至 5 秒。首次创建、解压或系统负载偏高时可能需要几分钟。只需浏览器预览时不必启动模拟器。

### 松开指针到画布变色

[交互基准](../bench/interaction.mjs)在 Compare 中开启 Link touches，两侧运行同一份[色块应用](../tests/fixtures/Panels.swift)。点击左侧上半屏，红色与绿色交替。预热 5 次，测量 30 次，每次都确认两边的像素达到目标颜色后才继续。设备为同一台专用 iPhone 17，原生画面走 H.264。

| 路径 | P50 | P95 | 最大值 |
| --- | ---: | ---: | ---: |
| Browser | 10.3 ms | 17.2 ms | 17.8 ms |
| iOS Simulator | 55.6 ms | 78.1 ms | 78.2 ms |

从文档捕获 `pointerup` 开始，用 `requestAnimationFrame` 逐帧读取两边画布上一处像素，计时到初次观察到目标颜色。测量包含帧调度和读回开销，60 Hz 下采样间隔约 16.7 ms。未计入按住时间、实际触屏设备和显示器响应。这组延迟与仅测 DOM 提交的列表基准不能直接比较。

## 与 iOS 模拟器比较静态画面

[对照脚本](../bench/fidelity.mjs)在独立的应用数据空间中并排运行同一份源码。使用 iPhone 17 的 402 × 874 逻辑点，固定浅色与默认文字大小。Prism 和 Cobalt 为同一示例的两种材质，关闭旋转，检测到模型颜色后再取帧。Relay 关闭自动动画，Orbit 关闭时钟并固定相位，Bloom 暂停动画。其余采用初始页面。

每个采样点取 RGB 三个通道绝对差的最大值，严格大于 32 计为超阈值。整屏共 351,348 点，排除顶部 62 和底部 34 个逻辑点后剩下 312,756 点。内容区均差取所有采样点三个通道绝对差的平均值，范围 0 到 255。

| 画面 | 整屏超阈值 | 内容区超阈值 | 内容区均差 |
| --- | ---: | ---: | ---: |
| Prism | 1.92% | 1.20% | 1.42 |
| Cobalt | 1.89% | 1.17% | 1.43 |
| Tide | 2.03% | 1.25% | 1.27 |
| Kit | 1.61% | 0.77% | 0.71 |
| Queue | 2.64% | 1.93% | 1.81 |
| FieldNotes | 1.98% | 1.19% | 1.51 |
| Closet | 4.05% | 3.74% | 5.06 |
| Daybook | 1.84% | 1.03% | 1.61 |
| Swatches | 2.18% | 1.41% | 2.39 |
| Relay | 1.86% | 1.05% | 1.90 |
| Orbit | 2.05% | 1.27% | 0.82 |
| Bloom | 6.26% | 6.00% | 3.59 |

改动前的静态 Prism 内容区超阈值比例为 15.03%。调整投影、灯光和布局后的同状态画面为 1.20%。Orbit 的原生滑杆与浏览器默认滑杆占用高度相差约 5 个逻辑点，校准后轨道中心更接近，比例从 4.37% 降至 1.27%。Closet 仍有日期选择器、图标、中文排版和绘图边缘差异。

这是一轮本机模拟器采集。时间、视频压缩、文字栅格化与系统版本都会影响结果。静态画面无法代表动画、崩溃率、触控延迟或 API 兼容程度。执行 `npm run bench:fidelity` 后打开 `dist/fidelity/index.html` 查看三图对照和可拖动的分割线。原始计数在同目录的 `results.json`。

## 实现与维护

- [Swift 兼容层](../runtime/Preview.swift) 每次事件重新求值，输出小端 uint32 序列。每个节点写入类型、父索引、64 位路径键、动作槽、负载字节数及对齐的负载。普通文本为 UTF-8，Canvas 写数值记录。还需线性扫描视图树，没有实现属性级的局部 Swift 依赖追踪。
- [Rust 场景模块](../scene/src/lib.rs) 使用双缓冲。先按先序位置匹配，结构变化时才建立身份索引。按父 ID、路径键和类型保留节点，更新动作映射。仅为顺序发生变化的父节点计算最长递增子序列。输入上限为 16 MiB、100,000 个节点和 256 层。
- [Worker](../web/worker.js) 在独立模块间复制连续场景数据。跨线程只转移 SET、PLACE、REMOVE 指令和必要的资源。主线程同一时刻只允许一项在途请求，可合并拖动采样和测量，保留按下、释放和文本提交。没有时间驱动任务时不需要常驻帧循环。
- [Rust 宿主模块](../scene/host/) 提供几何、约束、材质表达式、动画采样、离线包元数据和画面对比计算。[浏览器宿主](../web/render.js) 负责 DOM、输入、可访问性及绘图。原生构建由[独立 Rust 程序](../scene/src/bin/preview-build.rs) 调度。
- 复核命令见 [README](guide.zh-CN.md#复核)。`npm run bench:regression` 读取 Git 对象到临时目录，并且不切换当前分支。缺少该提交的浅克隆可直接用 `npm run bench -- http://127.0.0.1:4173` 测当前版本。
