<div align="center">

# PocketSwift

**The open-source alternative to the iPhone app preview in OpenAI's Codex Cloud.**

[![CI](https://github.com/aliarmo/PocketSwift/actions/workflows/ci.yml/badge.svg)](https://github.com/aliarmo/PocketSwift/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Status: alpha](https://img.shields.io/badge/status-alpha-orange.svg)

![A coding agent writes a habit tracker from one sentence, then the app is used in the browser](docs/agent.webp)

<sub>One real session, 55 seconds from prompt to finished turn. The wait is sped up.</sub>

[Quick start](#quick-start) · [Features](#features) · [Comparison](#compared-with-codex-cloud) · [Speed](#speed-compared-with-xcode) · [Examples](#examples) · [Roadmap](#roadmap) · [User guide](docs/guide.md) · [简体中文](README.zh-CN.md)

</div>

PocketSwift turns SwiftUI into an iPhone app you can use in the browser, on your own computer and without Xcode. Let your own coding agent (Claude Code or Codex) write it, or open Swift code you already have, and preview it right away. It supports [a subset of SwiftUI](#what-works-today) for now.

## Quick start

You need a Mac with Apple silicon, [Node.js](https://nodejs.org) 22+ and Chrome. On Linux, [use Docker](docs/guide.md#docker), which does not include Agent.

1. **Install and start.**

   ```sh
   git clone https://github.com/aliarmo/PocketSwift.git
   cd PocketSwift
   npm ci
   npm start
   ```

2. **Make an app.** Open the address it prints and describe your app in **Agent**. You can switch agents below the message. No agent? Pick an example or open your own Swift files.
3. **Use it.** Tap, type and scroll in the preview. Send another message to change it.

### Use it from Claude Code or Codex

To stay in your terminal, let your own agent open the preview and keep changing the app in the same conversation. Build errors and crashes go back to it. You need the same Apple silicon Mac, Node.js 22+ and Chrome.

In Claude Code, install the plugin, which contains a skill and an MCP server:

```text
/plugin marketplace add aliarmo/PocketSwift
/plugin install pocketswift@pocketswift
```

Restart Claude Code and say "Use PocketSwift to build a habit tracker". The first use takes a few minutes to set up.

For Codex, install the same plugin from your terminal, then restart Codex:

```sh
codex plugin marketplace add aliarmo/PocketSwift
codex plugin add pocketswift@pocketswift
```

See the [guide](docs/guide.md#preview-from-your-own-agent).

Just looking? [Download the offline demo](docs/Bloom-Play.zip?raw=true). For other options, see the [setup guide](docs/guide.md#setup-and-scope).

## How it works

```text
 prompt ─► your agent  ─► Swift files ─► swiftc ─► WebAssembly ─► browser worker
                ▲                          │                          │
                └── build errors, crashes ─┴──────────────────────────┤
                                                                      ▼
                                             Rust scene diff ─► DOM, Canvas, WebGL
```

Your app runs in a worker, so an endless loop does not freeze the editor. Read the [architecture](docs/architecture.md) and the [implementation and benchmarks (in Chinese)](docs/scene-engine.md).

## Features

- **Chat with your own coding agent.** Switch agents at any time. Describe a screen and keep refining it. Build errors and crashes go back to your agent for up to three automatic fixes. Every turn can be restored.
- **A real app, not a picture.** Taps, typing, scrolling, sheets, navigation and animation run in compiled Swift.
- **Phone, tablet and foldable.** Rotate, fold or set a custom size.
- **Your own source.** Open a Swift file, a folder or a source ZIP.
- **Check it against iOS.** With Xcode installed, run the same source in an iOS Simulator, link touches and inspect the pixel difference. See a [sample report](docs/iOS-Compare.zip?raw=true).
- **Tune without rebuilding.** Add `// @tune 3...15` to a number and drag a slider while the app keeps its state.
- **Send one file.** Export an HTML file that works offline in a sandboxed frame.
- **Continue in Xcode.** Export an Xcode project from the same source.

![The same app in the browser and in the iOS Simulator with linked touches](docs/compare.png)

## Compared with Codex Cloud

| | PocketSwift | iPhone preview in Codex Cloud |
| --- | --- | --- |
| Open source | Yes, MIT | No |
| Price | Free. Agent uses your own coding agent account | ChatGPT Plus, Pro or Business, from $20 a month |
| Builds on | Your own computer | OpenAI-managed computers |
| Who writes the Swift | You or your coding agent | OpenAI's cloud agent |
| SwiftUI | A subset, compiled to WebAssembly | A subset, compiled to WebAssembly |
| Build speed | See [the table below](#speed-compared-with-xcode) | Not published |
| Phone, tablet and foldable | Yes | Yes |
| Xcode project | Yes | Yes |
| Side by side with the iOS Simulator | Built in | Not documented |

Codex Cloud details are from [OpenAI's help page](https://help.openai.com/en/articles/20001545-using-codex-cloud) and its preview plugin 0.2.25, December 2026.

## Speed compared with Xcode

The same computer and the same source. An update changes one title and runs the app again.

| Example | PocketSwift, first build | Xcode, first build | PocketSwift, update | Xcode, update |
| --- | ---: | ---: | ---: | ---: |
| Tide, 1 file, 59 lines | **1.4 s** | 10.5 s | **1.2 s** | 4.2 s |
| Daybook, 1 file, 193 lines | **1.6 s** | 10.4 s | **1.3 s** | 4.7 s |
| Closet, 3 files, 399 lines | **2.6 s** | 11.2 s | **2.4 s** | 5.8 s |

Both are timed until the title is on screen. The first PocketSwift build includes opening the page. The Xcode times cover a Debug build with `xcodebuild`, installing it on the iOS Simulator and launching it. Captured Simulator frames show when the title appears. Starting the PocketSwift server and booting the Simulator are not counted. Each time is the median of three. Repeat it with `npm run bench:xcode`. Apple M3 Pro, Xcode 27.3, Low Power Mode, 31 December 2026. PocketSwift implements only a subset of SwiftUI, so you still need Xcode to build and check an app before release.

## Examples

The source of all 21 examples is in [examples](examples). After starting, open them from the menu at the top left. `npm run gifs` records the 20 clips below: it exports each example to an offline page and operates it with the network off. The blue ring marks each tap.

### Built in

<table>
<tr>
<td align="center" width="25%"><a href="examples/Slope"><img src="docs/examples/Slope.webp" width="170" alt="Slope"><br><b>Slope</b></a><br><sub>3D snowboard game</sub></td>
<td align="center" width="25%"><a href="examples/Bloom.swift"><img src="docs/examples/Bloom.webp" width="170" alt="Bloom"><br><b>Bloom</b></a><br><sub>Generative art with live controls</sub></td>
<td align="center" width="25%"><a href="examples/Prism"><img src="docs/examples/Prism.webp" width="170" alt="Prism"><br><b>Prism</b></a><br><sub>3D model and finishes</sub></td>
<td align="center" width="25%"><a href="examples/Orbit.swift"><img src="docs/examples/Orbit.webp" width="170" alt="Orbit"><br><b>Orbit</b></a><br><sub>Canvas animation and dragging</sub></td>
</tr>
<tr>
<td align="center" width="25%"><a href="examples/Relay.swift"><img src="docs/examples/Relay.webp" width="170" alt="Relay"><br><b>Relay</b></a><br><sub>Spring animation</sub></td>
<td align="center" width="25%"><a href="examples/Closet"><img src="docs/examples/Closet.webp" width="170" alt="Closet"><br><b>Closet</b></a><br><sub>Outfit planner, in Chinese</sub></td>
<td align="center" width="25%"><a href="examples/Daybook.swift"><img src="docs/examples/Daybook.webp" width="170" alt="Daybook"><br><b>Daybook</b></a><br><sub>Notes with navigation and storage</sub></td>
<td align="center" width="25%"><a href="examples/Queue.swift"><img src="docs/examples/Queue.webp" width="170" alt="Queue"><br><b>Queue</b></a><br><sub>Reading list with input and reordering</sub></td>
</tr>
<tr>
<td align="center" width="25%"><a href="examples/Swatches.swift"><img src="docs/examples/Swatches.webp" width="170" alt="Swatches"><br><b>Swatches</b></a><br><sub>Color library with a grid and tabs</sub></td>
<td align="center" width="25%"><a href="examples/Tide.swift"><img src="docs/examples/Tide.webp" width="170" alt="Tide"><br><b>Tide</b></a><br><sub>Water tracker</sub></td>
<td align="center" width="25%"><a href="examples/Kit.swift"><img src="docs/examples/Kit.webp" width="170" alt="Kit"><br><b>Kit</b></a><br><sub>Checklist</sub></td>
<td align="center" width="25%"><a href="examples/FieldNotes"><img src="docs/examples/FieldNotes.webp" width="170" alt="FieldNotes"><br><b>FieldNotes</b></a><br><sub>Field notes with photos and location</sub></td>
</tr>
</table>

Slope matches the only app in [OpenAI's demo video](https://x.com/openaidevs/status/2137619257206976604): a snowboard game where you steer left and right and tap Flip in the air for a backflip worth 500 points. The game in the video is 3D. Slope is the same idea written again with SceneKit. The rider is a USDZ model file made in Blender, with skeletal animations. The snow, trees and mountains are 3D meshes generated in code, and so are the clouds and the grain of snow and rock. The name, rider and artwork are its own. It is not a port of that game and does not look as good.

### Made with Agent

Claude Code wrote these apps in PocketSwift from one to three messages each. The source is unedited. There are nine, and eight are shown here. The apps are in Chinese. Read [the messages that made them](examples/Agent/README.md).

<table>
<tr>
<td align="center" width="25%"><a href="examples/Agent/Habits"><img src="docs/examples/Habits.webp" width="170" alt="Habits"><br><b>Habits</b></a><br><sub>Habit tracker</sub></td>
<td align="center" width="25%"><a href="examples/Agent/Recipes"><img src="docs/examples/Recipes.webp" width="170" alt="Recipes"><br><b>Recipes</b></a><br><sub>Recipes</sub></td>
<td align="center" width="25%"><a href="examples/Agent/Workouts"><img src="docs/examples/Workouts.webp" width="170" alt="Workouts"><br><b>Workouts</b></a><br><sub>Workout log</sub></td>
<td align="center" width="25%"><a href="examples/Agent/Trips"><img src="docs/examples/Trips.webp" width="170" alt="Trips"><br><b>Trips</b></a><br><sub>Trip planner</sub></td>
</tr>
<tr>
<td align="center" width="25%"><a href="examples/Agent/Reading"><img src="docs/examples/Reading.webp" width="170" alt="Reading"><br><b>Reading</b></a><br><sub>Reading journal</sub></td>
<td align="center" width="25%"><a href="examples/Agent/Water"><img src="docs/examples/Water.webp" width="170" alt="Water"><br><b>Water</b></a><br><sub>Water reminder</sub></td>
<td align="center" width="25%"><a href="examples/Agent/Todo"><img src="docs/examples/Todo.webp" width="170" alt="Todo"><br><b>Todo</b></a><br><sub>To-do list</sub></td>
<td align="center" width="25%"><a href="examples/Agent/Pomodoro"><img src="docs/examples/Pomodoro.webp" width="170" alt="Pomodoro"><br><b>Pomodoro</b></a><br><sub>Pomodoro timer</sub></td>
</tr>
</table>

## What works today

PocketSwift is in alpha and covers a **subset** of SwiftUI. It works best for apps written from scratch, and Agent knows which APIs it can use. Existing projects may need changes before they compile.

| Area | Status |
| --- | --- |
| Layout, text, controls, lists, forms, sheets, navigation, tabs | Supported, with small differences from iOS |
| State, Observation, Combine, SwiftData, async tasks | Common uses |
| Shapes, Canvas, Charts, animation, gestures | Common uses |
| UIKit | Basic views, labels, buttons, text fields and some anchor constraints |
| SceneKit | Common geometries, custom meshes, textures, USDZ models with skeletal animation, shadows from a directional light, fog. No physics or particles |
| Metal | Simple color effects in SwiftUI shaders. No direct Metal rendering |
| CryptoKit | SHA-256 and HMAC-SHA256. No encryption such as AES |

## Roadmap

The goal is to support more Apple frameworks and APIs, so that more Swift code previews without changes.

1. **Support PencilKit.** The drawing canvas, the tool picker and `PKToolPickerCustomItem`.
2. **Add APIs for Apple Pencil, SceneKit and inspectors.** `.inspector`, `UIPencilInteraction`, `SCNView.Option` and `SCNRenderingAPI`.
3. **Add common SwiftUI APIs.** `phaseAnimator`, `draggable`, `dropDestination` and `AnyTransition.modifier` first.
4. **Support more frameworks.** SpriteKit and Core Image first, then ModelIO and 3D display with RealityKit.
5. **Complete the frameworks that exist.** UIKit, SceneKit, Metal and CryptoKit still lack many APIs. See [the table above](#what-works-today).
6. **Handle larger existing projects.** Improve SwiftPM, CocoaPods and multiple targets, and publish the build pass rate of real projects for each release.

ARKit depends on a real device's camera and sensors and is not planned for now. Core ML needs the iOS Simulator for now.

## Documentation

- [Apps made with Agent](examples/Agent/README.md): nine apps and the messages that made them
- [User guide](docs/guide.md): editor, Agent, import limits, export commands, examples
- [Implementation and benchmarks](docs/scene-engine.md) (in Chinese) · [Native preview](docs/native-preview.md) (in Chinese) · [Sharing](docs/sharing.md)
- [Changelog](CHANGELOG.md)

## Contributing

Bug reports, missing APIs and small Swift examples are welcome in English or Chinese. Start with [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE). Bundled components keep [their own licenses](notices).
