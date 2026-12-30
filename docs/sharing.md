# From Swift to a playable file

[Try Bloom](Bloom-Play.zip?raw=true) · [Swift example](../examples/Bloom.swift) · [中文说明](#中文说明)

## Pick the smallest thing the recipient needs

| Send | Travels with it | How to open |
| --- | --- | --- |
| A link from the player | Bounded control positions and display options. The recipient needs access to the same hosted page | Open the link. A loopback URL works on your machine only |
| A Bloom card or wallpaper | The rendered image and four numeric settings. The card also prints a short code | Drop an original PNG onto Bloom, or choose **Open artwork** and enter the code |
| A standard preview | A compiled application, its runtime and required image assets | Double-click the HTML or unzip an Offline ZIP first |
| A Play page | **All project sources and assets**, the selected preview, the browser runtime and the current controls | Open the HTML directly. Choose **Swift source** or **Download Xcode project** |
| An Xcode project | A minimal iOS project with Swift literals matching the exported version | Unzip and open `Pocket.xcodeproj` |
| An inspection report | Two screenshots per scene, measurements and a local difference tool | Open the report HTML. It contains stills. Check screenshots for sensitive content before sending |

A standard preview omits the editable project, but compiled code can still expose strings and data. Keep secrets out of both formats. A Play file can be edited outside PocketSwift. Its visible source and executable can disagree. Only run code and previews you trust.

## Give a constant a control

Use a single, local `let` in a view body, function or drawing closure. The declaration must fit on one line. The initial value is an ordinary Swift literal.

```swift
let petals = 7                // @tune 3...15
let twist = 0.76              // @tune -1.5...1.5 step 0.02
let layers = 62               // @tune 10...100 step 2
let palette = 0               // @tune Solar | Tidal | Orchid | Grove
```

- Integer ranges default to a step of one. Decimal steps need a floating-point literal or an explicit `Double` or `CGFloat`. Use plain decimal notation with at most five fractional digits in range bounds and steps.
- The range must divide into 1–10,000 equal steps within ±1,000,000. The starting value must be on a step. Choice lists map 2–12 distinct labels to zero-based integers.
- A project can expose up to 24 controls. Avoid stored properties and globals. A live change re-evaluates the Swift view with its current state. A value copied into state at startup will keep that state.
- The annotation is an opt-in convention implemented by [the parser](../web/tuning.js). It recognizes this narrow form of Swift. It does not evaluate arbitrary expressions.

The [compiler input](../offline.js) replaces the selected literal in a temporary copy. The [Swift runtime](../runtime/Tuning.swift) receives the current values before first render. Moving a slider updates those slots in the [worker](../web/worker.js), so Swift recomputes the view without invoking `swiftc`. The export path instead substitutes ordinary literals. A standalone view receives an entry point for Xcode.

## Round-trip a design

1. Use **Share…** in the editor and review the included files. Download the Play HTML.
2. Open it with the network disabled. Change a value and click its label to find the line.
3. In **Share**, choose **Download interactive HTML**. Open the new file in another browser. The controls start at the saved values. Input fields, photos chosen at runtime and transient gestures are excluded from the saved control data.
4. In the local editor, choose **Open → Offline preview…**, select the Play HTML or Play ZIP and use **Edit saved source**. Review the draft before pressing **Run**.

```sh
npm run export -- examples/Bloom.swift dist/Bloom.html --play --zip --xcode
node offline.js examples/Closet dist/Palette.html --preview 1 --xcode
```

The first command also writes `Bloom-Offline.zip` and `Bloom.zip`. The first ZIP contains an HTML file and licenses. The second contains the Xcode project. The CLI uses the local compiler unless `ORIGIN` is set. The optional `--wasm` export uses the original literals and still requires a compatible host.

## Embed a playground

1. Host a [static Play page](launch.md) at a stable HTTPS address. It includes all project sources and assets. Open that address and set the controls to the version readers should see.
2. In **Share → Embed in a website**, copy the generated HTML into a page that accepts iframes. The local editor and `file://` pages omit this option.
3. Try the article at phone width. Move a slider and choose **Open full**. The new tab starts the application with the edited values. The reader can download a new project there. The compact preview fits its frame even if you were zoomed in.

The embed loads the static page when the iframe nears the viewport. It needs no compiler, API token or parent-page script. The generated sandbox allows scripts and opening an independent tab. It omits same-origin access and sends no referrer. Only embed a site whose contents you trust. A site with restrictive frame policies can block embeds. The local development server always blocks them.

## Why a PNG can reopen a design

In Bloom, `#v1.5.35.q.1` and `B1-5-35-Q-1` describe the same four controls in source order. Each field is a base-36 tick number. The first field is five steps above the minimum of three petals. The last selects Tidal. Only the numeric settings are restored. A fresh animation can be at a different angle from the exported image.

The [Rust reader](../scene/host/artwork.rs) writes a standard PNG `tEXt` chunk immediately after `IHDR`. Import reads at most 128 bytes, checks the header, the two relevant checksums and the shape of the code, then [checks the values](../web/artwork.js) against Bloom's controls. It never decodes user image pixels, looks for executable content or uploads a file. A checksum only helps detect damaged data. If a platform recompresses a picture or moves metadata, use the code printed on the original card.

## 中文说明

**嵌入教程**需要先将包含完整源码的 Play 页面部署到稳定的 HTTPS 地址。调好参数，在 **分享 → 嵌入网页** 里复制代码，粘到支持 iframe 的文章中。嵌入页会自动适应宽度。读者点 **完整试玩** 会新开标签页，沿用调好的参数，应用状态重新初始化。生成的 iframe 限制同源访问并隐藏来源地址，只嵌入可信网站。本地开发服务禁止被嵌入。

- **传效果**可以发普通 HTML 或离线 ZIP。它们含编译产物和运行资源。程序里的字符串、素材和数据仍有可能被读取，工程里不要写入密钥。
- **传可编辑工程**可以用编辑器里的 **Share…**。生成的 Play 页面包含完整源码和工程素材。接收者可以在浏览器里调参数，下载 Xcode 工程，或用 **Open → Offline preview… → Edit saved source** 取出可检查的草稿。
- **传花型**可以发 Bloom 壁纸或卡片原图，也可以只发花型码。如 `B1-5-35-Q-1` 表示八瓣、扭转 0.76、62 层、蓝色。导入只读取文件开头最多 128 字节。若平台压缩了图片，用卡片上印的短码即可。照片、输入框内容和拖动角度不在花型码中。
- **传差异**可以用 **Compare → Inspect → Save report**。报告保留两侧截图和测量数据，支持断网切换场景、拖动分割线、调整阈值。分享前检查截图，避免带出隐私内容。

把 `@tune` 注释放在视图、函数或绘图闭包中的单行局部 `let` 后面。每个工程最多 24 个参数，数值范围在 ±1,000,000 内，要求 1 到 10,000 个等距步长。选项支持 2 到 12 个不同的标签，从 0 开始编号。只有浏览器编译副本会换成运行时读值，源码和 Xcode 工程保持普通 Swift 常量。
