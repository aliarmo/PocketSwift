import Foundation
import SceneKit
import SwiftUI

@main
struct ModelApp: App {
    var body: some Scene { WindowGroup { ModelView() } }
}

struct ModelView: View {
    let scene = modelScene()
    var body: some View {
        VStack(spacing: 0) {
            Text(outline(scene.rootNode))
            SceneView(scene: scene).frame(width: 400, height: 300)
            Spacer()
        }
    }
}

func outline(_ root: SCNNode) -> String {
    var names = [String]()
    root.enumerateChildNodes { node, _ in names.append(node.name ?? "-") }
    return names.joined(separator: " ")
}

func modelScene() -> SCNScene {
    let scene = SCNScene(named: "Shapes.usdz")!
    // The same file by address, and a copy of one of its nodes.
    let url = Bundle.main.url(forResource: "Shapes", withExtension: "usdz")!
    let second = try! SCNScene(url: url).rootNode.childNode(withName: "Halves", recursively: true)!.clone()
    second.name = "second"
    second.scale = SCNVector3(0.5, 0.5, 0.5)
    second.position = SCNVector3(0, -1.6, 0)
    scene.rootNode.addChildNode(second)
    scene.background.contents = UIColor.black
    let camera = SCNNode()
    camera.name = "camera"
    camera.camera = SCNCamera()
    camera.position = SCNVector3(0, 0, 6)
    scene.rootNode.addChildNode(camera)
    let sun = SCNNode()
    sun.name = "sun"
    sun.light = SCNLight()
    sun.light?.type = .directional
    scene.rootNode.addChildNode(sun)
    return scene
}
