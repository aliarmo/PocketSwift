// A small SceneKit source-compatible surface. Mesh generation and node
// transforms run in pocket-host. The Swift tree is retained between edits.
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
final class SCNMaterialProperty {
  var contents: Any?
}
class SCNMaterial {
  enum LightingModel: Int { case constant, lambert, blinn, phong, physicallyBased }
  var lightingModel: LightingModel = .blinn
  let diffuse = SCNMaterialProperty()
  let specular = SCNMaterialProperty()
  let emission = SCNMaterialProperty()
  var shininess: CGFloat = 0.5
  var transparency: CGFloat = 1
  var isDoubleSided = false
}
class SCNGeometry {
  var materials = [SCNMaterial()]
  var firstMaterial: SCNMaterial? {
    get { materials.first }
    set { materials = newValue.map { [$0] } ?? [] }
  }
  var args: String { "0 0 0 0 0 0" }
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
  private(set) weak var parent: SCNNode?
  private(set) var childNodes = [SCNNode]()
  fileprivate var motion: SCNAction?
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
  let rootNode = SCNNode()
  let background = SCNMaterialProperty()
  var isPaused = false
  func element(camera: SCNNode?, interactive: Bool, automaticLight: Bool) -> PocketElement {
    var rows = [String]()
    var identities = [String]()
    var materials = [String]()
    var lights = [String]()
    var eye = camera
    var seen = Set<ObjectIdentifier>()
    func add(_ node: SCNNode, _ parent: Int, _ parentSpeed: CGFloat, _ parentOpacity: CGFloat) {
      if node.isHidden || !seen.insert(ObjectIdentifier(node)).inserted { return }
      if eye == nil && node.camera != nil { eye = node }
      let speed = node.isPaused ? 0 : max(0, node.speed * parentSpeed)
      let alpha = parentOpacity * node.opacity
      let geo = node.geometry?.args ?? "0 0 0 0 0 0"
      let move = node.motion?.args ?? "0 0 0 0"
      let material = node.geometry?.firstMaterial
      var color = material?.diffuse.contents as? UIColor ?? .white
      color.alpha *= alpha * (material?.transparency ?? 1)
      rows.append(
        "\(parent) \(geo) \(node.position.values) \(node.eulerAngles.values) \(node.scale.values) \(move) \(color.values)"
      )
      let id = rows.count
      identities.append("\(node.identity) \(node.orientation) \(node.sequence) \(speed)")
      if let m = material {
        let spec = m.specular.contents as? UIColor ?? .black
        let emission = m.emission.contents as? UIColor ?? .black
        materials.append(
          "\(id) \(spec.values) \(emission.values) \(m.lightingModel.rawValue) \(m.shininess) \(m.isDoubleSided ? 1:0)"
        )
      }
      if let light = node.light {
        let color = light.color as? UIColor ?? .white
        lights.append(
          "\(id) \(light.type.rawValue) \(color.values) \(light.intensity) \(light.spotInnerAngle) \(light.spotOuterAngle)"
        )
      }
      for child in node.childNodes { add(child, id, speed, alpha) }
    }
    add(rootNode, 0, isPaused ? 0 : 1, 1)
    let position = eye?.position ?? SCNVector3(0, 0, 5)
    let fov = eye?.camera?.fieldOfView ?? 60
    let horizontal = eye?.camera?.projectionDirection == .horizontal
    let bg = background.contents as? UIColor ?? .clear
    let meta =
      "\(position.values) \(fov) \(horizontal ? 1:0) \(interactive ? 1:0) \(bg.values) \(automaticLight ? 1:0)"
    let parts = [
      meta, rows.joined(separator: " "), identities.joined(separator: " "),
      materials.joined(separator: " "), lights.joined(separator: " "),
    ]
    return PocketElement(.scene3D, parts.joined(separator: "\0"))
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
