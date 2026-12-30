import SwiftUI

actor Ledger {
    private var count = 0
    func next() -> Int {
        count += 1
        return count
    }
}

@main
struct AsyncApp: App {
    var body: some Scene { WindowGroup { AsyncPanel() } }
}

struct AsyncPanel: View {
    @State private var version = 1
    @State private var visible = true
    @State private var result = "Waiting"
    @State private var cancellations = 0
    @State private var counter = 0
    @State private var ledger = Ledger()

    var body: some View {
        VStack(spacing: 16) {
            if visible {
                Text("Request \(version)")
                    .task(id: version) {
                        let snapshot = version
                        result = "Loading \(snapshot)"
                        do {
                            try await Task.sleep(for: .milliseconds(snapshot == 2 ? 90 : 640))
                            try Task.checkCancellation()
                            result = "Loaded \(snapshot)"
                        } catch is CancellationError {
                            cancellations += 1
                        } catch { result = "Error" }
                    }
            }
            Text(result)
            Text("Cancelled \(cancellations)")
            Text("Count \(counter)")
            Button("Next") { version += 1 }
            Button(visible ? "Hide" : "Show") { visible.toggle() }
            Button("Run task") {
                Task {
                    let value = await ledger.next()
                    await Task.yield()
                    try? await Task.sleep(nanoseconds: 30_000_000)
                    await MainActor.run { counter = value }
                }
            }
        }
    }
}
