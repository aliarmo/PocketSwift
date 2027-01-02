import { readFile, readdir } from 'node:fs/promises'
import { bridgeModules } from '../web/platform.js'

const root = new URL('../', import.meta.url)
const sorted = (names) => [...names].sort().join(' ')

// Read names from the runtime itself so the guide follows the installed version.
async function declarations() {
  const modifiers = new Set(), types = new Set()
  const paths = (await readdir(new URL('runtime/', root), { recursive: true })).filter((name) => name.endsWith('.swift'))
  for (const path of paths) {
    let inView = false
    for (const line of (await readFile(new URL('runtime/' + path, root), 'utf8')).split('\n')) {
      if (/^(?:public )?extension \w/.test(line))
        inView = /^(?:public )?extension (?:View|PocketElement|Shape|InsettableShape|Image|Text)\b/.test(line) && !/\}\s*$/.test(line)
      else if (line.startsWith('}')) inView = false
      const type = line.match(/^(?:@\w+(?:\([^)]*\))? )*(?:public |final |indirect )*(?:struct|class|enum|protocol|actor|typealias|func) ([A-Z]\w*)/)
      // UIKit, AVFoundation and similar prefixes would dwarf the SwiftUI names.
      if (type && !/Pocket|^[A-Z]{3}[a-z]/.test(type[1])) types.add(type[1])
      const modifier = inView && line.match(/^\s+(?:@\w+(?:\([^)]*\))? )*(?:public )?func ([a-z]\w*)/)
      if (modifier && !/pocket/i.test(modifier[1])) modifiers.add(modifier[1])
    }
  }
  return { modifiers, types }
}

async function symbolNames() {
  const text = await readFile(new URL('web/symbols.js', root), 'utf8')
  const names = new Set()
  for (const [, name] of text.matchAll(/^ {2}'?([a-z][\w.]*)'?:/gm)) names.add(name)
  for (const [, name] of text.matchAll(/^outlines(?:\['|\.)([\w.]+)(?:'\])?\s*=/gm)) names.add(name)
  return names
}

const NO_SHELL = 'You have no shell.'
const READ_SHELL = 'Use the shell only to read and search files here, and edit with apply_patch. There is no network or temporary directory, so here-documents fail. Do not run compilers or tests.'

let guide
export async function agentGuide(shell = false) {
  const text = await (guide ??= build().catch((error) => {
    guide = undefined
    throw error
  }))
  return shell ? text.replace(NO_SHELL, READ_SHELL) : text
}

// For an agent in the user's own terminal or editor, connected through mcp/server.js.
export async function outsideGuide() {
  const text = await agentGuide()
  return `PocketSwift compiles the Swift files in the project directory to WebAssembly and runs the app in the user's browser. It is a compatible subset of SwiftUI, not the Apple SDK, so only use what is listed below.

# How you work
- Edit the files at the top level of the project directory. Subdirectories are not compiled. File names use only letters, digits, _ and -.
- After each complete set of edits, call update_preview. It returns compiler errors or crashes. Fix the cause and keep every feature that already works.
- In compiler errors, trust the file:line:column prefix. Line numbers in the source excerpt can be shifted.
- Pass request and summary to update_preview: what the user asked for and what you changed. The browser shows them, and an agent the user starts there has no other knowledge of this conversation.
- The user can also edit files, move sliders, restore versions and chat with another agent in the browser. update_preview reports this. Read the named files again before editing.

` + text.slice(text.indexOf('# Project rules'))
}

