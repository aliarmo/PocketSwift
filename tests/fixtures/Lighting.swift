import Foundation
import SceneKit
import SwiftUI

@main
struct LightingApp: App {
    var body: some Scene { WindowGroup { LightingView() } }
}

struct LightingView: View {
    let scene = lightingScene()
    var body: some View {
        VStack(spacing: 0) {
            Text("Lighting")
            SceneView(scene: scene, options: [])
        }
    }
}

func picture(_ text: String) -> UIImage? { Data(base64Encoded: text).flatMap { UIImage(data: $0) } }

// A flat rectangle facing the camera, or the sky when it lies on the ground.
func card(_ width: Float, _ height: Float, flat: Bool = false) -> SCNGeometry {
    let corners: [(Float, Float)] = [(-1, -1), (1, -1), (1, 1), (-1, 1)]
    let shape = SCNGeometry(
        sources: [
            SCNGeometrySource(vertices: corners.map {
                flat ? SCNVector3($0.0 * width / 2, 0, -$0.1 * height / 2) : SCNVector3($0.0 * width / 2, $0.1 * height / 2, 0)
            }),
            SCNGeometrySource(normals: corners.map { _ in flat ? SCNVector3(0, 1, 0) : SCNVector3(0, 0, 1) }),
            SCNGeometrySource(textureCoordinates: corners.map {
                CGPoint(x: Double($0.0) / 2 + 0.5, y: 0.5 - Double($0.1) / 2)
            }),
        ],
        elements: [SCNGeometryElement(indices: [Int32(0), 1, 2, 0, 2, 3], primitiveType: .triangles)])
    shape.firstMaterial?.lightingModel = .lambert
    return shape
}

func lightingScene() -> SCNScene {
    let scene = SCNScene()
    scene.background.contents = UIColor.black
    scene.fogStartDistance = 12
    scene.fogEndDistance = 22
    scene.fogDensityExponent = 1
    scene.fogColor = UIColor(red: 0.2, green: 0.4, blue: 0.8, alpha: 1)
    // The camera looks down through a turned parent.
    let boom = SCNNode()
    boom.eulerAngles.x = -0.5
    let camera = SCNNode()
    camera.camera = SCNCamera()
    camera.position = SCNVector3(0, 0, 10)
    boom.addChildNode(camera)
    scene.rootNode.addChildNode(boom)

    let sun = SCNNode()
    sun.light = SCNLight()
    sun.light?.type = .directional
    sun.light?.castsShadow = true
    sun.light?.shadowColor = UIColor(white: 0, alpha: 0.75)
    sun.light?.shadowRadius = 2
    sun.light?.shadowMapSize = CGSize(width: 2048, height: 2048)
    sun.light?.automaticallyAdjustsShadowProjection = false
    sun.light?.orthographicScale = 6
    sun.light?.zNear = 1
    sun.light?.zFar = 30
    sun.position = SCNVector3(5, 10, 5)
    sun.eulerAngles = SCNVector3(-0.96, 0.785, 0)
    scene.rootNode.addChildNode(sun)
    let glow = SCNNode()
    glow.light = SCNLight()
    glow.light?.type = .ambient
    glow.light?.intensity = 250
    scene.rootNode.addChildNode(glow)

    let floor = SCNNode(geometry: card(40, 30, flat: true))
    floor.position.y = -2
    scene.rootNode.addChildNode(floor)

    let tile = card(2, 2)
    tile.firstMaterial?.diffuse.contents = picture("iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAIUlEQVR4nGM4oaEBRxoLbOCIgYoSGjYn4OjOCQ04oqIEAOVsUUHr6uezAAAAAElFTkSuQmCC")
    let tileNode = SCNNode(geometry: tile)
    tileNode.position = SCNVector3(-1.2, 0, 0)
    scene.rootNode.addChildNode(tileNode)

    let bumps = card(2, 2)
    bumps.firstMaterial?.normal.contents = picture("iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAFElEQVR4nGO41XALjpCYtxiGlgQADMGNAdj5QywAAAAASUVORK5CYII=")
    let bumpsNode = SCNNode(geometry: bumps)
    bumpsNode.position = SCNVector3(1.2, 0, 0)
    bumpsNode.castsShadow = false
    scene.rootNode.addChildNode(bumpsNode)
    return scene
}
