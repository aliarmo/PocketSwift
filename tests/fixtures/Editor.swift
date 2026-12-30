import SwiftUI

@main
struct EditorTest: App {
    var body: some Scene { WindowGroup { ProfileForm() } }
}

final class Account: ObservableObject {
    @Published var name = ""
    @Published var level = 1
}

struct ProfileForm: View {
    @StateObject private var first = Account()
    @StateObject private var second = Account()
    @State private var primary = true

    var body: some View {
        VStack {
            Editor(model: primary ? first : second)
            Button("Swap account") { primary.toggle() }
            Summary().environmentObject(primary ? first : second)
            GeometryReader { geo in
                Text("Insets · \(Int(geo.safeAreaInsets.top)) · \(Int(geo.safeAreaInsets.trailing))")
            }
        }
    }
}

struct Summary: View {
    @EnvironmentObject private var account: Account

    var body: some View {
        Text("Member · \(account.name) · \(account.level)")
    }
}

struct Editor: View {
    @ObservedObject var model: Account
    enum Field: Hashable { case name, bio }
    @FocusState private var focused: Field?
    @State private var bio = ""

    var body: some View {
        VStack {
            TextField("Name", text: $model.name)
                .focused($focused, equals: .name)
                .onSubmit { focused = .bio }
            TextField("Bio", text: $bio)
                .focused($focused, equals: .bio)
                .onSubmit { focused = nil }
            Button("Edit name") { focused = .name }
            DisclosureGroup("Settings") {
                Stepper("Level \(model.level)", value: $model.level, in: 1...2)
            }
        }.onAppear { focused = .name }
    }
}
