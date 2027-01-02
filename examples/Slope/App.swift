import Foundation
import SceneKit
import SwiftUI

@main
struct SlopeApp: App {
    var body: some Scene { WindowGroup { Slope() } }
}

struct Marker: Identifiable {
    let id: Int
    var x: Double       // across the piste, -1...1
    var z: Double       // distance ahead of the rider, 1 at the horizon
    var kicker: Bool
}

struct Run {
    var x = 0.0
    var lean = 0.0
    var air = 0.0       // seconds left in the air
    var landed = 9.0    // seconds since the last landing
    var spin = 0.0      // 1 at the start of a flip, 0 when it is done
    var flipped = false
    var tricks = 0
    var distance = 0.0
    var markers: [Marker] = []
    var spawned = 0
    var banner = 0.0
    var over = false
    var seed: UInt64 = 7

    static let airTime = 1.5
    var height: Double { air > 0 ? sin(.pi * (1 - air / Run.airTime)) : 0 }
    var score: Int { Int(distance * 40) + tricks * 500 }

    mutating func random() -> Double {
        seed = seed &* 6364136223846793005 &+ 1442695040888963407
        return Double(seed >> 33) / 2147483648
    }

    mutating func spawn() {
        let n = spawned
        spawned += 1
        // The first kicker is straight ahead, so a new rider gets air right away.
        if n == 0 { markers.append(Marker(id: n, x: -0.8, z: 1, kicker: false)) }
        else if n == 1 { markers.append(Marker(id: n, x: 0.7, z: 1, kicker: false)) }
        else if n % 4 == 2 { markers.append(Marker(id: n, x: n == 2 ? 0 : random() * 1.2 - 0.6, z: 1, kicker: true)) }
        else {
            var x = random() * 2.4 - 1.2
            // No tree where a jump from the last kicker comes down.
            if n % 4 == 3, let jump = markers.last(where: \.kicker)?.x, abs(x - jump) < 0.6 {
                x = jump + (jump > 0 ? -0.6 : 0.6)
            }
            markers.append(Marker(id: n, x: x, z: 1, kicker: false))
        }
    }

    mutating func step(_ dt: Double, steer: Double) {
        if over { return }
        let speed = 0.42 + min(0.2, distance * 0.01)
        distance += speed * dt
        x = max(-1, min(1, x + steer * 1.3 * dt))
        lean += (steer - lean) * min(1, dt * 8)
        banner = max(0, banner - dt)
        landed += dt
        if air > 0 {
            air = max(0, air - dt)
            spin = max(0, spin - dt / 0.8)
            if air == 0 { flipped = false; spin = 0; landed = 0 }
        }
        if distance > Double(spawned) * 0.24 { spawn() }
        for i in markers.indices {
            let before = markers[i].z
            markers[i].z -= speed * dt
            if before > 0 && markers[i].z <= 0 && air == 0 {
                let gap = abs(markers[i].x - x)
                if markers[i].kicker && gap < 0.26 { air = Run.airTime }
                else if !markers[i].kicker && gap < 0.1 { over = true }
            }
        }
        markers.removeAll { $0.z < -0.14 }
    }

    mutating func flip() {
        if air > 0.5 && !flipped {
            flipped = true
            spin = 1
            tricks += 1
            banner = 1.6
        }
    }
}

struct Slope: View {
    @State private var run = Run()
    @State private var paused = false
    @State private var last = Date()
    @State private var mountain = Mountain()
    @GestureState private var steer = 0.0
    @AppStorage("slope.best") private var best = 0
    private let clock = Timer.publish(every: 1.0 / 60, on: .main, in: .common).autoconnect()

