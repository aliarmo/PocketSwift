<div align="center">

# PocketSwift

**The open-source alternative to the iPhone app preview in OpenAI's Codex Cloud. Describe it, tap it.**

[![CI](https://github.com/aliarmo/PocketSwift/actions/workflows/ci.yml/badge.svg)](https://github.com/aliarmo/PocketSwift/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Status: alpha](https://img.shields.io/badge/status-alpha-orange.svg)

![A coding agent writes a habit tracker from one sentence, then the app is used in the browser](docs/agent.webp)

<sub>One real session, 55 seconds from prompt to finished turn. The wait is sped up.</sub>

[Quick start](#quick-start) · [Features](#features) · [Comparison](#compared-with-codex-cloud) · [Roadmap](#roadmap) · [User guide](docs/guide.md) · [简体中文](README.zh-CN.md)

</div>

PocketSwift turns SwiftUI into an iPhone app you can use in the browser, on your own computer and without Xcode. Let your own coding agent (Claude Code or Codex) write it, or open Swift code you already have. It compiles to WebAssembly and runs beside the editor.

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

Restart Claude Code and say "Use PocketSwift to build a habit tracker". The first use downloads about 200 MB and takes a few minutes.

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
| Phone, tablet and foldable | Yes | Yes |
| Xcode project | Yes | Yes |
| Side by side with the iOS Simulator | Built in | Not documented |
| Live preview on your phone | No | Yes, through a private link |

Codex Cloud details are from [OpenAI's help page](https://help.openai.com/en/articles/20001545-using-codex-cloud) and its preview plugin 0.2.25, December 2026.

### Measured

| PocketSwift | Result | Command |
| --- | ---: | --- |
| First build to first screen, 11 examples | 0.96 s median, 0.8–1.7 s | `npm run bench:start` |
| Restart the app | 23 ms median | `npm run bench:start` |
| Update a counter above 2,000 rows | 1.9 ms p50 | `npm run bench:regression` |
| Open OpenAI's own sample app, Brew, as an offline file | 139 ms, 7.1 MB | `npm run bench:offline` |
| Pixels that visibly differ from iOS, 12 screens | 1.2% median, 0.8–6.0% | `npm run bench:fidelity` |

Apple M3 Pro, Chrome 159, 30 December 2026. The iOS comparison is from an [earlier run](docs/scene-engine.md). These are PocketSwift's own times. Codex Cloud has not been timed.

## What works today

PocketSwift is in alpha and covers a **subset** of SwiftUI. It works best for apps written from scratch, and Agent knows which APIs it can use. Most existing projects need changes before they compile.

| Area | Status |
| --- | --- |
| Layout, text, controls, lists, forms, sheets, navigation, tabs | Supported, with small differences from iOS |
| State, Observation, Combine, SwiftData, async tasks | Common uses |
| Shapes, Canvas, Charts, animation, gestures | Common uses |
| UIKit, SceneKit, Metal | Small subset |

## Roadmap

What still separates PocketSwift from its goal:

1. **Compile more unmodified apps.** Publish the pass rate for each release.
2. **Fill in missing APIs.** `phaseAnimator`, custom `AnyTransition.modifier` and `UITextChecker` first. Core ML and Core Image need the iOS Simulator for now.
3. **Match iOS more closely.** Reduce the remaining layout and control differences.
4. **Handle larger projects.** SwiftPM packages, CocoaPods and several targets are limited or manual today.

## Documentation

- [Apps made with Agent](examples/Agent/README.md): nine apps and the messages that made them
- [User guide](docs/guide.md): editor, Agent, import limits, export commands, examples
- [Implementation and benchmarks](docs/scene-engine.md) (in Chinese) · [Native preview](docs/native-preview.md) (in Chinese) · [Sharing](docs/sharing.md)
- [Changelog](CHANGELOG.md)

## Contributing

Bug reports, missing APIs and small Swift examples are welcome in English or Chinese. Start with [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE). Bundled components keep [their own licenses](notices).
