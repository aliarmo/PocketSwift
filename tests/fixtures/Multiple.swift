import SwiftUI

@main
struct PreviewSample: App {
    var body: some Scene {
        WindowGroup { Text("Application entry") }
    }
}

private struct SecretCard: View {
    let name: String
    var body: some View { Text("Welcome, " + name) }
}

#Preview("Profile") {
    SecretCard(name: "雨")
}

// #Preview("Ignored") { Text("@main") }
#Preview("Counter") {
    @Previewable @State var clicks = 0
    Button("Count \(clicks)") { clicks += 1 }
}