    var body: some View {
        ZStack {
            SceneView(scene: mountain.scene, pointOfView: mountain.camera, antialiasingMode: .multisampling4X)
                .ignoresSafeArea()
            VStack {
                HStack {
                    Text("\(run.score)").font(.headline).monospacedDigit()
                        .padding(.horizontal, 16).frame(height: 44)
                        .background(.black.opacity(0.55)).foregroundStyle(.white).clipShape(Capsule())
                        .accessibilityLabel("Score \(run.score)")
                    Spacer()
                    if run.banner > 0 {
                        Text("BACKFLIP  +500").font(.headline).bold().italic().lineLimit(1)
                            .padding(.horizontal, 16).frame(height: 44)
                            .background(.yellow).foregroundStyle(.black).clipShape(Capsule())
                        Spacer()
                    }
                    Button { paused.toggle() } label: {
                        Image(systemName: paused ? "play.fill" : "pause.fill")
                            .frame(width: 44, height: 44)
                            .background(.black.opacity(0.55)).foregroundStyle(.white).clipShape(Circle())
                    }
                    .accessibilityLabel(paused ? "Resume" : "Pause")
                }
                Spacer()
                HStack {
                    ZStack {
                        Capsule().fill(.black.opacity(0.55))
                        Circle().fill(.white).frame(width: 40, height: 40).offset(x: steer * 40)
                    }
                    .frame(width: 136, height: 60)
                    .contentShape(Capsule())
                    .gesture(DragGesture(minimumDistance: 0).updating($steer) { drag, value, _ in
                        value = max(-1, min(1, (drag.location.x - 68) / 40))
                    })
                    .accessibilityLabel("Steer")
                    Spacer()
                    Button { run.flip() } label: {
                        Text("FLIP").font(.headline).bold()
                            .frame(width: 76, height: 76)
                            .background(run.air > 0.5 && !run.flipped ? Color.yellow : Color.black.opacity(0.55))
                            .foregroundStyle(run.air > 0.5 && !run.flipped ? .black : .white)
                            .clipShape(Circle())
                    }
                    .accessibilityLabel("Flip")
                }
            }
            .padding(20)
            if run.over {
                VStack(spacing: 14) {
                    Text("Wiped out").font(.largeTitle).bold()
                    Text("\(run.score) points").font(.title2).monospacedDigit()
                    Text("Best \(best)").foregroundStyle(.secondary)
                    Button("Run again") { run = Run() }.buttonStyle(.borderedProminent)
                }
                .padding(28)
                .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 24))
            }
        }
        .onReceive(clock) { now in
            let dt = min(0.05, now.timeIntervalSince(last))
            last = now
            mountain.scene.isPaused = paused
            if paused { return }
            run.step(dt, steer: steer)
            mountain.show(run)
            if run.over && run.score > best { best = run.score }
        }
    }
}

// MARK: - Modelling

typealias Vec = SIMD3<Float>

func cross(_ a: Vec, _ b: Vec) -> Vec {
    Vec(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x)
}
func unit(_ a: Vec) -> Vec {
    let length = (a * a).sum().squareRoot()
    return length > 0 ? a / length : Vec(0, 1, 0)
}
func mix(_ a: Vec, _ b: Vec, _ t: Float) -> Vec { a + (b - a) * max(0, min(1, t)) }

// A repeatable value between 0 and 1.
func noise(_ n: Int) -> Float {
    var h = UInt32(truncatingIfNeeded: n) &* 2654435761
    h = (h ^ (h >> 15)) &* 2246822519
    return Float((h ^ (h >> 13)) & 0xffff) / 65535
}

// Collects triangles, wound counter-clockwise seen from outside.
struct Clay {
    var points: [Vec] = []
    var colors: [Vec] = []
    var triangles: [Int32] = []

    mutating func add(_ point: Vec, _ color: Vec) -> Int32 {
        points.append(point)
        colors.append(color)
        return Int32(points.count - 1)
    }

    // Joins rings of equal size into a closed skin.
    mutating func skin(_ rings: [[Vec]], tips: (Vec, Vec), color: (Int, Int) -> Vec) {
        let sides = rings[0].count
        let first = Int32(points.count)
        for (k, ring) in rings.enumerated() {
            for (a, point) in ring.enumerated() { _ = add(point, color(k, a)) }
        }
        let start = add(tips.0, color(0, 0)), end = add(tips.1, color(rings.count - 1, 0))
        let top = first + Int32((rings.count - 1) * sides)
        for a in 0..<sides {
            let i = Int32(a), j = Int32((a + 1) % sides)
            triangles += [start, first + j, first + i, end, top + i, top + j]
            for k in 0..<(rings.count - 1) {
                let low = first + Int32(k * sides), high = low + Int32(sides)
                triangles += [low + i, low + j, high + i, low + j, high + j, high + i]
            }
        }
    }

    // A limb: a smooth curve through the joints, a radius at each one and
    // rounded ends. `flat` narrows it along the axis closest to `side`.
    mutating func limb(_ joints: [(Vec, Float)], flat: Float = 1, side: Vec = Vec(0, 0, 1), sides: Int = 18,
                       color: (Float) -> Vec) {
        var path: [(Vec, Float)] = []
        for i in 0..<(joints.count - 1) {
            let a = joints[max(0, i - 1)], b = joints[i], c = joints[i + 1], d = joints[min(joints.count - 1, i + 2)]
            for step in 0..<5 {
                let t = Float(step) / 5
                func curve(_ a: Float, _ b: Float, _ c: Float, _ d: Float) -> Float {
                    let linear = (c - a) * t, square = (2 * a - 5 * b + 4 * c - d) * t * t
                    return b + 0.5 * (linear + square + (3 * b - a - 3 * c + d) * t * t * t)
                }
                path.append((Vec(curve(a.0.x, b.0.x, c.0.x, d.0.x), curve(a.0.y, b.0.y, c.0.y, d.0.y),
                                 curve(a.0.z, b.0.z, c.0.z, d.0.z)), curve(a.1, b.1, c.1, d.1)))
            }
        }
        path.append(joints[joints.count - 1])
        let head = unit(path[0].0 - path[1].0), tail = unit(path[path.count - 1].0 - path[path.count - 2].0)
        var rings: [(Vec, Float, Vec, Float)] = []
        let (a, ra) = path[0], (b, rb) = path[path.count - 1]
        for angle in [1.2, 0.8, 0.4] as [Float] { rings.append((a + head * ra * 0.6 * sin(angle), ra * cos(angle), -head, 0)) }
        for (i, joint) in path.enumerated() {
            let ahead = path[min(path.count - 1, i + 1)].0 - path[max(0, i - 1)].0
            rings.append((joint.0, joint.1, unit(ahead), Float(i) / Float(path.count - 1)))
        }
        for angle in [0.4, 0.8, 1.2] as [Float] { rings.append((b + tail * rb * 0.6 * sin(angle), rb * cos(angle), tail, 1)) }
        skin(rings.map { center, radius, along, _ in
            let v = unit(cross(along, side)), u = cross(v, along)
            return (0..<sides).map { i in
                let angle = Float(i) / Float(sides) * 2 * .pi
                return center + (u * cos(angle) * flat + v * sin(angle)) * radius
            }
        }, tips: (a + head * ra * 0.6, b + tail * rb * 0.6)) { k, _ in color(rings[k].3) }
    }

