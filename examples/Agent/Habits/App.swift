import SwiftUI

@main
struct MyApp: App {
    @State private var store = HabitStore()

    var body: some Scene {
        WindowGroup {
            ContentView()
                .environment(store)
        }
    }
}

struct ContentView: View {
    @Environment(HabitStore.self) private var store

    var body: some View {
        TabView {
            TodayView()
                .tabItem { Label("今日", systemImage: "checkmark.circle.fill") }
            CalendarView()
                .tabItem { Label("日历", systemImage: "calendar") }
            StatsView()
                .tabItem { Label("统计", systemImage: "chart.bar.fill") }
        }
        .tint(Theme.jade)
        .fontDesign(.rounded)
        .task {
            // 跨过零点后自动切换到新的一天
            while !Task.isCancelled {
                store.refreshToday()
                try? await Task.sleep(nanoseconds: 20_000_000_000)
            }
        }
    }
}
