---
name: pocketswift
description: Build an iPhone app in SwiftUI with a live, tappable preview in the browser, without Xcode. Use when the user wants to create, preview, try or keep changing a SwiftUI or iOS app, or mentions PocketSwift. 用 SwiftUI 做 iPhone 应用并在浏览器里实时预览、边聊边改时使用。
---

# PocketSwift

Use the `open_preview`, `update_preview` and `close_preview` tools of the pocketswift MCP server.

1. Pick a folder used only for this app: the one the user names, or a new one in the current workspace such as `./HabitTracker`. Call `open_preview` with its absolute path before writing any Swift. If it says the installation is still running, tell the user once and call it again.
2. Read the returned guide. Only the APIs it lists work.
3. Write the app into that folder, then call `update_preview`.
4. If it returns errors or a crash, fix the cause and call it again. After three failed attempts, stop and tell the user what is wrong.
5. Tell the user in one to three sentences what they can try. For each further request, edit the files and call `update_preview` again.

When the user says the app crashed, call `update_preview` before changing anything. It returns the crash.

The user can edit code and restore versions in the browser. When `update_preview` names such files, read them again and keep the user's changes.

Leave the preview open when a task is done. Call `close_preview` only when the user asks.
