import Foundation
import SwiftUI

@main
struct DaybookApp: App {
    var body: some Scene { WindowGroup { Journal() } }
}

struct Entry: Identifiable, Codable, Equatable {
    let id: UUID
    var title: String
    let created: Date

    init(_ title: String) {
        self.id = UUID()
        self.title = title
        self.created = Date()
    }
}

struct Journal: View {
    @AppStorage("daybook.entries") private var archive = ""
    @State private var notes: [Entry] = []
    @State private var path: [UUID] = []
    @State private var adding = false
    @State private var restored = false
    @State private var search = ""

    var filtered: [Entry] {
        notes.filter { search.isEmpty || $0.title.lowercased().contains(search.lowercased()) }
    }

    var body: some View {
        NavigationStack(path: $path) {
            VStack(alignment: .leading, spacing: 18) {
                HStack {
                    Text("Daybook").font(.largeTitle).bold()
                    Spacer()
                    Button("New note") { adding = true }.buttonStyle(.borderedProminent).tint(.indigo)
                }
                TextField("Find a note", text: $search)
                Text("JOURNAL   /   \(filtered.count)").font(.caption).bold().foregroundStyle(.secondary)
                ScrollView {
                    VStack(alignment: .leading, spacing: 12) {
                        ForEach(filtered) { entry in
                            NavigationLink(value: entry.id) {
                                HStack(spacing: 12) {
                                    RoundedRectangle(cornerRadius: 4).fill(.indigo)
                                        .frame(width: 6, height: 34)
                                    Text(entry.title).font(.headline).lineLimit(2)
                                    Spacer()
                                    Image(systemName: "chevron.right")
                                }.padding(16)
                                    .foregroundStyle(.primary)
                                    .background(Color.indigo.opacity(0.09)).cornerRadius(18)
                            }.buttonStyle(.plain)
                        }
                        if filtered.isEmpty {
                            Text("No notes here").foregroundStyle(.secondary)
                        }
                    }
                }
            }.padding(22)
                .navigationDestination(for: UUID.self) { id in
                    if let entry = notes.first(where: { $0.id == id }) {
                        EntryDetail(
                            entry: entry,
                            rename: { title in
                                if let index = notes.firstIndex(where: { $0.id == id }) {
                                    notes[index].title = title
                                }
                            },
                            duplicate: {
                                notes.insert(Entry(entry.title + " (copy)"), at: 0)
                            },
                            remove: { notes.removeAll { $0.id == id } }
                        )
                    }
                }
        }
        .sheet(isPresented: $adding) {
            NewEntry { title in
                notes.insert(Entry(title), at: 0)
                search = ""
            }
        }
        .onAppear {
            if !restored {
                notes =
                    (try? JSONDecoder().decode([Entry].self, from: Data(archive.utf8)))
                    ?? [
                        Entry("Walk along the coast"), Entry("Plant the basil"),
                        Entry("Make a photo book"),
                    ]
                restored = true
            }
        }
        .onChange(of: notes) { _, entries in
            if let data = try? JSONEncoder().encode(entries) {
                archive = String(decoding: data, as: UTF8.self)
            }
        }
    }
}

struct NewEntry: View {
    @Environment(\.dismiss) private var dismiss
    @State private var draft = ""
    let add: (String) -> Void

    func save() {
        guard !draft.isEmpty else { return }
        add(draft)
        dismiss()
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            Text("New entry").font(.title).bold()
            TextField("Write something", text: $draft).onSubmit { save() }
            HStack {
                Button("Cancel") { dismiss() }
                Spacer()
                Button("Save") { save() }.buttonStyle(.borderedProminent)
                    .disabled(draft.isEmpty)
            }
            Spacer()
        }.padding(16)
    }
}

struct EntryDetail: View {
    @Environment(\.dismiss) private var dismiss
    @State private var confirming = false
    @State private var editing = false
    @State private var draft = ""
    let entry: Entry
    let rename: (String) -> Void
    let duplicate: () -> Void
    let remove: () -> Void

    func saveTitle() {
        guard !draft.isEmpty else { return }
        rename(draft)
        editing = false
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 20) {
            Text("NOTE   /   \(entry.id.uuidString.prefix(6))").font(.caption).foregroundStyle(
                .secondary)
            if editing {
                TextField("Note title", text: $draft).onSubmit { saveTitle() }
                HStack {
                    Button("Cancel") { editing = false }
                    Spacer()
                    Button("Save", action: saveTitle).buttonStyle(.borderedProminent)
                        .disabled(draft.isEmpty)
                }
            } else {
                Text(entry.title).font(.largeTitle).bold()
                Divider()
                Button("Delete note", role: .destructive) { confirming = true }
            }
            Spacer()
        }.padding(22)
            .navigationTitle("Note")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Menu("More") {
                        Button("Rename") {
                            draft = entry.title
                            editing = true
                        }
                        Button("Duplicate") {
                            duplicate()
                            dismiss()
                        }
                    }.disabled(editing)
                }
            }
            .alert("Delete this note?", isPresented: $confirming) {
                Button("Cancel", role: .cancel) {}
                Button("Delete", role: .destructive) {
                    remove()
                    dismiss()
                }
            } message: {
                Text(entry.title)
            }
    }
}
