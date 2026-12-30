<div align="center">

# PocketSwift

**Describe an iOS app. Use it in your browser a minute later.**

A local, open-source SwiftUI preview. No Xcode required.

[![CI](https://github.com/aliarmo/PocketSwift/actions/workflows/ci.yml/badge.svg)](https://github.com/aliarmo/PocketSwift/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Status: alpha](https://img.shields.io/badge/status-alpha-orange.svg)

[Quick start](#quick-start) · [What works](#what-works-today) · [User guide](docs/guide.md) · [Architecture](docs/architecture.md) · [简体中文](README.zh-CN.md)

![Claude Code writes a habit tracker from one sentence, then the app is used in the browser](docs/agent.webp)

<sub>One real session, 55 seconds from prompt to finished turn. The wait is sped up.</sub>

</div>

PocketSwift compiles SwiftUI to WebAssembly and runs it beside your editor. Chat with your own [Claude Code](https://code.claude.com/docs), or write the Swift yourself. The project stays on your machine and exports to Xcode.

## Features

- **Chat to app.** Describe a screen and keep refining it. Build errors and crashes go back to Claude for up to three automatic fixes. Every turn can be restored.
- **Really interactive.** Taps, typing, scrolling, sheets, navigation and animation run in compiled Swift, on phone, foldable and tablet sizes.
- **Check it against iOS.** On an Apple Silicon Mac, run the same source in an iOS Simulator, link touches and inspect the pixel difference.
- **Tune without rebuilding.** Add `// @tune 3...15` to a number and drag a slider while the app keeps its state.
- **Send one file.** Export an HTML file that works offline, or an Xcode project to continue in.

## Quick start

You need Node.js 20+, a recent Chrome and about 8 GB of free disk space. Setup downloads about 1.6 GB of Swift tools into the project folder. It never downloads Xcode or an iOS Simulator. Without them, **iOS Simulator** and **Compare** are greyed out and everything else works.

```sh
git clone https://github.com/aliarmo/PocketSwift.git
cd PocketSwift
npm ci
npm run setup
npm start
```

Open the address printed in the terminal, then describe your app in **Agent**. This uses your own Claude Code login and allowance, and sends your messages and project files to Claude. Without Claude Code, the editor opens on **Source** and everything else works.

**Just looking?** Download the [offline playground](docs/Bloom-Play.zip?raw=true), unzip it and open `index.html`. Nothing to install.

| Platform | Browser preview | iOS Simulator |
| --- | --- | --- |
| macOS, Apple Silicon | Yes | Optional. Turns on when Xcode and an iOS 17+ simulator are already installed |
| Linux | Experimental. Install Swift 6.3 first or use the [Dockerfile](Dockerfile) | No |

## Compare with iOS

![The same app in the browser and in the iOS Simulator with linked touches](docs/compare.png)

Choose **Compare** to run both. The [sample report](docs/iOS-Compare.zip?raw=true) opens offline and shows 12 screens side by side with their measured differences.

## What works today

PocketSwift is alpha software. It implements a **subset** of SwiftUI with its own runtime, so it is best at apps written for it. Agent is given the list of supported APIs and told to stay within it.

Existing projects often need changes. We tried 17 tutorial apps from [Hacking with Swift](https://github.com/twostraws/HackingWithSwift) without editing them. **6 of 17 compiled** (30 December 2026). This checks compilation only.

| Area | Status |
| --- | --- |
| Layout, text, controls, lists, forms, sheets, navigation, tabs | Supported, with some differences from iOS |
| State, Observation, Combine, SwiftData, async tasks | Common uses |
| Shapes, Canvas, Charts, animation, gestures | Common uses |
| UIKit, SceneKit, Metal | Small subset |
| Core ML, Core Image | Not in the browser. Use the iOS Simulator |
| `phaseAnimator`, custom `AnyTransition.modifier`, `UITextChecker` | Not yet |
| SwiftPM packages, CocoaPods, several targets | Limited or manual |

A preview is not proof that an app builds for the App Store. Check it in Xcode before you ship. If something looks wrong, a [small failing example](CONTRIBUTING.md) is the most useful report.

## How it works

```text
 prompt ─► Claude Code ─► Swift files ─► swiftc ─► WebAssembly ─► browser worker
                ▲                          │                          │
                └── build errors, crashes ─┴──────────────────────────┤
                                                                      ▼
                                             Rust scene diff ─► DOM, Canvas, WebGL
```

Your app runs in a worker, so an endless loop does not freeze the editor. [Read the architecture](docs/architecture.md).

## Security

The server compiles code and has no login. Keep it on your own machine and only open projects you trust. Agent gets file tools for the project folder and no shell. See [SECURITY.md](SECURITY.md).

## Documentation

| | |
| --- | --- |
| [User guide](docs/guide.md) | Editor, Agent, import limits, export commands, examples |
| [Architecture](docs/architecture.md) | How source becomes a running preview |
| [Sharing](docs/sharing.md) | Live controls, embeds and offline files |
| [Implementation and benchmarks](docs/scene-engine.md) · [Native preview](docs/native-preview.md) | Detailed notes, in Chinese |
| [Changelog](CHANGELOG.md) | What changed |

## Roadmap

1. Open a live preview on your phone with a QR code and a one-time key.
2. Compile more unmodified apps, and publish the pass rate for each release.
3. Verified Linux and Docker builds.

## Contributing

Bug reports, missing APIs and small Swift examples are welcome in English or Chinese. Start with [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE). Bundled components keep [their own licenses](notices).

PocketSwift was inspired by the iPhone app preview in Codex Cloud. It is an independent project, not affiliated with or endorsed by OpenAI, Anthropic or Apple.
