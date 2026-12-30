import SwiftUI

@main
struct Library: App {
    var body: some Scene { WindowGroup { Home() } }
}
struct Home: View {
    @State var choice = 0
    @State var show = false
    var body: some View {
        NavigationStack {
            List {
                Picker("Category", selection: $choice) {
                    Text("Fiction").tag(0)
                    Text("Travel").tag(1)
                }
                NavigationLink("See books") {
                    Text(choice == 0 ? "Novels" : "Guides")
                }
                Button("More") { show = true }
            }
            .navigationTitle("Explore")
            .sheet(isPresented: $show) { Text("About the library") }
        }.padding()
    }
}
