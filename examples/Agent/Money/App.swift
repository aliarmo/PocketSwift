import SwiftUI
import SwiftData

@main
struct MyApp: App {
    var body: some Scene {
        WindowGroup {
            ContentView()
        }
        .modelContainer(for: Entry.self)
    }
}

struct ContentView: View {
    @State private var month = Month.start(of: Date())

    var body: some View {
        TabView {
            EntriesView(month: $month)
                .tabItem { Label("明细", systemImage: "list.bullet") }
            SummaryView(month: $month)
                .tabItem { Label("汇总", systemImage: "chart.pie.fill") }
            StatsView(month: $month)
                .tabItem { Label("统计", systemImage: "chart.bar.fill") }
        }
        .tint(Theme.accent)
    }
}
