# User guide

[README](../README.md) · [简体中文](guide.zh-CN.md)

## Bring your own Swift

The editor compiles Swift to WebAssembly. Rust computes scene changes and drives layout, motion and image comparison. On an Apple Silicon Mac you can also build the same source with Apple's SDK and operate a dedicated iOS Simulator alongside the browser preview.

```sh
npm ci
npm start
```

Follow the address printed in the terminal. The default is [127.0.0.1:4173](http://127.0.0.1:4173). If it is taken, a default local launch tries the next ports. Set `PORT=4174 npm start` to pin the port.

- Open [Bloom](http://127.0.0.1:4173/?example=Bloom), [Closet](http://127.0.0.1:4173/?example=Closet) or [Prism](http://127.0.0.1:4173/?example=Prism), or use **Open** to load a Swift file, a folder or a source ZIP.
- Choose the app entry or an individual `#Preview`. Run with **⌘/Ctrl + Enter**. Export a draft before refreshing.
- Give a local numeric constant a slider or a list of choices. These ordinary Swift comments have no effect in Xcode.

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

The browser build reads these constants from live slots. Moving a control updates the running view without recompiling. The editor, simulator and Xcode export get regular Swift literals. [More examples and limits](sharing.md)

## Build with your coding agent

Install and sign in to [Claude Code](https://code.claude.com/docs) or [Codex](https://developers.openai.com/codex), then start PocketSwift. Select **Agent** above the editor and describe the app you want. Claude Code is the default. If only Codex is installed, it is selected instead. The preview updates whenever the agent finishes a group of files. If a build fails or the running app crashes, the error and the last action return to the same session, with up to three automatic fixes after each message. The last working build stays interactive while a build fails. After hand edits, a crash waits for you to select **Fix with Claude** or **Fix with Codex**.

- Send another message to keep going. Every turn is a version you can **Restore**, and a reload returns to the conversation.
- Switch between Claude Code and Codex below the message. The project remembers the choice. The new agent gets the end of the conversation as text and reads the current files.
- Files and conversations are kept in `~/PocketSwift/<project>`, with the Swift sources in `App`. Set `POCKET_AGENT_HOME` to move them.
- Claude Code only gets file tools confined to that `App` directory and cannot run commands. Codex reads files through a shell, so its own sandbox limits commands to that directory and system files, without network access.
- Codex runs without your `config.toml`, so it uses its default model and provider.
- Code and messages go to the agent you select and use your own account's allowance.
- This is available only on a loopback address. A different `HOST` or `ORIGIN` turns it off.

## Preview from your own agent

`mcp/server.js` is a local MCP server that lets Claude Code, Codex and other agents use PocketSwift as their live preview. The [README](../README.md#use-it-from-claude-code-or-codex) shows how to install it.

| Tool | What it does |
| --- | --- |
| `open_preview` | Starts the server, opens the app in the browser and returns the supported SwiftUI APIs. The first call installs the dependencies |
| `update_preview` | Builds the current files and updates the preview. Returns build errors, the latest crash, and the files you changed and messages you sent in the page |
| `close_preview` | Stops the server |

- For any other agent that supports MCP, clone the repository and use `node /your/path/PocketSwift/mcp/server.js` as the server command.
- The Swift source stays in your workspace, one directory per app. Only files at its top level are compiled. Versions are kept in `~/PocketSwift`, and **Restore** in the page returns to one.
- With each update, your agent passes on what you asked for and what it changed. The page shows this next to the versions. It is not a full transcript.
- A message in the page starts a new Claude Code or Codex session with those notes, working in the same directory. At its next update, your original agent receives what you discussed and which files changed in the page. You can also edit code and move sliders there.
- Do not let both work at once. While the agent in the page is working, `update_preview` tells your original agent to wait, but cannot stop it from writing files directly.
- After a crash, tell your agent. It receives the error and the action before it. Or click **Fix with Claude** or **Fix with Codex** in the page.
- The server stops with the agent's session. Opening the same directory later continues from its versions.
- When your own agent writes files, its permission settings apply. The agent in the page keeps the limits of the built-in Agent, with this app's directory in place of `App`.

## Check against iOS

![One Swift app running in the browser and on the iOS simulator with linked input](compare.png)

Choose **Compare → Link touches**. In Prism, tap **Switch finish** once on the browser side. Both models should turn blue. Turn off **Rotate**, open **Inspect** and drag the split line. **Save report** creates a portable HTML file with both screenshots and a Rust-powered difference view. The [sample report](iOS-Compare.zip?raw=true) works offline without a simulator.

| Mode | What runs | Requirements |
| --- | --- | --- |
| Browser | Swift compiled for WASI with PocketSwift's SwiftUI compatibility layer | Local compiler to build, recent browser to run a saved file |
| iOS Simulator | A native app built against the Apple SDK, streamed to the browser | Apple Silicon Mac, Xcode, an installed iOS 17+ runtime and the Metal toolchain for Metal sources |
| Compare | Both programs, optional mirrored touches and a pixel inspector | Both sets of build requirements |

The browser covers a subset of SwiftUI, UIKit, SceneKit and Metal. Layout, system controls, text, gestures and permissions can differ. The simulator is useful for catching these gaps. A saved HTML preview runs the browser version. A saved comparison contains still frames.

## Use 3D models

Import a `.usdz` file, or put it in the project directory of your agent, and load it with `SCNScene(named: "Rider.usdz")`. Node hierarchies, polygon meshes, color textures, normal maps, roughness and metalness work. Keep colors in a texture, because SceneKit on iOS ignores vertex colors in USDZ files. Skeletal animations play and repeat by themselves, and `animationPlayer(forKey:)` controls playback, speed and blending. Put each further animation in a file of its own with the same bone names and add it to the same skeleton with `addAnimationPlayer`, as [Slope](../examples/Slope) does. Morph targets and animations of objects without a skeleton do not play. Export other formats to USDZ in Blender first.

## Export from the terminal

```sh
npm run export -- examples/Bloom.swift dist/MyBloom.html --play --zip --xcode
node offline.js examples/Closet dist/Closet.html --zip --xcode
node offline.js examples/Closet dist/Palette.html --preview 1
```

| For | Choose | Contents |
| --- | --- | --- |
| Trying the app | **↓ HTML** or **↓ Offline ZIP** | Executable preview with bundled assets and runtime notices |
| Remixing | **Share…** or `--play` | **Includes the complete project source and bundled assets.** Review them before sharing. Reopen via **Open → Offline preview… → Edit saved source** |
| Building on Apple platforms | **↓ Xcode ZIP** or `--xcode` | Swift files and a minimal Xcode project. Configure your own signing team and bundle ID for hardware |
| Reporting a difference | **Inspect → Save report** | Screenshots and measurements. Check both frames for personal information |

The CLI compiles locally unless `ORIGIN` is explicitly set. That option sends project input to the selected server. HTML exports are executable. Only open files, compile code and run native projects from sources you trust.

## Remix the Bloom playground

Unzip the [playground](Bloom-Play.zip?raw=true) and open `index.html`, or run `npm run demo`.

1. Press **Pause** in the phone. Drag **Petals** and pick **Tidal**. The flower changes and the app stays paused.
2. Click the **Petals** label to find the exact Swift literal. **Download Xcode project** gives you the edited source.
3. **Save wallpaper**, press **Reset**, then drop the PNG back onto the page. Or use **Open artwork** and enter `B1-5-35-Q-1`. You should get eight blue petals.

A Bloom PNG carries four slider positions. The share card also prints a code for sites that recompress images. Neither format captures app state such as a drag angle, a selected photo or a typed message. [How sharing works](sharing.md)

Writing a tutorial? Host the [static player](launch.md) on HTTPS and choose **Share → Embed in a website**. Readers can try your example inside the article, then open their version and download its Swift source. [Embedding guide](sharing.md#embed-a-playground)

## Explore the examples

For the videos, matching wallpapers and ready-to-copy posts, open `dist/Launch.html` after [building the release kit](launch.md).

Run `npm run gallery` and open `dist/Examples.html` for a bilingual gallery. The ZIP in `dist/PocketSwift-Demos.zip` includes 25 offline apps with Xcode projects and a separate component preview.

Under **Made with Agent**, the example menu lists nine apps that Claude Code wrote here, four of them also in English. [Read the messages that made them](../examples/Agent/README.md).

| Example | Try this |
| --- | --- |
| [Bloom](../examples/Bloom.swift) · [Orbit](../examples/Orbit.swift) | Change a Swift value during animation. Drag to rotate or move the orbit |
| [Slope](../examples/Slope) | Steer a snowboarder made in Blender, loaded from a USDZ file with skeletal animations, through a SceneKit scene with custom meshes, shadows and fog, tap Flip in the air and restart after a crash |
| [Prism](../examples/Prism) | Switch a 3D material, inspect the Metal effect and compare it with iOS |
| [Closet](../examples/Closet) | Save an outfit to a calendar, choose a photo and run a single component preview |
| [Daybook](../examples/Daybook.swift) · [Queue](../examples/Queue.swift) | Edit notes and reorder rows while preserving per-item state |
| [FieldNotes](../examples/FieldNotes) | Try photos, location, pinch and rotation where permissions allow |
| [Tide](../examples/Tide.swift) · [Kit](../examples/Kit.swift) · [Swatches](../examples/Swatches.swift) · [Relay](../examples/Relay.swift) | Explore buttons, tabs, lists, grids and spring animations |

## Setup and scope

- `npm start` prepares the tools in `.tools`. On Apple silicon it downloads a reduced copy of the official Swift 6.3 toolchain (130 MB) and the SwiftWasm SDK (75 MB), and checks both against fixed SHA-256 values. [scripts/pack-tools.sh](../scripts/pack-tools.sh) shows how the reduced copy is made. To use the complete Swift.org package (1.5 GB) run `POCKET_SWIFT=official npm start`. `SWIFTC` can point to your own Swift 6.3. On Linux, use Docker or first install exactly [Swift 6.3](https://www.swift.org/install/linux/), not 6.3.1 or later, together with `gcc`, `curl`, `unzip` and `shasum`.
- The Rust modules are prebuilt for Apple silicon and used while their sources are unchanged. After an edit, or with `POCKET_RUST=source`, they are compiled locally. That needs the Xcode Command Line Tools, and uses an existing Rust installation with `wasm32-unknown-unknown` or provisions a project-local one. The modules have no external crate dependencies. [Build recipe](../rust.sh) · [Dockerfile](../Dockerfile)
- Import one target at a time. Use at most 128 files, 2 MiB of Swift and Metal, 8 MiB of PNG/JPEG assets and 32 MiB per source ZIP. Resolve duplicate basenames first. The importer skips build scripts. SwiftPM dependencies, Pods, signing settings and multi-target builds need manual work.
- Keep the compiler on loopback. It is a single-user development service. With any other `HOST` the printed link contains a key that every request needs. It changes on each start unless you set `POCKET_KEY`. `POCKET_NATIVE=0 npm start` disables native execution. For public hosting use the [static demo package](launch.md). Optional draft generation is off without an API key.

### Docker

```sh
docker build -t pocketswift .
docker run --rm --init -p 127.0.0.1:4173:4173 pocketswift
```

Open the printed link, including `?key=`. Keep `127.0.0.1` in `-p`, otherwise Docker publishes the port to your network. Agent and the iOS Simulator are not available in the container.

## Test and measure

On an M3 Pro in headless Chrome 159, 60 Bloom slider updates took a median of **1.0 ms** from input to the new Swift scene and **9.3 ms** to the next animation frame callback. The test checked the drawing and text, with one running worker and the network disabled. It excludes display latency. [Method and results](scene-engine.md#调节-swift-常量) · [Benchmark](../bench/tune.mjs)

```sh
npm test
npm run showcase
npm run check:showcase
npm run bench:tune
npm run gallery
```

Browser tests use local Chrome or `CHROME_PATH`. Run `npm run test:native`, `npm run test:ios-web` and `npm run bench:fidelity` separately on a supported Mac. [Contributing](../CONTRIBUTING.md) covers test selection and reporting a rendering bug.
