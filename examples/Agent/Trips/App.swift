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
    @StateObject private var store = TripStore()
    @AppStorage("trips.v1") private var savedTrips = ""

    var body: some View {
        TripListView()
            .environmentObject(store)
            .environment(\.locale, Locale(identifier: "zh_CN"))
            .tint(Palette.accent)
            .onAppear {
                store.load(from: savedTrips)
            }
            .onChange(of: store.trips) { _, _ in
                if let json = store.encoded() {
                    savedTrips = json
                }
            }
    }
}

#Preview {
    ContentView()
}
