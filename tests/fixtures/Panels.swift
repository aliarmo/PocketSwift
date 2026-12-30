import SwiftUI

@main
struct PanelTest: App {
    var body: some Scene { WindowGroup { Panels() } }
}

struct Panels: View {
    @State private var active = false

    var body: some View {
        VStack(spacing: 0) {
            (active ? Color.green : Color.red).onTapGesture { active.toggle() }
            Color.blue
        }
    }
}