    // A height field over columns (x) and rows (z, away from the viewer).
    mutating func field(columns: Int, rows: Int, _ vertex: (Int, Int) -> (Vec, Vec)) {
        let first = Int32(points.count)
        for row in 0..<rows {
            for column in 0..<columns {
                let (point, color) = vertex(column, row)
                _ = add(point, color)
            }
        }
        for row in 0..<(rows - 1) {
            for column in 0..<(columns - 1) {
                let a = first + Int32(row * columns + column), b = a + 1, c = a + Int32(columns), d = c + 1
                triangles += [a, b, c, b, d, c]
            }
        }
    }

    // Area-weighted smooth normals.
    func normals() -> [Vec] {
        var sums = [Vec](repeating: Vec(0, 0, 0), count: points.count)
        for i in stride(from: 0, to: triangles.count, by: 3) {
            let a = Int(triangles[i]), b = Int(triangles[i + 1]), c = Int(triangles[i + 2])
            let face = cross(points[b] - points[a], points[c] - points[a])
            sums[a] += face
            sums[b] += face
            sums[c] += face
        }
        return sums.map(unit)
    }

    func geometry(_ lighting: SCNMaterial.LightingModel = .lambert, pivot: Vec = Vec(0, 0, 0), shine: CGFloat = 0,
                  relief: UIImage? = nil, grain: Vec = Vec(1, 1, 1), normal: ((Vec) -> Vec)? = nil) -> SCNGeometry {
        let normals = normal.map { points.map($0) } ?? normals()
        // SceneKit expects vertex colors in linear RGB.
        let floats = colors.flatMap { [pow($0.x, 2.2), pow($0.y, 2.2), pow($0.z, 2.2)] }
        let shade = SCNGeometrySource(
            data: floats.withUnsafeBufferPointer { Data(buffer: $0) }, semantic: .color, vectorCount: colors.count,
            usesFloatComponents: true, componentsPerVector: 3, bytesPerComponent: 4, dataOffset: 0, dataStride: 12)
        // The relief repeats over the ground plane.
        let places = relief == nil ? [] : [SCNGeometrySource(textureCoordinates: points.map {
            CGPoint(x: Double($0.x * grain.x + $0.y * grain.y), y: Double($0.z * grain.z))
        })]
        let shape = SCNGeometry(
            sources: [
                SCNGeometrySource(vertices: points.map { SCNVector3($0.x - pivot.x, $0.y - pivot.y, $0.z - pivot.z) }),
                SCNGeometrySource(normals: normals.map { let n = unit($0); return SCNVector3(n.x, n.y, n.z) }),
                shade,
            ] + places,
            elements: [SCNGeometryElement(indices: triangles, primitiveType: .triangles)])
        shape.firstMaterial?.diffuse.contents = UIColor.white
        shape.firstMaterial?.lightingModel = lighting
        if let relief, let map = shape.firstMaterial?.normal {
            map.contents = relief
            map.wrapS = .repeat
            map.wrapT = .repeat
            map.mipFilter = .linear
        }
        if shine > 0 {
            shape.firstMaterial?.specular.contents = UIColor(white: shine, alpha: 1)
            shape.firstMaterial?.shininess = 0.35
        }
        return shape
    }
}

func near(_ x: Float, _ center: Float, _ width: Float) -> Float {
    let d = (x - center) / width
    return max(0, 1 - d * d)
}

// 0 below the edge and 1 above it, with a clean transition.
func step(_ x: Float, _ edge: Float, _ width: Float = 0.007) -> Float {
    let t = max(0, min(1, (x - edge) / width + 0.5))
    return t * t * (3 - 2 * t)
}

// MARK: - Images

