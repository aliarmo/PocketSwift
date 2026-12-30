import SwiftUI

@main
struct QueueApp: App {
    var body: some Scene { WindowGroup { ReadingList() } }
}

struct ReadingList: View {
    @State private var query = ""
    @State private var order = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]
    @State private var titles = [
        "A Room of One’s Own", "Invisible Cities", "The Waves", "The Little Prince",
        "Walden", "Middlemarch", "The Odyssey", "The Tempest", "Emma", "The Trial",
        "Dubliners", "The Time Machine"
    ]

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            Text("LIBRARY   /   \(order.count) BOOKS").font(.caption).bold().foregroundStyle(.teal)
            Text("Reading list").font(.largeTitle).bold()
            HStack {
                TextField("New book", text: $query)
                Button("Add") {
                    titles.append(query)
                    order.insert(titles.count, at: 0)
                    query = ""
                }.buttonStyle(.borderedProminent).disabled(query.isEmpty)
            }
            HStack {
                Text(query.isEmpty ? "Reading queue" : "Adding: \(query)").lineLimit(1)
                Spacer()
                Button("Reverse") { order.reverse() }
            }
            Divider()
            ScrollView {
                VStack(alignment: .leading, spacing: 18) {
                    ForEach(order, id: \.self) { number in
                        BookRow(title: titles[number-1])
                    }
                }
            }
        }.padding(24)
    }
}

struct BookRow: View {
    let title: String
    @State private var finished = false

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Toggle(title, isOn: $finished)
            Text(finished ? "Finished" : "To read")
                .font(.caption).bold().foregroundStyle(finished ? .teal : .secondary)
            Divider()
        }
    }
}
