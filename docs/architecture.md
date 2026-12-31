# Architecture

PocketSwift has a local Node.js server, a Swift runtime that implements part of SwiftUI, two Rust WebAssembly modules and a browser host. [Detailed notes and benchmarks](scene-engine.md) are in Chinese.

## From source to screen

1. **Import.** The browser reads files, a folder or a ZIP. [`web/project.js`](../web/project.js) selects one app target. Build scripts and package manifests are never executed.
2. **Compile.** [`compiler.js`](../compiler.js) adapts some syntax in a temporary copy, then runs Swift 6.3 against the precompiled modules in [`runtime`](../runtime). The target is WASI. Identical jobs are merged and recent results stay in memory.
3. **Run.** [`web/worker.js`](../web/worker.js) starts the program in a worker. After an event, Swift evaluates the view tree and writes it as compact binary records.
4. **Compare.** The [`scene`](../scene/src/lib.rs) module matches nodes by identity and returns only what was added, moved, changed or removed.
5. **Draw.** [`web/render.js`](../web/render.js) applies those changes. Text and controls are DOM elements. Drawing uses Canvas, and 3D uses WebGL 2.

## Agent

[`agent`](../agent) starts the installed Claude Code or Codex CLI in `~/PocketSwift/<project>/App`. Claude Code can read, write and search files there and has no shell. Codex uses a shell inside its own sandbox, limited to that directory and system files. The instructions list the APIs found in the current runtime. When a step finishes, changed files go to the browser and the preview rebuilds. A build failure or crash is sent back to the same session, up to three times per message.

## Outside agents

[`mcp/server.js`](../mcp/server.js) lets an agent in the user's terminal use the same preview. It installs the dependencies on first use, starts `server.js` as a child process and shares a random secret with it. The project's files stay in a directory the agent chooses. `update_preview` collects the changed files and sends them to the open page as a server-sent event. The page builds them and posts the result, which becomes the tool's answer. Crashes are kept until the next call. The call also carries the user's request and a summary, which become the conversation in the page. A message sent there runs the built-in agent in the same directory, in a new session that starts with that conversation. The next `update_preview` returns what was said and changed in the page.

## iOS Simulator

[`native`](../native) builds the same files with Apple's SDK and streams a dedicated simulator to the page. **Compare** runs both versions and can mirror touches from the browser. [Native preview notes](native-preview.md)

## Known limits of this design

- Many views share one erased type instead of SwiftUI's generic types. Code that names those types may not compile.
- Layout relies mostly on CSS. SwiftUI proposes sizes differently, so custom `Layout` code can produce different results.
- An event evaluates the view tree from the root. Rust keeps the resulting screen update small.

## Repository map

| Path | Contents |
| --- | --- |
| `web` | Editor, player, import and rendering |
| `runtime` | Swift implementation of the supported APIs |
| `scene` | Rust scene comparison and browser helpers |
| `agent` | Claude Code and Codex sessions, project files and versions |
| `mcp`, `skills`, `.claude-plugin`, `.codex-plugin` | MCP server, skill, and the plugin manifests for Claude Code and Codex |
| `native` | Simulator builds, streaming and input |
| `examples` | Apps that also build in Xcode |
| `tests`, `bench` | Browser, compiler and simulator checks |