// Smooth noise that repeats after `size` cells.
func cloud(_ x: Float, _ y: Float, _ size: Int, _ seed: Int) -> Float {
    let column = Int(x.rounded(.down)), row = Int(y.rounded(.down))
    let u = x - Float(column), v = y - Float(row)
    func corner(_ i: Int, _ j: Int) -> Float {
        let a = ((column + i) % size + size) % size, b = ((row + j) % size + size) % size
        return noise(a + b * 157 + seed * 7919)
    }
    let s = u * u * (3 - 2 * u), t = v * v * (3 - 2 * v)
    let top = corner(0, 0) + (corner(1, 0) - corner(0, 0)) * s
    let low = corner(0, 1) + (corner(1, 1) - corner(0, 1)) * s
    return top + (low - top) * t
}

// An uncompressed PNG file, which both UIKit and the browser can read.
func picture(_ width: Int, _ height: Int, _ color: (Int, Int) -> Vec) -> UIImage? {
    var rows = [UInt8]()
    rows.reserveCapacity((width * 3 + 1) * height)
    for y in 0..<height {
        rows.append(0)
        for x in 0..<width {
            let c = color(x, y)
            for part in [c.x, c.y, c.z] { rows.append(UInt8(max(0, min(255, part * 255)))) }
        }
    }
    var table = [UInt32]()
    for n in 0..<256 {
        var c = UInt32(n)
        for _ in 0..<8 { c = c & 1 == 1 ? (c >> 1) ^ 0xedb8_8320 : c >> 1 }
        table.append(c)
    }
    func bytes(_ n: UInt32) -> [UInt8] { [24, 16, 8, 0].map { (shift: UInt32) in UInt8(truncatingIfNeeded: n >> shift) } }
    var file: [UInt8] = [137, 80, 78, 71, 13, 10, 26, 10]
    func chunk(_ name: String, _ body: [UInt8]) {
        let part = Array(name.utf8) + body
        var crc: UInt32 = 0xffffffff
        for byte in part { crc = table[Int((crc ^ UInt32(byte)) & 255)] ^ (crc >> 8) }
        file += bytes(UInt32(body.count)) + part + bytes(crc ^ 0xffffffff)
    }
    chunk("IHDR", bytes(UInt32(width)) + bytes(UInt32(height)) + [8, 2, 0, 0, 0])
    var packed: [UInt8] = [0x78, 1], a: UInt32 = 1, b: UInt32 = 0
    for start in stride(from: 0, to: rows.count, by: 65535) {
        let size = min(65535, rows.count - start)
        let low = UInt8(size & 255), high = UInt8(size >> 8)
        packed += [start + size == rows.count ? 1 : 0, low, high, ~low, ~high]
        packed += rows[start..<(start + size)]
    }
    for byte in rows {
        a = (a + UInt32(byte)) % 65521
        b = (b + a) % 65521
    }
    chunk("IDAT", packed + bytes(b << 16 | a))
    chunk("IEND", [])
    return UIImage(data: Data(file))
}

// Turns heights into a normal map that repeats.
func relief(_ size: Int, _ strength: Float, _ height: (Int, Int) -> Float) -> UIImage? {
    let heights = (0..<(size * size)).map { height($0 % size, $0 / size) }
    func at(_ x: Int, _ y: Int) -> Float { heights[(x + size) % size + (y + size) % size * size] }
    return picture(size, size) { x, y in
        let n = unit(Vec((at(x - 1, y) - at(x + 1, y)) * strength, (at(x, y + 1) - at(x, y - 1)) * strength, 1))
        return n * 0.5 + Vec(0.5, 0.5, 0.5)
    }
}

// MARK: - Scene

// Shows a Run in 3D. The rider stays near the origin and the mountain moves.
final class Mountain {
    static let depth: Float = 60    // Run.z 1 is this many meters ahead
    static let width: Float = 7     // Run.x 1 is this many meters to the side
    static let tile: Float = 30     // the snow repeats after this distance
    static let ramp: Float = 5

    let scene = SCNScene()
    let camera = SCNNode()
    private let world = SCNNode()
    private var sun = SCNNode()
    private let ground = SCNNode()
    private let backdrop = SCNNode()
    private let course = SCNNode()
    private let rider = SCNNode(), body = SCNNode()
    private var poses: [String: SCNAnimationPlayer] = [:]
    private var spray: [SCNNode] = []
    private var forest: [(SCNNode, Float, Float)] = []
    private var poles: [(SCNNode, Float)] = []
    private var markers: [Int: SCNNode] = [:]
    private let firs = (0..<3).map { Mountain.fir($0) }
    private let kicker = Mountain.kickerShape()

