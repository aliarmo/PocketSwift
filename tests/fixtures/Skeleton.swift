import SceneKit
import SwiftUI

@main
struct SkeletonApp: App {
    var body: some Scene { WindowGroup { SkeletonView() } }
}

// Three bars of two bones, and a fourth one posed in code. Bend.usdz bends to
// the left in its first second and stays so for another. Left.usdz holds the
// bar to the right and has no mesh.
struct SkeletonView: View {
    @State private var bars = Bars()
    @State private var count = 0
    private let clock = Timer.publish(every: 1.0 / 60, on: .main, in: .common).autoconnect()
    var body: some View {
        VStack(spacing: 0) {
            Text(bars.summary)
            SceneView(scene: bars.scene).frame(width: 400, height: 200)
            Text("\(count)")
            Spacer()
        }
        // The animations must go on while the scene changes on every frame.
        .onReceive(clock) { _ in
            count += 1
            bars.marker.position.y = Float(count % 2)
        }
    }
}

final class Bars {
    let scene = SCNScene()
    let marker = SCNNode()
    var summary = ""

    init() {
        let model = SCNScene(named: "Bend.usdz")!.rootNode.childNode(withName: "Arm", recursively: true)!
        func rig(_ node: SCNNode) -> SCNNode { node.childNode(withName: "Rig", recursively: true)! }
        let key = rig(model).animationKeys[0]
        let bars = [model, model.clone(), model.clone(), model.clone()]
        for (i, bar) in bars.enumerated() {
            bar.position = SCNVector3(Float(i) * 3 - 4.5, -1, 0)
            scene.rootNode.addChildNode(bar)
        }
        // Not moving.
        let still = rig(bars[1]).animationPlayer(forKey: key)!
        still.speed = 0
        // Another file's animation on top of the first.
        let other = SCNScene(named: "Left.usdz")!
        let player = rig(other.rootNode).animationPlayer(forKey: key)!
        rig(bars[2]).addAnimationPlayer(player, forKey: "other")
        player.play()
        // A bone turned in code.
        rig(bars[3]).removeAllAnimations()
        bars[3].childNode(withName: "Tip", recursively: true)!.eulerAngles.z = -.pi / 2
        let skinner = bars[3].childNode(withName: "Bar", recursively: true)!.skinner!
        summary = "\(key) \(rig(bars[2]).animationKeys.count) \(rig(bars[3]).animationKeys.count) "
            + skinner.bones.map { $0.name ?? "-" }.joined(separator: " ")
            + (skinner.bones[1] === bars[3].childNode(withName: "Tip", recursively: true) ? " own" : " shared")

        scene.background.contents = UIColor.black
        scene.rootNode.enumerateChildNodes { node, _ in node.geometry?.firstMaterial?.lightingModel = .constant }
        scene.rootNode.addChildNode(marker)
        let camera = SCNNode()
        camera.camera = SCNCamera()
        camera.camera?.fieldOfView = 40
        camera.position = SCNVector3(0, 0, 8.25)
        scene.rootNode.addChildNode(camera)
    }
}
