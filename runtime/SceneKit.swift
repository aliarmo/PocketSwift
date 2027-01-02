// A small SceneKit source-compatible surface. Mesh generation and node
// transforms run in pocket-host. The Swift tree is retained between edits.
import struct FoundationEssentials.Data
import struct FoundationEssentials.Date
import struct FoundationEssentials.URL

struct SCNVector3 {
  var x, y, z: Float
  init(_ x: Float = 0, _ y: Float = 0, _ z: Float = 0) {
    self.x = x
    self.y = y
    self.z = z
  }
  var values: String { "\(x) \(y) \(z)" }
}
let SCNVector3Zero = SCNVector3()
func SCNVector3Make(_ x: Float, _ y: Float, _ z: Float) -> SCNVector3 { SCNVector3(x, y, z) }
enum SCNWrapMode: Int { case clamp = 1, `repeat`, clampToBorder, mirror }
enum SCNFilterMode: Int { case none, nearest, linear }
final class SCNMaterialProperty {
  var contents: Any? { didSet { texture = nil } }
  var intensity: CGFloat = 1
  var wrapS: SCNWrapMode = .clamp
  var wrapT: SCNWrapMode = .clamp
  var minificationFilter: SCNFilterMode = .linear
  var magnificationFilter: SCNFilterMode = .linear
  var mipFilter: SCNFilterMode = .linear
  var maxAnisotropy: CGFloat = 16
  private var texture: SceneResource?
  fileprivate var number: Double? {
    switch contents {
    case let value as CGFloat: Double(value)
    case let value as Double: value
    case let value as Float: Double(value)
    case let value as Int: Double(value)
    default: nil
    }
  }
  // Catalog images and encoded image data. The browser decodes both.
  fileprivate var image: SceneResource? {
    if let texture { return texture }
    if let image = contents as? ModelImage {
      texture = SceneResource("sceneImage model\0\(image.path)\0\(image.name)")
      return texture
    }
    guard let image = contents as? UIImage else { return nil }
    if let name = image.assetName {
      texture = SceneResource("sceneImage asset\0" + name)
    } else if let data = image.imageSource {
      texture = SceneResource("sceneImage data\0" + data.base64EncodedString())
    }
    return texture
  }
}
// An image inside a model file.
private struct ModelImage { let path, name: String }
// Meshes and images are child elements of the scene. Each crosses to the page
// once, however often the nodes move.
struct SceneResource {
  let id: UInt64
  let text: String
  init(_ text: String) {
    var hash: UInt64 = 14_695_981_039_346_656_037
    for byte in text.utf8 { hash = (hash ^ UInt64(byte)) &* 1_099_511_628_211 }
    id = hash
    self.text = text
  }
}
private struct SceneResources: Primitive {
  let items: [SceneResource]
  func emit(_ parent: UInt32, _ key: UInt64) {
    for item in items { PocketElement(.effect, item.text).emit(parent, path(key, item.id)) }
  }
}
class SCNMaterial {
  enum LightingModel: Int { case constant, lambert, blinn, phong, physicallyBased }
  var lightingModel: LightingModel = .blinn
  let diffuse = SCNMaterialProperty()
  let specular = SCNMaterialProperty()
  let emission = SCNMaterialProperty()
  let normal = SCNMaterialProperty()
  let roughness = SCNMaterialProperty()
  let metalness = SCNMaterialProperty()
  var name: String?
  var shininess: CGFloat = 0.5
  var transparency: CGFloat = 1
  var isDoubleSided = false
}
enum SCNGeometryPrimitiveType: Int { case triangles, triangleStrip, line, point }
final class SCNGeometrySource {
  struct Semantic: RawRepresentable, Hashable {
    let rawValue: String
    init(rawValue: String) { self.rawValue = rawValue }
    static let vertex = Semantic(rawValue: "kGeometrySourceSemanticVertex")
    static let normal = Semantic(rawValue: "kGeometrySourceSemanticNormal")
    static let color = Semantic(rawValue: "kGeometrySourceSemanticColor")
    static let texcoord = Semantic(rawValue: "kGeometrySourceSemanticTexcoord")
  }
  let semantic: Semantic
  let vectorCount: Int
  let componentsPerVector: Int
  fileprivate let values: [Float]
  private init(_ semantic: Semantic, _ count: Int, _ components: Int, _ values: [Float]) {
    self.semantic = semantic
    vectorCount = count
    componentsPerVector = components
    self.values = values
  }
  convenience init(vertices: [SCNVector3]) {
    self.init(.vertex, vertices.count, 3, vertices.flatMap { [$0.x, $0.y, $0.z] })
  }
  convenience init(normals: [SCNVector3]) {
    self.init(.normal, normals.count, 3, normals.flatMap { [$0.x, $0.y, $0.z] })
  }
  convenience init(textureCoordinates: [CGPoint]) {
    self.init(
      .texcoord, textureCoordinates.count, 2,
      textureCoordinates.flatMap { [Float($0.x), Float($0.y)] })
  }
  // Float and Double components. Other layouts leave the source empty.
  convenience init(
    data: Data, semantic: Semantic, vectorCount: Int, usesFloatComponents: Bool,
    componentsPerVector: Int, bytesPerComponent: Int, dataOffset: Int, dataStride: Int
  ) {
    var values = [Float]()
    let last = dataOffset + (vectorCount - 1) * dataStride + componentsPerVector * bytesPerComponent
    if usesFloatComponents, bytesPerComponent == 4 || bytesPerComponent == 8, vectorCount > 0,
      componentsPerVector > 0, dataOffset >= 0, dataStride >= 0, last <= data.count
    {
      values.reserveCapacity(vectorCount * componentsPerVector)
      data.withUnsafeBytes { bytes in
        for i in 0..<vectorCount {
          for c in 0..<componentsPerVector {
            let at = dataOffset + i * dataStride + c * bytesPerComponent
            values.append(
              bytesPerComponent == 4
                ? bytes.loadUnaligned(fromByteOffset: at, as: Float.self)
                : Float(bytes.loadUnaligned(fromByteOffset: at, as: Double.self)))
          }
        }
      }
    }
    self.init(semantic, values.isEmpty ? 0 : vectorCount, componentsPerVector, values)
  }
}
final class SCNGeometryElement {
  let primitiveType: SCNGeometryPrimitiveType
  let primitiveCount: Int
  fileprivate var triangles = [UInt32]()
  init<IndexType: FixedWidthInteger>(indices: [IndexType], primitiveType: SCNGeometryPrimitiveType) {
    self.primitiveType = primitiveType
    let list = indices.map { UInt32(truncatingIfNeeded: $0) }
    switch primitiveType {
    case .triangles:
      primitiveCount = list.count / 3
      triangles = Array(list.prefix(primitiveCount * 3))
    case .triangleStrip:
      primitiveCount = max(0, list.count - 2)
      for i in 0..<primitiveCount {
        triangles += i % 2 == 0 ? [list[i], list[i + 1], list[i + 2]] : [list[i + 1], list[i], list[i + 2]]
      }
    case .line: primitiveCount = list.count / 2
    case .point: primitiveCount = list.count
    }
  }
}
class SCNGeometry {
  var materials = [SCNMaterial()]
  var firstMaterial: SCNMaterial? {
    get { materials.first }
    set { materials = newValue.map { [$0] } ?? [] }
  }
  var args: String { "0 0 0 0 0 0" }
  var name: String?
  // Triangles, one entry per material. Custom ones are text: a header, then
  // the vertices and the indices.
  fileprivate var meshes = [SceneResource]()
  init() {}
  convenience init(sources: [SCNGeometrySource], elements: [SCNGeometryElement]?) {
    self.init()
    guard
      let points = sources.first(where: { $0.semantic == .vertex && $0.componentsPerVector == 3 })
    else { return }
    let count = points.vectorCount
    let p = points.values
    var indices = [UInt32]()
    for element in elements ?? [] {
      let t = element.triangles
      for i in stride(from: 0, to: t.count, by: 3)
      where t[i] < count && t[i + 1] < count && t[i + 2] < count {
        indices += t[i...i + 2]
      }
    }
    if indices.isEmpty { return }
    var n =
      sources.first {
        $0.semantic == .normal && $0.componentsPerVector == 3 && $0.vectorCount == count
      }?.values ?? []
    if n.isEmpty {
      // Area-weighted smooth normals.
      n = [Float](repeating: 0, count: count * 3)
      for i in stride(from: 0, to: indices.count, by: 3) {
        let a = Int(indices[i]) * 3, b = Int(indices[i + 1]) * 3, c = Int(indices[i + 2]) * 3
        let u = (p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2])
        let v = (p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2])
        let face = (u.1 * v.2 - u.2 * v.1, u.2 * v.0 - u.0 * v.2, u.0 * v.1 - u.1 * v.0)
        for k in [a, b, c] {
          n[k] += face.0
          n[k + 1] += face.1
          n[k + 2] += face.2
        }
      }
    }
    let colors = sources.first {
      $0.semantic == .color && $0.vectorCount == count
        && ($0.componentsPerVector == 3 || $0.componentsPerVector == 4)
    }
    let coordinates = sources.first {
      $0.semantic == .texcoord && $0.vectorCount == count && $0.componentsPerVector == 2
    }
    var vertices = [String]()
    vertices.reserveCapacity(count)
    for i in 0..<count {
      let k = i * 3
      var row = "\(p[k]) \(p[k + 1]) \(p[k + 2]) \(n[k]) \(n[k + 1]) \(n[k + 2])"
      if let colors {
        let c = colors.values, size = colors.componentsPerVector, j = i * size
        row += " \(c[j]) \(c[j + 1]) \(c[j + 2]) \(size == 4 ? c[j + 3] : 1)"
      }
      if let uv = coordinates?.values { row += " \(uv[i * 2]) \(uv[i * 2 + 1])" }
      vertices.append(row)
    }
    let layout = (colors == nil ? 0 : 1) + (coordinates == nil ? 0 : 2)
    meshes = [
      SceneResource(
        "sceneMesh\0\(layout) \(count) \(indices.count)\n" + vertices.joined(separator: " ") + "\n"
          + indices.map(String.init).joined(separator: " "))
    ]
  }
}
class SCNTorus: SCNGeometry {
  var ringRadius, pipeRadius: CGFloat
  var ringSegmentCount = 64, pipeSegmentCount = 20
  init(ringRadius: CGFloat, pipeRadius: CGFloat) {
    self.ringRadius = ringRadius
    self.pipeRadius = pipeRadius
  }
  override var args: String {
    "1 \(ringRadius) \(pipeRadius) 0 \(ringSegmentCount) \(pipeSegmentCount)"
  }
}
class SCNSphere: SCNGeometry {
  var radius: CGFloat
  var segmentCount = 48
  init(radius: CGFloat) { self.radius = radius }
  override var args: String { "2 \(radius) 0 0 \(segmentCount) \(segmentCount/2)" }
}
class SCNBox: SCNGeometry {
  var width, height, length, chamferRadius: CGFloat
  init(width: CGFloat, height: CGFloat, length: CGFloat, chamferRadius: CGFloat) {
    self.width = width
    self.height = height
    self.length = length
    self.chamferRadius = chamferRadius
  }
  override var args: String { "3 \(width) \(height) \(length) 0 0" }
}
class SCNPlane: SCNGeometry {
  var width, height: CGFloat
  init(width: CGFloat, height: CGFloat) {
    self.width = width
    self.height = height
  }
  override var args: String { "4 \(width) \(height) 0 0 0" }
}
class SCNCylinder: SCNGeometry {
  var radius, height: CGFloat
  var radialSegmentCount = 48
  init(radius: CGFloat, height: CGFloat) {
    self.radius = radius
    self.height = height
  }
  override var args: String { "5 \(radius) \(height) 0 \(radialSegmentCount) 0" }
}
class SCNCone: SCNGeometry {
  var topRadius, bottomRadius, height: CGFloat
  var radialSegmentCount = 48
  init(topRadius: CGFloat, bottomRadius: CGFloat, height: CGFloat) {
    self.topRadius = topRadius
    self.bottomRadius = bottomRadius
    self.height = height
  }
  override var args: String { "6 \(bottomRadius) \(height) \(topRadius) \(radialSegmentCount) 0" }
}
class SCNCamera {
  enum ProjectionDirection { case horizontal, vertical }
  var projectionDirection: ProjectionDirection = .vertical
  var fieldOfView: CGFloat = 60
}
class SCNLight {
  enum LightType: Int { case omni, ambient, directional, spot }
  var type: LightType = .omni
  var color: Any = UIColor.white
  var intensity: CGFloat = 1000
  var spotInnerAngle: CGFloat = 0
  var spotOuterAngle: CGFloat = 45
  // Shadows of one directional light.
  var castsShadow = false
  var shadowColor: Any = UIColor(white: 0, alpha: 0.5)
  var shadowRadius: CGFloat = 3
  var shadowBias: CGFloat = 1
  var shadowSampleCount = 0
  var shadowMapSize = CGSize.zero
  var automaticallyAdjustsShadowProjection = true
  var maximumShadowDistance: CGFloat = 100
  var orthographicScale: CGFloat = 1
  var zNear: CGFloat = 1
  var zFar: CGFloat = 100
}
struct SCNAction {
  let rate: SCNVector3
  var duration: Double
  static func rotateBy(x: CGFloat, y: CGFloat, z: CGFloat, duration: Double) -> Self {
    let d = max(duration, 0.00001)
    return Self(rate: SCNVector3(Float(x / d), Float(y / d), Float(z / d)), duration: duration)
  }
  static func repeatForever(_ action: SCNAction) -> Self { Self(rate: action.rate, duration: -1) }
  var args: String { "\(rate.values) \(duration)" }
}
// An animation of a model file's skeleton. The page reads its key frames from
// the file, so only the names of the bones and the timing are here.
class SCNAnimation {
  var duration: Double = 0
  var repeatCount: CGFloat = 0
  var autoreverses = false
  var blendInDuration: Double = 0
  var blendOutDuration: Double = 0
  var startDelay: Double = 0
  var timeOffset: Double = 0
  var isRemovedOnCompletion = false
  fileprivate var clip: SceneResource?
  fileprivate var joints = [String]()
  init() {}
}
class SCNAnimationPlayer {
  private static var nextID = 0
  let animation: SCNAnimation
  var speed: CGFloat = 1
  var blendFactor: CGFloat = 1
  var paused = true
  fileprivate let identity: Int
  fileprivate var sequence = 0
  fileprivate var fade = -1.0
  fileprivate var ended = false
  init(animation: SCNAnimation) {
    SCNAnimationPlayer.nextID += 1
    identity = SCNAnimationPlayer.nextID
    self.animation = animation
  }
  // Starts again from the beginning.
  func play() {
    sequence += 1
    paused = false
    ended = false
    fade = -1
  }
  func stop() { ended = true }
  func stop(withBlendOutDuration duration: Double) {
    fade = duration
    if duration <= 0 { ended = true }
  }
  fileprivate func copy() -> SCNAnimationPlayer {
    let copy = SCNAnimationPlayer(animation: animation)
    (copy.speed, copy.blendFactor, copy.paused, copy.ended) = (speed, blendFactor, paused, ended)
    return copy
  }
}
// Deforms the geometry of its node with the bones of a skeleton.
final class SCNSkinner {
  fileprivate(set) var bones: [SCNNode]
  weak var skeleton: SCNNode?
  fileprivate init(bones: [SCNNode], skeleton: SCNNode?) {
    self.bones = bones
    self.skeleton = skeleton
  }
}
class SCNNode {
  private static var nextID: UInt64 = 0
  fileprivate let identity: UInt64
  fileprivate var sequence: UInt64 = 0
  fileprivate var orientation: UInt64 = 0
  var name: String?
  var geometry: SCNGeometry?
  var camera: SCNCamera?
  var light: SCNLight?
  var position = SCNVector3()
  var eulerAngles = SCNVector3() { didSet { orientation &+= 1 } }
  var scale = SCNVector3(1, 1, 1)
  var isHidden = false
  var isPaused = false
  var speed: CGFloat = 1
  var opacity: CGFloat = 1
  var castsShadow = true
  private(set) weak var parent: SCNNode?
  private(set) var childNodes = [SCNNode]()
  fileprivate var motion: SCNAction?
  var skinner: SCNSkinner?
  private struct Playing {
    let key: String
    let player: SCNAnimationPlayer
    // The bones by name, found below this node.
    var bones = [SCNNode?]()
    var until: Date?
  }
  private var playing = [Playing]()
  // The row in the scene's records, valid during one pass over the tree.
  fileprivate var row = 0
  fileprivate var pass = 0
  // Draw the second and further materials of a model's mesh.
  fileprivate var layers = [SCNNode]()
  var hasActions: Bool { motion != nil }
  init(geometry: SCNGeometry? = nil) {
    SCNNode.nextID &+= 1
    identity = SCNNode.nextID
    self.geometry = geometry
  }
  func addChildNode(_ child: SCNNode) {
    child.removeFromParentNode()
    child.parent = self
    childNodes.append(child)
  }
  func removeFromParentNode() {
    parent?.childNodes.removeAll { $0 === self }
    parent = nil
  }
  func childNode(withName name: String, recursively: Bool) -> SCNNode? {
    for child in childNodes {
      if child.name == name { return child }
      if recursively, let found = child.childNode(withName: name, recursively: true) {
        return found
      }
    }
    return nil
  }
  func enumerateChildNodes(_ body: (SCNNode, UnsafeMutablePointer<Bool>) -> Void) {
    var stop = false
    func visit(_ node: SCNNode) {
      for child in node.childNodes where !stop {
        body(child, &stop)
        if !stop { visit(child) }
      }
    }
    visit(self)
  }
  func enumerateHierarchy(_ body: (SCNNode, UnsafeMutablePointer<Bool>) -> Void) {
    var stop = false
    body(self, &stop)
    if !stop { enumerateChildNodes(body) }
  }
  fileprivate var isAnimated: Bool { !playing.isEmpty }
  var animationKeys: [String] { playing.filter { $0.until == nil }.map(\.key) }
  func animationPlayer(forKey key: String) -> SCNAnimationPlayer? {
    playing.first { $0.key == key && $0.until == nil }?.player
  }
  func addAnimationPlayer(_ player: SCNAnimationPlayer, forKey key: String?) {
    let key = key ?? "animation-\(player.identity)"
    playing.removeAll { $0.key == key && $0.until == nil }
    let bones = player.animation.joints.map { childNode(withName: $0, recursively: true) }
    playing.append(Playing(key: key, player: player, bones: bones))
  }
  func addAnimation(_ animation: SCNAnimation, forKey key: String?) {
    let player = SCNAnimationPlayer(animation: animation)
    player.play()
    addAnimationPlayer(player, forKey: key)
  }
  func removeAnimation(forKey key: String) { playing.removeAll { $0.key == key } }
  func removeAnimation(forKey key: String, blendOutDuration duration: Double) {
    for i in playing.indices where playing[i].key == key { fade(i, duration) }
  }
  func removeAllAnimations() { playing = [] }
  func removeAllAnimations(withBlendOutDuration duration: Double) {
    for i in playing.indices { fade(i, duration) }
  }
  private func fade(_ i: Int, _ duration: Double) {
    guard playing[i].until == nil else { return }
    playing[i].player.stop(withBlendOutDuration: duration)
    playing[i].until = Date(timeIntervalSinceNow: duration)
  }
  // One line for each animation that shows, in the order they were added.
  fileprivate func animations(speed: CGFloat, pass: Int, _ place: (SceneResource?) -> Int) -> [String] {
    if playing.isEmpty { return [] }
    playing.removeAll { $0.until.map { $0 < Date() } ?? false }
    return playing.compactMap { item in
      let player = item.player, a = player.animation
      guard let clip = a.clip, !player.ended, player.sequence > 0 else { return nil }
      let rows = item.bones.map { $0?.pass == pass ? String($0!.row) : "0" }.joined(separator: " ")
      let rate = player.paused ? 0 : max(0, speed * player.speed)
      let times = a.repeatCount == .infinity ? -1 : a.repeatCount
      return "\(player.identity) \(identity) \(player.sequence) \(place(clip)) \(rate) \(a.timeOffset) \(a.startDelay) \(a.duration) \(times) \(a.autoreverses ? 1:0) \(a.blendInDuration) \(a.blendOutDuration) \(a.isRemovedOnCompletion ? 1:0) \(player.fade) \(player.blendFactor) \(rows)"
    }
  }
  // Copies share their geometry and materials, but move their own bones.
  func clone() -> SCNNode {
    var copies = [ObjectIdentifier: SCNNode]()
    let copy = clone(&copies)
    for node in copies.values {
      guard let skinner = node.skinner else { continue }
      node.skinner = SCNSkinner(
        bones: skinner.bones.map { copies[ObjectIdentifier($0)] ?? $0 },
        skeleton: skinner.skeleton.map { copies[ObjectIdentifier($0)] ?? $0 })
    }
    return copy
  }
  private func clone(_ copies: inout [ObjectIdentifier: SCNNode]) -> SCNNode {
    let copy = SCNNode(geometry: geometry)
    copy.name = name
    copy.camera = camera
    copy.light = light
    copy.position = position
    copy.eulerAngles = eulerAngles
    copy.scale = scale
    copy.isHidden = isHidden
    copy.isPaused = isPaused
    copy.speed = speed
    copy.opacity = opacity
    copy.castsShadow = castsShadow
    copy.motion = motion
    copy.skinner = skinner
    copies[ObjectIdentifier(self)] = copy
    for child in childNodes { copy.addChildNode(child.clone(&copies)) }
    for item in playing where item.until == nil { copy.addAnimationPlayer(item.player.copy(), forKey: item.key) }
    return copy
  }
  func runAction(_ action: SCNAction) {
    sequence &+= 1
    motion = action
  }
  func removeAllActions() {
    if motion != nil {
      sequence &+= 1
      motion = nil
    }
  }
}
class SCNScene {
  private static var pass = 0
  let rootNode = SCNNode()
  let background = SCNMaterialProperty()
  var fogStartDistance: CGFloat = 0
  var fogEndDistance: CGFloat = 0
  var fogDensityExponent: CGFloat = 1
  var fogColor: Any = UIColor.white
  var isPaused = false
  init() {}
  // USDZ files in the app. The page reads the file as the app starts and
  // leaves an outline of its nodes, meshes and materials.
  convenience init?(named name: String) {
    var name = Substring(name)
    while name.hasPrefix("/") { name = name.dropFirst() }
    self.init(model: "/Pocket.bundle/" + name)
  }
  struct LoadingOption: Hashable { let rawValue: String }
  struct LoadingError: Error { let path: String }
  convenience init(url: URL, options: [LoadingOption: Any]? = nil) throws {
    guard SCNScene.outline(url.path) != nil else { throw LoadingError(path: url.path) }
    self.init(model: url.path)!
  }
  private static func outline(_ path: String) -> String? {
    let file = path.split(separator: "/", omittingEmptySubsequences: false).joined(separator: "|")
    guard let data = try? Data(contentsOf: URL(fileURLWithPath: "/Pocket.models/" + file)) else { return nil }
    return String(decoding: data, as: UTF8.self)
  }
  private convenience init?(model path: String) {
    guard let outline = SCNScene.outline(path) else { return nil }
    self.init()
    var materials = [SCNMaterial]()
    var geometries = [SCNGeometry]()
    var nodes = [rootNode]
    var clips = 0
    for line in outline.split(separator: "\n") {
      let row = line.split(separator: "\t", omittingEmptySubsequences: false)
      func number(_ i: Int) -> Float { Float(row[i]) ?? 0 }
      func vector(_ i: Int) -> SCNVector3 { SCNVector3(number(i), number(i + 1), number(i + 2)) }
      switch row[0] {
      case "material":
        let material = SCNMaterial()
        material.name = String(row[1])
        material.lightingModel = .physicallyBased
        func fill(_ property: SCNMaterialProperty, _ color: Int?, _ image: Int) {
          if !row[image].isEmpty {
            property.contents = ModelImage(path: path, name: String(row[image]))
            property.wrapS = SCNWrapMode(rawValue: Int(number(image + 1))) ?? .clamp
            property.wrapT = SCNWrapMode(rawValue: Int(number(image + 2))) ?? .clamp
          } else if let color {
            property.contents = UIColor(
              red: CGFloat(number(color)), green: CGFloat(number(color + 1)), blue: CGFloat(number(color + 2)), alpha: 1)
          }
        }
        fill(material.diffuse, 2, 11)
        fill(material.normal, nil, 14)
        fill(material.emission, 5, 17)
        material.roughness.contents = CGFloat(number(8))
        material.metalness.contents = CGFloat(number(9))
        material.transparency = CGFloat(number(10))
        materials.append(material)
      case "mesh":
        let geometry = SCNGeometry()
        geometry.name = String(row[1])
        geometry.materials = row[3...].compactMap { Int($0) }.map { materials[$0] }
        for material in geometry.materials where row[2] == "1" { material.isDoubleSided = true }
        geometry.meshes = (0..<geometry.materials.count).map {
          SceneResource("sceneModel\0\(path)\0\(geometries.count)\0\($0)")
        }
        geometries.append(geometry)
      case "node":
        let node = SCNNode()
        node.name = String(row[1])
        node.isHidden = row[3] == "1"
        node.position = vector(4)
        node.eulerAngles = vector(7)
        node.scale = vector(10)
        if let mesh = Int(row[13]), mesh >= 0 { node.geometry = geometries[mesh] }
        nodes[Int(number(2))].addChildNode(node)
        nodes.append(node)
      case "skin":
        let linked = row[1...].compactMap { Int($0) }.map { nodes[$0] }
        linked[0].skinner = SCNSkinner(bones: Array(linked[2...]), skeleton: linked[1])
      case "clip":
        let animation = SCNAnimation()
        animation.duration = Double(row[3]) ?? 0
        animation.repeatCount = .infinity
        animation.joints = row[4...].map(String.init)
        animation.clip = SceneResource("sceneClip\0\(path)\0\(clips)")
        clips += 1
        nodes[Int(number(1))].addAnimation(animation, forKey: String(row[2]))
      default: fatalError("Cannot load \(path.split(separator: "/").last ?? ""): \(row.last ?? "")")
      }
    }
  }
  func element(camera: SCNNode?, interactive: Bool, automaticLight: Bool) -> PocketElement {
    var rows = [String]()
    var identities = [String]()
    var materials = [String]()
    var lights = [String]()
    var textures = [String]()
    var shadow = "0 0 0 0 0 0 0 0 0 0 0"
    var still = [String]()
    var eyeRow = 0
    // Positions in the list of child elements, counted from 1.
    var resources = [SceneResource]()
    var places = [UInt64: Int]()
    func place(_ resource: SceneResource?) -> Int {
      guard let resource else { return 0 }
      if let place = places[resource.id] { return place }
      resources.append(resource)
      places[resource.id] = resources.count
      return resources.count
    }
    let backdrop = place(background.image)
    var eye = camera
    var seen = Set<ObjectIdentifier>()
    SCNScene.pass += 1
    let pass = SCNScene.pass
    var skinned = [(Int, SCNSkinner)]()
    var animated = [(SCNNode, CGFloat)]()
    func add(_ node: SCNNode, _ parent: Int, _ parentSpeed: CGFloat, _ parentOpacity: CGFloat) {
      if node.isHidden || !seen.insert(ObjectIdentifier(node)).inserted { return }
      if eye == nil && node.camera != nil { eye = node }
      let speed = node.isPaused ? 0 : max(0, node.speed * parentSpeed)
      let alpha = parentOpacity * node.opacity
      let meshes = node.geometry?.meshes ?? []
      var geo = node.geometry?.args ?? "0 0 0 0 0 0"
      if let mesh = meshes.first { geo = "7 \(place(mesh)) 0 0 0 0" }
      let move = node.motion?.args ?? "0 0 0 0"
      let material = node.geometry?.firstMaterial
      func tint(_ material: SCNMaterial?) -> String {
        var color = material?.diffuse.contents as? UIColor ?? .white
        color.alpha *= alpha * (material?.transparency ?? 1)
        return color.values
      }
      rows.append(
        "\(parent) \(geo) \(node.position.values) \(node.eulerAngles.values) \(node.scale.values) \(move) \(tint(material))"
      )
      let id = rows.count
      node.row = id
      node.pass = pass
      if let skinner = node.skinner { skinned.append((id, skinner)) }
      if node.isAnimated { animated.append((node, speed)) }
      if node === eye { eyeRow = id }
      if !node.castsShadow { still.append(String(id)) }
      identities.append("\(node.identity) \(node.orientation) \(node.sequence) \(speed)")
      func describe(_ m: SCNMaterial, _ id: Int) {
        let spec =
          m.lightingModel == .physicallyBased
          ? "\(m.roughness.number ?? 0.5) \(m.metalness.number ?? 0) 0 0"
          : (m.specular.contents as? UIColor ?? .black).values
        let emission = m.emission.contents as? UIColor ?? .black
        materials.append(
          "\(id) \(spec) \(emission.values) \(m.lightingModel.rawValue) \(m.shininess) \(m.isDoubleSided ? 1:0)"
        )
        let diffuse = place(m.diffuse.image), normal = place(m.normal.image)
        if diffuse + normal > 0 {
          let map = diffuse > 0 ? m.diffuse : m.normal
          textures.append(
            "\(id) \(diffuse) \(normal) \(m.normal.intensity) \(map.wrapS.rawValue) \(map.wrapT.rawValue)")
        }
      }
      if let material { describe(material, id) }
      if meshes.count > 1, let materials = node.geometry?.materials, !materials.isEmpty {
        while node.layers.count < meshes.count - 1 { node.layers.append(SCNNode()) }
        for (mesh, layer) in zip(meshes.indices.dropFirst(), node.layers) {
          let material = materials[mesh % materials.count]
          rows.append("\(id) 7 \(place(meshes[mesh])) 0 0 0 0 0 0 0 0 0 0 1 1 1 0 0 0 0 \(tint(material))")
          identities.append("\(layer.identity) 0 0 \(speed)")
          if !node.castsShadow { still.append(String(rows.count)) }
          if let skinner = node.skinner { skinned.append((rows.count, skinner)) }
          describe(material, rows.count)
        }
      }
      if let light = node.light {
        if light.castsShadow && light.type == .directional {
          let color = light.shadowColor as? UIColor ?? .black
          shadow =
            "\(id) \(color.values) \(light.shadowRadius) \(light.shadowBias) \(light.automaticallyAdjustsShadowProjection ? min(light.maximumShadowDistance, 1000) : 0) \(light.orthographicScale) \(light.zNear) \(light.zFar)"
        }
        let color = light.color as? UIColor ?? .white
        lights.append(
          "\(id) \(light.type.rawValue) \(color.values) \(light.intensity) \(light.spotInnerAngle) \(light.spotOuterAngle)"
        )
      }
      for child in node.childNodes { add(child, id, speed, alpha) }
    }
    add(rootNode, 0, isPaused ? 0 : 1, 1)
    // Without all of its bones in the scene a mesh keeps its original shape.
    let skins = skinned.filter { $0.1.bones.allSatisfy { $0.pass == pass } }.map { id, skinner in
      "\(id) " + skinner.bones.map { String($0.row) }.joined(separator: " ")
    }
    let players = animated.flatMap { $0.animations(speed: $1, pass: pass, place) }
    let position = eye?.position ?? SCNVector3(0, 0, 5)
    let fov = eye?.camera?.fieldOfView ?? 60
    let horizontal = eye?.camera?.projectionDirection == .horizontal
    let bg = background.contents as? UIColor ?? .clear
    let meta =
      "\(position.values) \(fov) \(horizontal ? 1:0) \(interactive ? 1:0) \(bg.values) \(automaticLight ? 1:0)"
    let fog = fogColor as? UIColor ?? .white
    let parts = [
      meta, rows.joined(separator: " "), identities.joined(separator: " "),
      materials.joined(separator: " "), lights.joined(separator: " "), textures.joined(separator: " "),
      "\(eyeRow) \(backdrop) \(fogStartDistance) \(fogEndDistance) \(fogDensityExponent) \(fog.values)", shadow,
      still.joined(separator: " "), skins.joined(separator: "|"), players.joined(separator: "|"),
    ]
    return PocketElement(.scene3D, parts.joined(separator: "\0"), SceneResources(items: resources))
  }
}
class SCNView: UIView {
  enum AntialiasingMode { case none, multisampling2X, multisampling4X, multisampling8X }
  var scene: SCNScene?
  var pointOfView: SCNNode?
  var allowsCameraControl = false
  var autoenablesDefaultLighting = false
  var antialiasingMode: AntialiasingMode = .none
  override func content() -> PocketElement? {
    scene?.element(
      camera: pointOfView, interactive: allowsCameraControl,
      automaticLight: autoenablesDefaultLighting)
  }
}
struct SceneView: Primitive {
  struct Options: OptionSet {
    let rawValue: Int
    static let allowsCameraControl = Self(rawValue: 1)
    static let autoenablesDefaultLighting = Self(rawValue: 2)
    static let rendersContinuously = Self(rawValue: 4)
    static let temporalAntialiasingEnabled = Self(rawValue: 8)
  }
  let scene: SCNScene?
  let pointOfView: SCNNode?
  let options: Options
  init(
    scene: SCNScene?, pointOfView: SCNNode? = nil, options: Options = [],
    preferredFramesPerSecond: Int = 60, antialiasingMode: SCNView.AntialiasingMode = .none
  ) {
    self.scene = scene
    self.pointOfView = pointOfView
    self.options = options
  }
  func emit(_ parent: UInt32, _ key: UInt64) {
    scene?.element(
      camera: pointOfView, interactive: options.contains(.allowsCameraControl),
      automaticLight: options.contains(.autoenablesDefaultLighting)
    ).emit(parent, key)
  }
}
