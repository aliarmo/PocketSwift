import SwiftUI

@main
struct UnicodeInputTest: App {
    var body: some Scene { WindowGroup { InputView() } }
}

struct InputView: View {
    @State private var text = ""
    var body: some View {
        VStack(spacing: 0) {
            TextField("Name", text: $text).padding().frame(height: 72)
            text == "小雨 🌿" ? Color.green : Color.red
        }
    }
}
