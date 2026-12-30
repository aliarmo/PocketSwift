import SwiftUI

@main
struct SwatchesApp: App {
    var body: some Scene { WindowGroup { Swatches() } }
}

struct Swatches: View {
    @AppStorage("saved.finish") private var saved = 0
    @State private var page = 0
    @Environment(\.colorScheme) private var scheme

    let names = ["Apricot", "Tidepool", "Blue hour", "Fig", "Meadow", "Cherry"]
    let colors = [
        Color(red: 0.95, green: 0.38, blue: 0.14),
        Color(red: 0.05, green: 0.53, blue: 0.60),
        Color(red: 0.29, green: 0.37, blue: 0.88),
        Color(red: 0.47, green: 0.20, blue: 0.56),
        Color(red: 0.14, green: 0.49, blue: 0.27),
        Color(red: 0.84, green: 0.16, blue: 0.33),
    ]

    func wash(_ i: Int) -> LinearGradient {
        LinearGradient(
            colors: [colors[i].opacity(0.72), colors[i]],
            startPoint: .topLeading, endPoint: .bottomTrailing)
    }

    var body: some View {
        TabView(selection: $page) {
            VStack(alignment: .leading, spacing: 16) {
                Text("Color studies").font(.largeTitle).bold()
                Text(scheme == .dark ? "NIGHT EDITION" : "DAY EDITION")
                    .font(.caption).foregroundStyle(.secondary)
                Text("Tap a swatch to save it.").font(.subheadline)
                ScrollView {
                    LazyVGrid(columns: [GridItem(.adaptive(minimum: 138), spacing: 12)], spacing: 12) {
                        ForEach(0..<names.count, id: \.self) { i in
                            Button {
                                saved = i
                            } label: {
                                VStack(alignment: .leading, spacing: 12) {
                                    Text("0\(i + 1)").font(.caption).bold()
                                    Spacer()
                                    HStack {
                                        Text(names[i]).bold()
                                        Spacer()
                                        if saved == i { Image(systemName: "heart.fill") }
                                    }
                                }
                                .padding(16).frame(maxWidth: .infinity).frame(height: 138)
                                .foregroundStyle(.white).background(wash(i)).cornerRadius(21)
                            }.buttonStyle(.plain)
                        }
                    }
                }
                Text("Saved · " + names[saved]).bold()
            }
            .padding(.horizontal, 20).padding(.vertical, 14)
            .tabItem { Label("Palette", systemImage: "square.grid.2x2") }
            .tag(0)

            VStack(alignment: .leading, spacing: 16) {
                Text("Favorite").font(.largeTitle).bold()
                wash(saved).cornerRadius(26)
                Text(names[saved]).font(.title).bold()
                Text("Stored on this device.").foregroundStyle(.secondary)
                Button("Browse colors") { page = 0 }.buttonStyle(.bordered)
            }.padding(22)
                .tabItem { Label("Saved", systemImage: "heart.fill") }
                .tag(1)
        }.tint(.indigo)
    }
}
