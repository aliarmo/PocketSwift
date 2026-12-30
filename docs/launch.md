# PocketSwift release kit

The demo is a static website. Keep the compiler and simulator service on your own machine. The commands below write local files. They do not publish the repository or upload media.

Open `dist/Launch.html` after running `npm run kit`. If you received the ZIP, extract the whole folder and open `index.html`. Select one of four cards. **Try it** starts that version offline. Choose Chinese, English or a technical draft and copy the post. Add a public HTTPS demo address when one is available. The page appends the selected recipe locally. It never visits the address.

## Start with something people can try

Lead with one action. A visitor can change the flower, save a wallpaper, reset the page and drop the PNG back. For Swift developers, show the exact literal changing in the source and open the exported Xcode project. For people testing an application, use Prism in Compare and switch finishes once.

| Where | Asset |
| --- | --- |
| Repository intro | [Agent session](agent.webp). The [Bloom walkthrough](bloom.webp) and [offline playground](Bloom-Play.zip?raw=true) show live controls |
| Social preview | [1200 × 630 card](bloom-card.png) |
| Desktop post | `dist/launch/Bloom.mp4` in English |
| Vertical post | `dist/launch/Bloom-vertical.mp4` in Chinese |
| Try the implementation | `dist/play/index.zip` for Xcode and [Bloom.swift](../examples/Bloom.swift) |
| Compare fidelity | [Offline iOS report](iOS-Compare.zip?raw=true) with both frames for each case |
| Static hosting | `dist/PocketSwift-Site.zip` with `index.html` and `cover.png` |
| More examples | `dist/PocketSwift-Demos.zip` with a bilingual gallery and Xcode projects |

The four matching card and wallpaper pairs are in `dist/launch/`. Any original PNG in these pairs works as input to Bloom. If a service resizes an image, type its code into **Open artwork**.

| Design | Code | Appearance |
| --- | --- | --- |
| Solar | `B1-4-35-Q-0` | 7 orange petals |
| Tidal | `B1-5-35-Q-1` | 8 blue petals |
| Orchid | `B1-9-S-Q-2` | 12 violet petals with the twist reversed |
| Grove | `B1-2-3R-13-3` | 5 green petals in 88 layers |

### English post

> I made a SwiftUI app you can send as one HTML file. Open it offline, design a flower, then drop the wallpaper back in to remix it. Want the code? Download your version as an Xcode project. Try B1-5-35-Q-1 in PocketSwift.

### 中文短帖

> 我把 SwiftUI 应用装进了一个 HTML 文件。打开就能玩，不用装 Xcode。试试改一朵花，保存成壁纸，再把原图拖回来接着改。喜欢这个版本，还能把对应的 Swift 工程带走。我的花型码是 B1-5-35-Q-1，你的呢？

### A technical follow-up

> PocketSwift compiles Swift to WebAssembly. Rust calculates what changed in each scene. On a Mac, I can run the same Swift file in an iOS Simulator, mirror a tap and inspect where the two frames differ. The demo includes the source and an offline comparison report.

Add the actual public demo address to the post after checking it on another device. Keep the first link playable. A localhost address is only useful on the computer running the server. The repository description can be as short as “Turn SwiftUI views into interactive HTML. Remix offline, export to Xcode and compare with iOS.” Suggested topics include `swiftui`, `webassembly`, `rust`, `ios-simulator` and `developer-tools`.

## Build the public files

From a prepared checkout, run these commands in order. The media script uses Chrome and FFmpeg with H.264 and animated WebP support. It records the real offline player, draws a cursor or touch ring for visibility and holds selected frames for readability. The clips are silent walkthroughs. Use the benchmark commands for timing.

```sh
npm test
npm run showcase -- --refresh-readme
npm run test:portable
npm run media
npm run check:showcase
npm run demo -- --no-open
npm run kit
npm run test:kit
```

- `showcase` compiles the built-in Bloom example. `--refresh-readme` also updates the checked-in ZIP and checksum. The first-party controls in the ZIP and Xcode archive come from the same Swift file.
- `check:showcase` rebuilds twice in separate processes and compares seven output files, the bundled sample, its source and its checksum. It uses byte equality on the current machine. Different compiler versions can produce different binaries.
- `npm run media -- --stills` refreshes just the cover, four cards, wallpapers and a screenshot. Rebuild the site afterwards to include the latest cover.
- `npm run gallery && npm run test:gallery` creates and verifies the standalone gallery. The gallery uses a local Chrome and the browser compiler. No simulator is needed.
- `npm run kit` verifies the Swift source, checks the two silent videos with FFprobe and uses the Rust reader to validate all eight PNGs. It creates `dist/PocketSwift-Launch.zip` with the walkthroughs, screenshots, offline demo, static site, Xcode project, bundled iOS report, post copy and checksums. The larger gallery stays separate.

For the full comparison use a supported Mac, with other simulator tasks stopped. Review the generated frames before bundling them.

```sh
npm run test:native
npm run test:ios-web
npm run bench:fidelity
npm run example:report
npm run gallery -- --ios
npm run test:gallery
```

`example:report` requires the full default benchmark and checks each image size. It rebuilds the report using the current Rust host and compares it to the benchmark output. `--ios` includes that report in the gallery. Optionally supply `--video path/to/Prism-iOS.mp4` to include a reviewed simulator recording.

## When a public URL is available

Generate the site again with the final HTTPS directory and public GitHub repository. The example domains below are placeholders. Replace both before using the command.

```sh
npm run showcase -- --site https://example.org/pocketswift/ --repo https://github.com/OWNER/PocketSwift
```

Only deploy the two files from `dist/PocketSwift-Site.zip`. Keep the files next to each other. A path prefix is supported. The page embeds the program, runtime and source. Its worker uses a blob URL. A host that injects an additional restrictive content security policy may block execution. Verify the page directly and in a fresh browser profile.

- Open the site without a query. Check that the flower animates and the GitHub button reaches the public repository.
- Add `#v1.5.35.q.1`. Look for eight petals and Tidal. Check **Share** for the correct host. Unrelated query values should be absent from the shared address.
- For an interactive blog post, choose **Share → Embed in a website**. Check the embedded preview at phone width and open an edited version in its own tab.
- Download the interactive file, disconnect and open it. Import an original PNG and enter its printed code. Confirm both paths give the same controls.
- Check the canonical URL, image URL, screenshot size and links in the README. Replace the leading download link with the live demo once it works. Keep an offline download alongside it.
- For a release, attach the offline playground, Xcode ZIP and optional gallery separately. Include checksums and describe the supported SwiftUI subset. Never ship `.tools`, project drafts or a ZIP of the entire `dist` directory.

## After launch

Use any existing repository traffic statistics to compare visits and clones over the first week. Count public examples, reproducible issues and merged fixes separately from stars. The sample includes no tracking pixel or analytics endpoint. Ask for a short Bloom code or a minimal failing Swift view so others can reproduce the result without receiving private projects.
