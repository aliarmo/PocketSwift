import Foundation
import SceneKit
import SwiftUI

@main
struct MeshApp: App {
    var body: some Scene { WindowGroup { MeshView() } }
}

struct MeshView: View {
    let scene = meshScene()
    var body: some View {
        VStack(spacing: 0) {
            Text("Mesh")
            SceneView(scene: scene, options: [.autoenablesDefaultLighting])
        }
    }
}

func meshScene() -> SCNScene {
    let scene = SCNScene()
    scene.background.contents = UIColor.black
    let camera = SCNNode()
    camera.camera = SCNCamera()
    camera.position = SCNVector3(0, 0, 5)
    scene.rootNode.addChildNode(camera)

    // Left: indexed triangles with normals and green vertex colors.
    let rgba = [[Float]](repeating: [0, 0.5, 0, 1], count: 4).flatMap { $0 }
    let colors = SCNGeometrySource(
        data: rgba.withUnsafeBufferPointer { Data(buffer: $0) }, semantic: .color, vectorCount: 4,
        usesFloatComponents: true, componentsPerVector: 4, bytesPerComponent: 4, dataOffset: 0,
        dataStride: 16)
    let left = SCNGeometry(
        sources: [
            SCNGeometrySource(vertices: [
                SCNVector3(-1, -1, 0), SCNVector3(0, -1, 0), SCNVector3(0, 1, 0), SCNVector3(-1, 1, 0),
            ]),
            SCNGeometrySource(normals: [SCNVector3](repeating: SCNVector3(0, 0, 1), count: 4)),
            colors,
        ],
        elements: [SCNGeometryElement(indices: [Int32(0), 1, 2, 0, 2, 3], primitiveType: .triangles)])
    left.firstMaterial?.diffuse.contents = UIColor.white
    left.firstMaterial?.lightingModel = .constant
    scene.rootNode.addChildNode(SCNNode(geometry: left))

    // Right: a triangle strip without normals, lit by the default light.
    let right = SCNGeometry(
        sources: [
            SCNGeometrySource(vertices: [
                SCNVector3(0, -1, 0), SCNVector3(1, -1, 0), SCNVector3(0, 1, 0), SCNVector3(1, 1, 0),
            ])
        ],
        elements: [SCNGeometryElement(indices: [UInt16(0), 1, 2, 3], primitiveType: .triangleStrip)])
    right.firstMaterial?.diffuse.contents = UIColor.red
    right.firstMaterial?.lightingModel = .lambert
    scene.rootNode.addChildNode(SCNNode(geometry: right))
    return scene
}
