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
    @AppStorage("library.json") private var savedLibrary = ""
    @StateObject private var library = Library()
    @State private var tab = 0

    var body: some View {
        TabView(selection: $tab) {
            ShelfView()
                .tabItem { Label("书架", systemImage: "books.vertical") }
                .tag(0)
            NotesView()
                .tabItem { Label("摘录", systemImage: "text.quote") }
                .tag(1)
            SearchView()
                .tabItem { Label("搜索", systemImage: "magnifyingglass") }
                .tag(2)
        }
        .tint(Theme.accent)
        .environmentObject(library)
        .onAppear { library.load(from: savedLibrary) }
        .onChange(of: library.books) { _, _ in
            if let json = library.encoded() {
                savedLibrary = json
            }
        }
    }
}
