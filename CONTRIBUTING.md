# Contributing to PocketSwift

A small Swift view that behaves differently in a browser and on iOS is a useful contribution. Chinese and English reports are both welcome.

## Show a compatibility gap

1. Reduce the project to a single `View`, `#Preview` or a few short files. Use invented text and sample data.
2. Record the browser, OS, preview size, orientation, color scheme and text size. For native previews include Xcode, simulator model and runtime.
3. Give a short sequence of actions and what you expected to see. If you have a Mac, reproduce it in **Compare**. Pause timers before taking a still frame.
4. Check both screenshots before attaching a comparison. A report is optional. For public issues, a cropped screenshot and a few lines of Swift are usually enough.

Issues are public. Report security problems through [SECURITY.md](SECURITY.md). Leave out private projects, signed links, keys, local paths and personal photos. A playable HTML includes source. Avoid uploading executable files to an issue.

## Run a focused check

Use `npm ci` once. Run `npm run build` after editing the runtime, Rust code or browser bundles. Restart the server when changing backend code. Set `CHROME_PATH` when Chrome is not in its usual location.

| Change | Check |
| --- | --- |
| Rust algorithms | `bash rust.sh test` |
| A browser control or layout | `npm run build && node --test tests/forms.test.js` or a neighboring test |
| Live values, recipes and image sharing | `npm run build && node --test tests/tuning.test.js tests/play.test.js` |
| MCP server and live updates | `npm run build && node --test tests/mcp.test.js` |
| Standard regression run | `npm test` |
| Native streaming and input | `npm run test:native` |
| Offline HTML on iOS WebKit | `npm run showcase && npm run test:ios-web` |
| Gallery | `npm run gallery && npm run test:gallery` |
| Desktop engines | `npm run showcase && npm run test:portable` with Chrome and matching Playwright WebKit and Firefox binaries |
| Swift controls | `npm run bench:tune` |
| Pixel differences | `CASES=Prism,Closet FRAMES=dist/check npm run bench:fidelity` |

Native checks require a supported Apple Silicon Mac. Run them one at a time, including `bench:fidelity`, `bench:native` and `bench:interaction`. Each checkout keeps the IDs of its own simulators in `.tools/devices`. Never use a personal simulator as the test target. A missing Duo runtime skips the foldable test.

For desktop portability checks the matching binaries can be installed with `npx playwright-core install webkit firefox` after `npm ci`. The test opens the local file with HTTP disabled. The iOS check uses a test-only WKWebView on a simulator. Neither check establishes physical-device compatibility.

## Send a change

Keep the smallest failing example with the fix. Test actual visible output or exported values. If you change performance, name the machine, sample size, warm-up, start and end events, and whether the comparison includes compilation. Keep unmeasured claims out of the README.

- Browser UI and Swift syntax handling live in [web](web). The [Swift runtime](runtime) implements the supported view API.
- [scene](scene) computes scene differences. [scene/host](scene/host) provides browser-side Rust helpers. [native](native) handles simulator sessions.
- [Examples](examples) should work with regular Swift in Xcode. Keep adjustable annotations optional.
- Editing Rust code switches your checkout to a local Rust build. Maintainers run `bash scripts/pack-tools.sh rust` before a release, upload the new archive and commit `scripts/tools.sh`.
- Generated files belong in `dist`. When a public demo changes, see the [release checklist](docs/launch.md) for the small set of versioned assets.

可用中文提交复现步骤。请说明预览模式、设备尺寸、系统版本、操作步骤和预期画面。最有帮助的是可以直接运行的最小 Swift 示例。提交前检查截图和代码，去掉隐私信息。
