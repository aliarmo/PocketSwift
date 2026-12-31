import SwiftUI

@main
struct MyApp: App {
    var body: some Scene {
        WindowGroup {
            ContentView()
        }
    }
}

struct ContentView: View {
    @Environment(\.colorScheme) private var scheme
    @State private var tab = 0

    var body: some View {
        TabView(selection: $tab) {
            TodayView(openSettings: { tab = 2 })
                .tabItem { Label("今日", systemImage: "drop.fill") }
                .tag(0)
            WeekView()
                .tabItem { Label("记录", systemImage: "chart.bar.fill") }
                .tag(1)
            SettingsView()
                .tabItem { Label("设置", systemImage: "gearshape.fill") }
                .tag(2)
        }
        .tint(Theme(scheme).accent)
    }
}

#Preview {
    ContentView()
}
