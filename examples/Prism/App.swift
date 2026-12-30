import SwiftUI

@main
struct PrismApp: App {
    var body: some Scene { WindowGroup { Studio() } }
}

struct Studio: View {
    @State private var alternate = false
    @State private var spinning = true

    var heading: some View {
        HStack {
            Text("Prism").font(.largeTitle).bold()
            Spacer()
            Text("STUDIO   /   01").font(.caption).bold().foregroundStyle(.secondary)
        }
    }

    var panel: some View {
        VStack(alignment: .leading, spacing: 18) {
            Text(alternate ? "01   /   Cobalt" : "02   /   Ember").font(.title2).bold()
            HStack {
                Button("Switch finish") { alternate.toggle() }.buttonStyle(.bordered)
                Spacer()
                Toggle("Rotate", isOn: $spinning).frame(width: 127)
            }
            #if canImport(UIKit)
                Text("SceneKit   ·   Metal   ·   Auto Layout").font(.caption)
            #else
                Text("SceneKit   ·   WebGL 2   ·   Rust").font(.caption)
            #endif
        }
    }

    var sculpture: some View {
        Sculpture(alternate: alternate, spinning: spinning)
            .background(.black).cornerRadius(28)
    }

    var body: some View {
        GeometryReader { space in
            if space.size.width > space.size.height {
                HStack(spacing: 24) {
                    sculpture
                    VStack(alignment: .leading, spacing: 20) {
                        heading
                        panel
                    }.frame(width: 278)
                }.padding(16)
            } else {
                VStack(alignment: .leading, spacing: 18) {
                    heading
                    sculpture
                    panel
                }.padding(22)
            }
        }
    }
}