    init() {
        scene.background.contents = Mountain.sky()
        scene.fogStartDistance = 22
        scene.fogEndDistance = 260
        scene.fogDensityExponent = 0.9
        scene.fogColor = UIColor(red: 0.72, green: 0.84, blue: 0.97, alpha: 1)
        camera.camera = SCNCamera()
        camera.camera?.fieldOfView = 58
        camera.position = SCNVector3(0, 3.5, 7.4)
        scene.rootNode.addChildNode(camera)
        camera.eulerAngles.x = -0.17
        light(.ambient, UIColor(red: 0.6, green: 0.74, blue: 1, alpha: 1), 560)
        sun = light(.directional, UIColor(red: 1, green: 0.93, blue: 0.82, alpha: 1), 1250)
        sun.eulerAngles = SCNVector3(-0.56, 0.95, 0)
        if let sun = sun.light {
            sun.castsShadow = true
            sun.shadowColor = UIColor(white: 0, alpha: 0.92)
            sun.shadowRadius = 2.5
            sun.shadowMapSize = CGSize(width: 2048, height: 2048)
            sun.automaticallyAdjustsShadowProjection = false
            sun.orthographicScale = 15
            sun.zNear = 1
            sun.zFar = 90
        }
        scene.rootNode.addChildNode(world)
        backdrop.geometry = Mountain.peaks()
        backdrop.castsShadow = false
        world.addChildNode(backdrop)
        world.addChildNode(ground)
        let snow = Mountain.snow()
        for i in 0..<4 {
            let node = SCNNode(geometry: snow)
            node.position.z = 12 - Float(i) * Mountain.tile
            ground.addChildNode(node)
        }
        for i in 0..<34 {
            let node = SCNNode(geometry: firs[i % 3])
            let side: Float = i % 2 == 0 ? 1 : -1
            let x = side * (11.5 + noise(i * 7) * 11)
            let size = 1 + noise(i * 13) * 0.9
            node.scale = SCNVector3(size, size, size)
            node.eulerAngles.y = noise(i * 5) * 6
            world.addChildNode(node)
            forest.append((node, x, Float(i) * 90 / 34))
        }
        let pole = Mountain.pole()
        for i in 0..<12 {
            let node = SCNNode(geometry: pole)
            node.position.x = (i % 2 == 0 ? 1 : -1) * 1.3 * Mountain.width
            world.addChildNode(node)
            poles.append((node, Float(i / 2) * 12))
        }
        world.addChildNode(course)
        dress()
        for _ in 0..<70 {
            let flake = SCNSphere(radius: 0.022)
            flake.segmentCount = 8
            flake.firstMaterial?.lightingModel = .constant
            flake.firstMaterial?.diffuse.contents = UIColor.white
            let node = SCNNode(geometry: flake)
            node.castsShadow = false
            world.addChildNode(node)
            spray.append(node)
        }
        show(Run())
    }

    @discardableResult
    private func light(_ type: SCNLight.LightType, _ color: UIColor, _ intensity: CGFloat) -> SCNNode {
        let node = SCNNode(), light = SCNLight()
        light.type = type
        light.color = color
        light.intensity = intensity
        node.light = light
        scene.rootNode.addChildNode(node)
        return node
    }

