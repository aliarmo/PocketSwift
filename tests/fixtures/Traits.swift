import SwiftUI
import UIKit

@main
struct DisplayApp: App {
    var body: some Scene { WindowGroup { Readout() } }
}

private struct Readout: View {
    @State private var count = 0
    @Environment(\.horizontalSizeClass) private var width
    @Environment(\.verticalSizeClass) private var height
    @Environment(\.displayScale) private var density
    @Environment(\.pixelLength) private var pixel

    var body: some View {
        let screen = UIScreen.main
        let device = UIDevice.current
        let pad = device.userInterfaceIdiom == .pad
        let compact = screen.traitCollection.horizontalSizeClass == .compact
        VStack {
            Text(width == .compact ? "Compact width" : "Regular width")
            Text(height == .compact ? "Compact height" : "Regular height")
            Text(compact ? "Narrow" : "Wide")
            Text(pad ? "Tablet" : "Handset")
            Text("Scale \(Int(density)) / \(Int(screen.scale)) / \(Int(1 / pixel))")
            Text("\(Int(screen.bounds.width)) × \(Int(screen.bounds.height))")
            Text("Direction \(device.orientation.rawValue)")
            GeometryReader { geo in
                Text("Safe \(Int(geo.safeAreaInsets.top)) / \(Int(geo.safeAreaInsets.bottom))")
            }
            Button("Count \(count)") { count += 1 }
        }
    }
}
