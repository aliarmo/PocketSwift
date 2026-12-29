import SwiftUI

@main
struct KitApp: App {
    var body: some Scene { WindowGroup { Checklist() } }
}

struct Checklist: View {
    @State private var keys = true
    @State private var wallet = false
    @State private var phone = false

    var body: some View {
        VStack(alignment: .leading, spacing: 24) {
            Text("Out the door").font(.largeTitle).bold()
            Text(keys && wallet && phone ? "All set!" : "Before you leave…")
                .font(.title2).foregroundStyle(.indigo)
            Divider()
            Toggle("House keys", isOn: $keys)
            Toggle("Wallet", isOn: $wallet)
            Toggle("Phone", isOn: $phone)
            Spacer()
            Button("Clear checklist") {
                keys = false
                wallet = false
                phone = false
            }.frame(maxWidth: .infinity).padding().background(.indigo)
                .foregroundStyle(.white).cornerRadius(16)
        }.padding(24)
    }
}
