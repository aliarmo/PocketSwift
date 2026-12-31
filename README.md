<div align="center">

# PocketSwift

**The open-source alternative to the iPhone app preview in OpenAI's Codex Cloud. Describe it, tap it.**

[![CI](https://github.com/aliarmo/PocketSwift/actions/workflows/ci.yml/badge.svg)](https://github.com/aliarmo/PocketSwift/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Status: alpha](https://img.shields.io/badge/status-alpha-orange.svg)

![Claude Code writes a habit tracker from one sentence, then the app is used in the browser](docs/agent.webp)

<sub>One real session, 55 seconds from prompt to finished turn. The wait is sped up.</sub>

[Quick start](#quick-start) · [Features](#features) · [Comparison](#compared-with-codex-cloud) · [Roadmap](#roadmap) · [User guide](docs/guide.md) · [简体中文](README.zh-CN.md)

</div>

PocketSwift turns SwiftUI into an iPhone app you can use in the browser, on your own Mac and without Xcode. Describe the app to your own [Claude Code](https://code.claude.com/docs), or bring your own Swift. It compiles to WebAssembly and runs beside the editor.

## Quick start

You need a Mac with Apple silicon, [Node.js](https://nodejs.org) 22+ and Chrome.

1. **Install and start.** The first run downloads about 200 MB.

   ```sh
   git clone https://github.com/aliarmo/PocketSwift.git
   cd PocketSwift
   npm ci
   npm start
   ```

2. **Make an app.** Open the address it prints and describe your app in **Agent**. No Claude Code? Pick an example or open your own Swift files.
3. **Use it.** Tap, type and scroll in the preview. Send another message to change it.

Just looking? [Download the offline demo](docs/Bloom-Play.zip?raw=true). For Linux and other options, see the [setup guide](docs/guide.md#setup-and-scope).

## How it works

```text
 prompt ─► Claude Code ─► Swift files ─► swiftc ─► WebAssembly ─► browser worker
                ▲                          │                          │
                └── build errors, crashes ─┴──────────────────────────┤
                                                                      ▼
                                             Rust scene diff ─► DOM, Canvas, WebGL
```

Your app runs in a worker, so an endless loop does not freeze the editor. [Read the architecture](docs/architecture.md).

## Features

- **Chat to app.** Describe a screen and keep refining it. Build errors and crashes go back to Claude for up to three automatic fixes. Every turn can be restored.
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
| Price | Free. Agent uses your own Claude Code account | ChatGPT Plus, Pro or Business, from $20 a month |
| Builds on | Your own Mac | OpenAI-managed computers |
| Who writes the Swift | You or Claude Code | Codex |
| SwiftUI | A subset, compiled to WebAssembly | A subset, compiled to WebAssembly |
| Phone, tablet and foldable | Yes | Yes |
| Xcode project | Yes | Yes |
| Side by side with the iOS Simulator | Built in | Not documented |
| Live preview on your phone | [Not yet](#roadmap) | Yes, through a private link |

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

PocketSwift is in alpha and covers a **subset** of SwiftUI. It is best at apps written for it, and Agent knows which APIs it can use. Most existing projects need changes before they compile.

| Area | Status |
| --- | --- |
| Layout, text, controls, lists, forms, sheets, navigation, tabs | Supported, with some differences from iOS |
| State, Observation, Combine, SwiftData, async tasks | Common uses |
| Shapes, Canvas, Charts, animation, gestures | Common uses |
| UIKit, SceneKit, Metal | Small subset |

## Roadmap

What still separates PocketSwift from its goal:

1. **Open it on your phone.** A live preview behind a private link, with a QR code and a one-time key. Today the live preview is meant for the computer it runs on.
2. **Compile more unmodified apps.** Publish the pass rate for each release.
3. **Fill in missing APIs.** `phaseAnimator`, custom `AnyTransition.modifier` and `UITextChecker` first. Core ML and Core Image need the iOS Simulator for now.
4. **Match iOS more closely.** Reduce the remaining layout and control differences.
5. **Handle larger projects.** SwiftPM packages, CocoaPods and several targets are limited or manual today.
6. **Build on Linux.** Verify the Linux and Docker builds.

## Documentation

| | |
| --- | --- |
| [Apps made with Agent](examples/Agent/README.md) | Nine generated apps, with the messages that made them |
| [User guide](docs/guide.md) | Editor, Agent, import limits, export commands, examples |
| [Architecture](docs/architecture.md) | How source becomes a running preview |
| [Sharing](docs/sharing.md) | Live controls, embeds and offline files |
| [Implementation and benchmarks](docs/scene-engine.md) · [Native preview](docs/native-preview.md) | Detailed notes, in Chinese |
| [Changelog](CHANGELOG.md) | What changed |

## Contributing

Bug reports, missing APIs and small Swift examples are welcome in English or Chinese. Start with [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE). Bundled components keep [their own licenses](notices).
