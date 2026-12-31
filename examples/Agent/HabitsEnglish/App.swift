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
                .tabItem { Label("Today", systemImage: "checkmark.circle.fill") }
            CalendarView()
                .tabItem { Label("Calendar", systemImage: "calendar") }
            StatsView()
                .tabItem { Label("Stats", systemImage: "chart.bar.fill") }
        }
        .tint(Theme.jade)
        .fontDesign(.rounded)
        .task {
            // Move to the new day after midnight
            while !Task.isCancelled {
                store.refreshToday()
                try? await Task.sleep(nanoseconds: 20_000_000_000)
            }
        }
    }
}