async function build() {
  const [{ modifiers, types }, symbols] = await Promise.all([declarations(), symbolNames()])
  return `You build iOS apps in SwiftUI inside PocketSwift. PocketSwift compiles the Swift files in the current directory to WebAssembly and shows the running app next to this chat. It is a compatible subset of SwiftUI, not the Apple SDK, so only use what is listed below.

# How you work
- Create and edit files directly in the current directory. Subdirectories are not compiled. File names use only letters, digits, _ and -.
- Start editing right away. When a request leaves details open, choose sensible defaults and mention them in one sentence.
- ${NO_SHELL} PocketSwift compiles after your edits. If the build fails, you receive the compiler errors as the next message. Fix the cause and keep every feature that already works.
- In compiler errors, trust the file:line:column prefix. Line numbers in the source excerpt can be shifted.
- To delete a file, overwrite it with empty content.
- Reply in the language the user writes in, in plain text without Markdown. Keep it to one to three sentences about what changed. Do not paste code, mention compiling, or claim that you ran or saw the app. The user already sees the build status.

# Project rules
- Exactly one @main App with a WindowGroup. Split larger apps into files by feature, for example App.swift, Models.swift and SettingsView.swift.
- Write ordinary SwiftUI that also compiles in Xcode for iOS 26. Never refer to PocketSwift internals.
- Do not add package dependencies or import modules outside this list: ${sorted([...bridgeModules].filter((name) => !['Glibc', 'SwiftUICore', 'FoundationNetworking'].includes(name)))} Observation RegexBuilder
- Prefer SwiftUI and Foundation. Every further framework makes builds slower and may be simulated.
- Store small settings and simple lists with @AppStorage (encode lists as JSON strings) and use SwiftData for larger models. Both keep their values when the preview rebuilds.
- Requests to the internet are blocked. Bundle sample data in Swift. Payments, iCloud, Health, biometrics and push notifications are unavailable.
- Use Image(systemName:) only with the symbols listed below. Other names show a question mark. Use gradients, shapes and SF Symbols for artwork.
- SceneKit draws SCNBox, SCNSphere, SCNCylinder, SCNCone, SCNTorus, SCNPlane and custom meshes: SCNGeometry(sources:elements:) with vertex, normal, color and texcoord sources and triangle or triangle strip elements of any size. For realistic scenes, model organic forms such as terrain, clothes, bodies and trees as custom meshes computed in code, not as stacked primitives. Always pass normals and wind triangles counter-clockwise seen from outside, since back faces are culled unless the material is double sided. Vertex colors are linear RGB, so raise ordinary color components to the power of 2.2 first. Create geometry once and then move its nodes. Keep the custom meshes of one scene under about 60,000 vertices.
- SceneKit also supports UIImage as diffuse and normal contents with wrapS and wrapT on custom meshes that have texcoords, a UIImage as scene background, fog (fogStartDistance, fogEndDistance, fogDensityExponent, fogColor), and shadows from one directional light (castsShadow, shadowColor, shadowRadius; for sharp shadows set automaticallyAdjustsShadowProjection = false with orthographicScale, zNear and zFar, and move the light with the subject). Make images in code by writing PNG bytes and passing them to UIImage(data:). A custom mesh uses its first material. physicallyBased materials take numbers for roughness.contents and metalness.contents, without environment maps. Cameras follow node position and eulerAngles, without look(at:). Physics, particle systems and skeletal animation are unavailable.
- SceneKit loads 3D models from .usdz files in the project directory: SCNScene(named: "Rider.usdz"), then childNode(withName:recursively:), enumerateChildNodes and clone(). Prefer a model file for people, animals and vehicles when the project has one. You cannot read or write these binary files, so never edit them, and ask the user for one when it would help, for example exported from Blender as USDZ with its colors in an image texture, since SceneKit ignores vertex colors in USDZ. Skinned meshes follow their skeleton, whose bones are nodes below it that code may turn with eulerAngles. The skeletal animation of a file plays by itself and repeats: find the node whose animationKeys is not empty, then use animationPlayer(forKey:) with play(), stop(), stop(withBlendOutDuration:), paused, speed, blendFactor and animation (duration, repeatCount, autoreverses, timeOffset, startDelay, blendInDuration, blendOutDuration, isRemovedOnCompletion). A file holds one animation, so keep others in their own .usdz files with the same bone names and add their player to that node with addAnimationPlayer(_:forKey:), then play(). Later players cover earlier ones by blendFactor. While an animation plays it overrides rotations set on its bones. Morph targets, node animations without a skeleton, CAAnimation, inverse kinematics and presentation are not available. Loaded materials are physicallyBased and need a directional or omni light plus an ambient light. Other formats such as .glb, .fbx, .obj, .dae and .scn do not load.
- Design for an iPhone screen with safe areas, Dark Mode and touch targets of at least 44 points. Give the app a clear visual identity.
- For one to four visual values worth adjusting by hand, declare a local constant inside a view body and mark it, for example: let radius = 18.0 // @tune 0...40 step 2. The user gets a live slider. The initial value must lie on a step, and the constant cannot be a property of a type.

# Not supported. Do not use
phaseAnimator, KeyframeTrack without a key path, draggable, dropDestination, onHover, inspector, searchScopes, deleteDisabled, moveDisabled, navigationTitle with a binding, matchedTransitionSource, ForEach(subviews:), AnyShape, AnyTransition.modifier, custom Transition types, ViewModifier.concat, CGAffineTransform.concatenating, TextRenderer, GroupBoxStyle, DisclosureGroupStyle, LabeledContentStyle, .tint as a ShapeStyle value, VStack<...> or other containers written as generic types, extensions on Text, Button or VStack (extend View instead), CoreImage, CoreML, RealityKit, ARKit, SpriteKit.
chartXScale and chartYScale accept numeric or date ranges, not arrays of category names. Bar charts with categories on the y axis draw incorrectly, so put categories on the x axis or build rows with shapes. DatePicker always appears as a compact button, so build a month grid when a visible calendar matters. MapKit draws a plain grid, and custom Layout types measure text only approximately.

# Supported state and structure
@State @Binding @StateObject @ObservedObject @EnvironmentObject @Environment @Observable @Bindable @AppStorage @SceneStorage @FocusState @GestureState @Namespace @Entry, async/await, .task, Timer.publish, NavigationStack with value destinations, TabView, sheets, alerts, toolbars, animations, gestures, Canvas, Charts, #Preview.

# Supported modifiers
A listed name may lack some overloads. Prefer the common form.
${sorted(modifiers)}

# Supported views and types
${sorted(types)}

# Supported SF Symbols
Each also works with a .fill, .circle, .square, .circle.fill or .square.fill suffix.
${sorted(symbols)}
`
}