    func show(_ run: Run) {
        let moved = Float(run.distance) * Mountain.depth
        let x = Float(run.x) * Mountain.width, lean = Float(run.lean)
        camera.position.x = x
        backdrop.position.x = x * 0.85
        // The shadow map covers the snow around and ahead of the rider.
        sun.position = SCNVector3(x + 27.6, 21.5, 13)
        ground.position.z = moved.truncatingRemainder(dividingBy: Mountain.tile)
        for (node, side, start) in forest {
            let z = 9 - (start - moved).wrapped(90)
            node.position = SCNVector3(side, Mountain.bank(side) - 0.1, z)
            node.opacity = Mountain.clear(z)
        }
        for (node, start) in poles { node.position.z = 9 - (start - moved).wrapped(72) }

        var height: Float = 0, climb: Float = 0
        let shown = Set(run.markers.map(\.id))
        for (id, node) in markers where !shown.contains(id) {
            node.removeFromParentNode()
            markers[id] = nil
        }
        for marker in run.markers {
            let z = Float(-marker.z) * Mountain.depth
            if markers[marker.id] == nil {
                let node = SCNNode(geometry: marker.kicker ? kicker : firs[marker.id % 3])
                node.eulerAngles.y = marker.kicker ? 0 : Float(marker.id)
                course.addChildNode(node)
                markers[marker.id] = node
            }
            markers[marker.id]?.position = SCNVector3(Float(marker.x) * Mountain.width, 0, z)
            // What has passed must not hide the rider from the camera.
            markers[marker.id]?.opacity = min(Mountain.clear(z), CGFloat(max(0, 1 - z / 1.5)))
            if marker.kicker && run.air == 0 && abs(marker.x - run.x) < 0.26 && z < 0 && z > -Mountain.ramp {
                let up = 1 + z / Mountain.ramp
                height = Mountain.lift(up)
                climb = 0.35 * up
            }
        }
        let flight = Float(run.air / Run.airTime)
        if run.air > 0 {
            height = Mountain.lift(1) * flight + Float(run.height) * 2.3
            climb = 0.35 * (2 * flight - 1)
        }
        let flip = run.spin > 0 ? Float(1 - run.spin) * 2 * .pi : 0
        let tuck = run.spin > 0 ? sin(.pi * Float(run.spin)) : 0
        rider.position = SCNVector3(x, height + 0.93, 0)
        rider.eulerAngles = SCNVector3(climb + flip, 0, run.over ? 1.35 : -lean * 0.42)
        body.eulerAngles.y = 0.75 - lean * 0.5
        // Crouch before the lip and after a landing, stretch in between.
        let soak = Float(max(0, 1 - run.landed / 0.45))
        let crouch = run.air > 0 ? 0 : max(climb / 0.35 * 0.6, soak * soak * (3 - 2 * soak) * 0.75)
        let reach = run.air > 0 ? min(1, (1 - flight) * 6) * min(1, flight * 5) : 0
        poses["RiderLeft"]?.blendFactor = CGFloat(max(0, -lean))
        poses["RiderRight"]?.blendFactor = CGFloat(max(0, lean))
        poses["RiderAir"]?.blendFactor = CGFloat(reach)
        poses["RiderTuck"]?.blendFactor = CGFloat(max(crouch, min(1, tuck * 1.5)))
        // The legs pull the board up, so the flip turns around the whole body.
        body.position.y = min(1, tuck * 1.5) * 0.2
        if run.over { rider.position.y = 0.4 }

        for (i, flake) in spray.enumerated() {
            let age = (moved * 0.11 + Float(i) / 70).truncatingRemainder(dividingBy: 1)
            let spread = noise(i * 3) - 0.5
            flake.isHidden = run.air > 0 || run.over
            flake.position = SCNVector3(
                x - lean * age * 1.5 + spread * (0.3 + age * 1.3),
                0.05 + height + sin(age * .pi) * (0.16 + 0.3 * abs(lean)) * (0.5 + noise(i)), 0.45 + age * 2.4)
            let scale = (0.35 + age) * (1 - age) * 2
            flake.scale = SCNVector3(scale, scale, scale)
        }
    }

    // MARK: Rider

    // Meters. The board lies along z, the rider travels towards -z and the
    // toes point to +x.
    private func dress() {
        func finish(_ clay: Clay, _ node: SCNNode, _ pivot: Vec, shine: CGFloat = 0) {
            let part = SCNNode(geometry: clay.geometry(shine > 0 ? .blinn : .lambert, pivot: pivot, shine: shine))
            node.addChildNode(part)
        }
        world.addChildNode(rider)
        rider.addChildNode(body)
        let feet = Vec(0, 0.85, 0)

        // The board: flat cross-sections along z, with raised tips.
        var board = Clay()
        let sections = 48
        board.skin((0...sections).map { k in
            let t = Float(k) / Float(sections) * 2 - 1
            let end = max(0, (abs(t) - 0.74) / 0.26)
            let half = (0.118 + 0.022 * t * t) * max(0.02, 1 - end * end * end * end).squareRoot()
            let rise = 0.03 + end * end * 0.12
            return (0..<16).map { i in
                let angle = Float(i) / 16 * 2 * .pi
                return Vec(half * max(-1, min(1, cos(angle) * 1.2)), rise + 0.009 * max(-1, min(1, sin(angle) * 1.6)), t * 0.79)
            }
        }, tips: (Vec(0, 0.15, -0.792), Vec(0, 0.15, 0.792))) { k, a in
            let t = Float(k) / Float(sections)
            if a > 8 { return k % 16 < 8 ? Vec(0.1, 0.62, 0.6) : Vec(0.92, 0.94, 0.95) }    // base
            if a == 0 || a == 8 { return Vec(0.5, 0.52, 0.55) }                            // steel edge
            return k % 24 > 20 ? Vec(0.9, 0.92, 0.92) : mix(Vec(0.06, 0.5, 0.5), Vec(0.09, 0.13, 0.25), t * 1.3)
        }
        finish(board, body, feet, shine: 0.5)

        // The rider was made in Blender, with a skeleton. Rider.usdz holds the
        // body and the riding loop, the other files one more pose each. Later
        // poses cover earlier ones by their blend factor.
        func open(_ name: String) -> (SCNNode, SCNNode, String) {
            guard let root = SCNScene(named: name + ".usdz")?.rootNode, let rig = Mountain.animated(root)
            else { fatalError(name + ".usdz is missing") }
            return (root, rig, rig.animationKeys[0])
        }
        let (model, rig, _) = open("Rider")
        for name in ["RiderLeft", "RiderRight", "RiderAir", "RiderTuck"] {
            let (_, source, key) = open(name)
            guard let player = source.animationPlayer(forKey: key) else { continue }
            player.blendFactor = 0
            rig.addAnimationPlayer(player, forKey: name)
            player.play()
            poses[name] = player
        }
        for node in model.childNodes { body.addChildNode(node) }
        body.enumerateChildNodes { node, _ in
            guard let material = node.geometry?.firstMaterial, node.skinner != nil else { return }
            let shine: CGFloat = material.name == "lens" ? 0.9 : material.name == "helmet" ? 0.3 : 0
            material.lightingModel = shine > 0 ? .blinn : .lambert
            material.specular.contents = UIColor(white: shine, alpha: 1)
            material.shininess = 0.35
        }
    }

