import SwiftUI

@main
struct ToolbarTest: App {
    var body: some Scene { WindowGroup { Board() } }
}

struct Board: View {
    @State private var count = 0
    @State private var reset = false
    @State private var clear = false
    @State private var kept = false

    var body: some View {
        NavigationStack {
            VStack(spacing: 18) {
                Text("Count \(count)").font(.title).bold()
                (count == 0 ? Color.red : count < 3 ? Color.green : Color.blue).frame(height: 144)
                NavigationLink("Details") { Detail() }
                Button("Clear") { clear = true }
                if kept { Text("Kept") }
            }
            .padding(20)
            .navigationTitle("Samples")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    Button("Add") { count += 1 }
                }
                ToolbarItem(placement: .topBarTrailing) {
                    Menu("Actions") {
                        Button("Unavailable") { count = -1 }.disabled(true)
                        Button("Add two") { count += 2 }
                        Menu("More") {
                            Button("Add five") { count += 5 }
                        }
                        Divider()
                        Button("Reset", role: .destructive) { reset = true }
                    }
                }
                ToolbarItemGroup(placement: .bottomBar) {
                    Button("Undo") { count -= 1 }.disabled(count == 0)
                    Spacer()
                    Menu {
                        Button("Triple") { count *= 3 }
                    } label: {
                        Text("Scale")
                    }
                }
            }
            .confirmationDialog("Reset count?", isPresented: $reset, titleVisibility: .visible,
                                presenting: Optional(count)) { current in
                Button("Remove \(current)", role: .destructive) { count = 0 }
            } message: { _ in
                Text("This cannot be undone.")
            }
            .confirmationDialog("Clear?", isPresented: $clear, titleVisibility: .hidden) {
                Button("Keep", role: .cancel) { kept = true }
                Button("Remove all", role: .destructive) { count = 0 }
            }
        }
    }
}

struct Detail: View {
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        Text("Second page")
            .navigationTitle("Details")
            .navigationBarTitleDisplayMode(.large)
            .navigationBarBackButtonHidden()
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") { dismiss() }
                }
            }
    }
}
