import Metal
import SceneKit
import SwiftUI
import UIKit

struct Sculpture: View {
    let alternate: Bool
    let spinning: Bool
    var body: some View {
        VStack(spacing: 0) {
            GeometryReader { space in
                SculptureView(
                    alternate: alternate, spinning: spinning,
                    wide: space.size.width > space.size.height
                )
                .frame(width: space.size.width, height: space.size.height)
            }
            Rectangle().fill(.white).frame(height: 46)
                .colorEffect(ShaderLibrary.finish(.float(alternate ? 1 : 0)))
        }
    }
}

struct SculptureView: UIViewRepresentable {
    let alternate: Bool
    let spinning: Bool

    let wide: Bool
    func makeUIView(context: Context) -> SCNView {
        let view = SCNView(frame: .zero)
        view.backgroundColor = .black
        view.autoenablesDefaultLighting = true
        view.allowsCameraControl = true
        view.antialiasingMode = .multisampling4X
        let scene = SCNScene()
        view.scene = scene
        let camera = SCNNode()
        camera.camera = SCNCamera()
        camera.name = "camera"
        camera.position = SCNVector3(0, 0, 4.5)
        scene.rootNode.addChildNode(camera)
        let sculpture = SCNNode()
        sculpture.name = "sculpture"
        sculpture.eulerAngles.x = 0.48
        for i in 0..<9 {
            let ring = SCNTorus(ringRadius: 1.54, pipeRadius: 0.078)
            ring.ringSegmentCount = 96
            ring.pipeSegmentCount = 16
            let node = SCNNode(geometry: ring)
            node.eulerAngles.z = Float(i) * .pi / 9
            sculpture.addChildNode(node)
        }
        scene.rootNode.addChildNode(sculpture)
        let caption = UILabel()
        caption.font = .monospacedSystemFont(ofSize: 11, weight: .bold)
        caption.textColor = .white
        caption.text = "DRAG TO ORBIT"
        caption.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(caption)
        NSLayoutConstraint.activate([
            caption.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            caption.topAnchor.constraint(equalTo: view.topAnchor, constant: 26),
        ])
        return view
    }
    func updateUIView(_ view: SCNView, context: Context) {
        let camera = view.scene?.rootNode.childNode(withName: "camera", recursively: false)
        camera?.camera?.projectionDirection = wide ? .vertical : .horizontal
        guard let sculpture = view.scene?.rootNode.childNode(withName: "sculpture", recursively: false)
        else { return }
        for (i, node) in sculpture.childNodes.enumerated() {
            let hue = (alternate ? 0.51 : 0.02) + Double(i) * 0.014
            node.geometry?.firstMaterial?.diffuse.contents = UIColor(
                hue: hue, saturation: 0.86, brightness: 1, alpha: 1)
            node.geometry?.firstMaterial?.specular.contents = UIColor.white
        }
        if spinning && !sculpture.hasActions {
            let rotation = SCNAction.rotateBy(x: 0, y: .pi * 2, z: 0, duration: 12)
            sculpture.runAction(.repeatForever(rotation))
        } else if !spinning {
            sculpture.removeAllActions()
            // Both previews can return to this pose even when their clocks started apart.
            sculpture.eulerAngles = SCNVector3(0.48, 0, 0)
        }
    }
}