    // The skeleton: the node that carries the file's animation.
    static func animated(_ root: SCNNode) -> SCNNode? {
        var found: SCNNode?
        root.enumerateChildNodes { node, stop in
            if !node.animationKeys.isEmpty {
                found = node
                stop.pointee = true
            }
        }
        return found
    }

    // MARK: Landscape

    // Things far away fade into the cold air.
    static func clear(_ z: Float) -> CGFloat { CGFloat(max(0, min(1, (z + 84) / 14))) }

    static func bank(_ x: Float) -> Float {
        let out = max(0, abs(x) - 8.5)
        return out * out / (out + 9) * 0.75
    }

    static func lift(_ t: Float) -> Float { 1.15 * t * t * (1.6 - 0.6 * t) }

    static func snow() -> SCNGeometry {
        var clay = Clay()
        let turn = 2 * Float.pi / tile
        func height(_ x: Float, _ z: Float) -> Float {
            let soft = sin(z * turn * 2 + x * 0.7) * sin(x * 0.9 + 1) + 0.6 * sin(z * turn * 5 - x * 1.3) * cos(x * 0.5)
            let rough = min(1, max(0.12, (abs(x) - 5) / 6))
            return bank(x) + soft * 0.28 * rough - 0.28 * rough
        }
        clay.field(columns: 61, rows: 31) { column, row in
            let s = Float(column) / 30 - 1, x = s * (12 + 24 * s * s), z = -Float(row)
            let hollow = height(x + 0.5, z) + height(x - 0.5, z) + height(x, z + 1) + height(x, z - 1) - 4 * height(x, z)
            let groomed = abs(x) < 8.6 && column % 2 == 0 ? Float(0.05) : 0
            return (Vec(x, height(x, z), z), mix(Vec(0.95, 0.97, 1), Vec(0.66, 0.78, 0.95), hollow * 1.4 + groomed * 2 + 0.1))
        }
        // Wind ripples and grains that catch the sun.
        let grain = relief(128, 0.42) { x, y in
            let u = Float(x) / 128, v = Float(y) / 128
            return cloud(u * 8, v * 8, 8, 1) * 2.4 + cloud(u * 16, v * 16, 16, 2) + cloud(u * 64, v * 64, 64, 3) * 0.55
        }
        // Normals from the height function keep the tile borders invisible.
        return clay.geometry(relief: grain, grain: Vec(0.22, 0, 0.4)) { p in
            Vec(height(p.x - 0.1, p.z) - height(p.x + 0.1, p.z), 0.2, height(p.x, p.z - 0.1) - height(p.x, p.z + 0.1))
        }
    }

    static func peaks() -> SCNGeometry {
        var clay = Clay()
        // Sharp ridges: folded noise, with finer folds on the high parts.
        func height(_ x: Float, _ t: Float) -> Float {
            var sum: Float = 0, size: Float = 1, rate: Float = 0.036, weight: Float = 1
            for octave in 0..<6 {
                let fold = 1 - abs(2 * cloud(x * rate + 71.3, t * 30 * rate + Float(octave) * 3, 512, octave + 5) - 1)
                let ridge = fold * fold * weight
                sum += ridge * size
                weight = min(1, ridge * 1.6 + 0.15)
                size *= 0.52
                rate *= 2.13
            }
            // The summits stand at chosen places, the folds shape their sides.
            var summit: Float = 0.2
            for (place, high, wide) in [(-58, 0.9, 30), (-31, 1, 24), (-10, 0.72, 17), (9, 1.06, 21), (33, 0.86, 25), (60, 1, 32)] as [(Float, Float, Float)] {
                summit = max(summit, high * (1 - abs(x - place) / wide))
            }
            return t * (summit * 21 + sum * 7.5) - 5
        }
        clay.field(columns: 231, rows: 46) { column, row in
            let x = (Float(column) - 115) * 0.62, t = Float(row) / 45
            let y = height(x, t), steep = abs(height(x + 0.5, t) - height(x - 0.5, t))
            let bare = max(0, min(1, (steep - 0.35) * 1.5 + cloud(x * 1.3 + 90, t * 40, 512, 3) - 0.35))
            let rock = mix(Vec(0.2, 0.23, 0.3), Vec(0.42, 0.4, 0.41), cloud(x * 2 + 90, y * 2 + 50, 512, 9))
            return (Vec(x, y, -64 - t * 26), mix(Vec(0.95, 0.97, 1), rock, bare))
        }
        let stone = relief(128, 1.5) { x, y in
            let u = Float(x) / 128, v = Float(y) / 128
            return cloud(u * 8, v * 8, 8, 4) * 2 + cloud(u * 20, v * 20, 20, 5) + cloud(u * 48, v * 48, 48, 6) * 0.5
        }
        return clay.geometry(relief: stone, grain: Vec(0.16, 0.05, 0.2))
    }

