import SwiftUI

struct ContentView: View {
    let person: String
    @State private var taps = 0

    var body: some View {
        VStack {
            Image(systemName: "globe").imageScale(.large).foregroundStyle(.tint)
            Text(greeting(person))
            Button("Taps · \(taps)") { taps += 1 }
        }
        .padding()
    }
}

#Preview("Greeting }") {
    // The body contains a closing brace in a comment }.
    ContentView(person: "Taylor")
}

private func greeting(_ name: String) -> String {
    "Hello, \(name)!"
}
