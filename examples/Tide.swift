import SwiftUI

@main
struct TideApp: App {
    var body: some Scene { WindowGroup { Today() } }
}

struct Today: View {
    @State private var cups = 3
    @State private var goal = 8

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            HStack {
                Text("Tide").font(.largeTitle).bold()
                Spacer()
                Text("TODAY").font(.caption).bold().foregroundStyle(.secondary)
            }
            Spacer()
            VStack(alignment: .leading, spacing: 14) {
                Text("WATER INTAKE").font(.caption).bold()
                Text("\(cups * 250) ml").font(.system(size: 50, weight: .bold))
                HStack(spacing: 5) {
                    ForEach(0..<goal, id: \.self) { index in
                        Text("").frame(height: 54).frame(maxWidth: .infinity)
                            .background(.white).cornerRadius(9)
                            .opacity(index < cups ? 1 : 0.22)
                    }
                }
                Text(cups >= goal ? "Goal reached!" : "\(goal - cups) glasses to go")
                    .font(.subheadline)
            }
            .padding(22).frame(maxWidth: .infinity)
            .foregroundStyle(.white).background(.blue).cornerRadius(26)
            HStack {
                Text("Daily goal").bold()
                Spacer()
                Button("−") { goal = max(4, goal - 1) }.padding(8)
                Text("\(goal)").bold()
                Button("+") { goal = min(12, goal + 1) }.padding(8)
            }.padding(12)
            Divider()
            HStack {
                Text("Glasses today")
                Spacer()
                Text("\(cups) / \(goal)").bold()
            }.padding(12)
            Spacer()
            Button {
                cups += 1
            } label: {
                Text("+   Add 250 ml").bold().padding().frame(maxWidth: .infinity)
                    .foregroundStyle(.white).background(.black).cornerRadius(18)
            }
            Button("Undo last glass") { cups = max(0, cups - 1) }
                .frame(maxWidth: .infinity).disabled(cups == 0)
        }.padding(22)
    }
}