    // Behind everything: a deep blue that pales towards the horizon, and wisps.
    static func sky() -> UIImage? {
        picture(180, 360) { x, y in
            let u = Float(x) / 180, v = Float(y) / 360
            let blue = mix(Vec(0.13, 0.36, 0.72), Vec(0.66, 0.82, 0.97), (v * 2.4).squareRoot() * 1.1 - 0.12)
            let w = v * 14 + u * 2.2
            var mist = cloud(u * 2.5 + 3, w * 0.8, 64, 11) * 0.5 + cloud(u * 6 + w * 0.3, w * 1.9, 64, 12) * 0.28
            mist += cloud(u * 15 + w * 0.6, w * 4.2, 64, 13) * 0.15 + cloud(u * 34, w * 9, 128, 14) * 0.07
            return mix(blue, Vec(1, 1, 1), step(mist, 0.6, 0.28) * 0.85)
        }
    }

    // A fir: whorls of drooping boughs with snow on top.
    static func fir(_ kind: Int) -> SCNGeometry {
        var clay = Clay()
        clay.limb([(Vec(0, -0.3, 0), 0.17), (Vec(0, 1, 0), 0.13), (Vec(0, 3.2, 0), 0.04)], side: Vec(1, 0, 0), sides: 9) { _ in
            Vec(0.3, 0.2, 0.14)
        }
        let whorls = 9, tips = 11
        for k in 0..<whorls {
            let t = Float(k) / Float(whorls - 1), base = 0.6 + t * 2.75
            let reach = (1.25 - Float(kind) * 0.12) * (1 - t * 0.86), drop = 0.3 * (1 - t * 0.5)
            let green = mix(Vec(0.05, 0.22, 0.17), Vec(0.1, 0.36, 0.24), t)
            let peak = clay.add(Vec(0, base + 0.5 * (1 - t * 0.35), 0), mix(green, Vec(0.95, 0.98, 1), 0.55))
            let under = clay.add(Vec(0, base + 0.02, 0), green * 0.5)
            let first = Int32(clay.points.count), count = Int32(tips * 2)
            for i in 0..<(tips * 2) {
                let seed = kind * 1000 + k * 50 + i
                let far = (i % 2 == 0 ? 1 : 0.55) * reach * (0.82 + noise(seed) * 0.32)
                let angle = (Float(i) + Float(k) * 0.7) / Float(tips * 2) * -2 * .pi
                let white = noise(seed + 17) * 0.55
                let way = Vec(cos(angle), 0, sin(angle))
                _ = clay.add(way * far * 0.5 + Vec(0, base + 0.2, 0), mix(green, Vec(0.95, 0.98, 1), 0.25 + white))
                _ = clay.add(way * far + Vec(0, base - drop * (i % 2 == 0 ? 1 : 0.35), 0), mix(green, Vec(0.9, 0.95, 1), white * 0.7))
            }
            for i in 0..<count {
                let a = first + i * 2, b = first + (i + 1) % count * 2
                clay.triangles += [peak, a, b, a, a + 1, b, b, a + 1, b + 1, under, b + 1, a + 1]
            }
        }
        return clay.geometry()
    }

    static func kickerShape() -> SCNGeometry {
        var clay = Clay()
        let half: Float = 0.26 * width
        clay.field(columns: 13, rows: 15) { column, row in
            let side = Float(column) / 6 - 1, t = Float(row) / 14
            let edge = max(0, abs(side) - 0.8) / 0.2
            let y = lift(t) * (1 - edge * edge) + 0.03 * (1 - edge)
            let line = t > 0.9 ? Vec(0.16, 0.4, 0.9) : mix(Vec(0.9, 0.95, 1), Vec(0.6, 0.78, 0.98), t)
            return (Vec(side * half * (1 + edge * 0.15), y - 0.02, ramp * (1 - t)), line)
        }
        return clay.geometry()
    }

    static func pole() -> SCNGeometry {
        var clay = Clay()
        clay.limb([(Vec(0, -0.2, 0), 0.045), (Vec(0, 0.9, 0), 0.045), (Vec(0, 1.9, 0), 0.04)], side: Vec(1, 0, 0), sides: 8) { t in
            Int(t * 7) % 2 == 0 ? Vec(0.95, 0.24, 0.42) : Vec(1, 1, 1)
        }
        return clay.geometry()
    }
}

extension Float {
    func wrapped(_ size: Float) -> Float {
        let rest = truncatingRemainder(dividingBy: size)
        return rest < 0 ? rest + size : rest
    }
}
