import SwiftUI

struct NotesView: View {
    @EnvironmentObject private var library: Library
    @State private var starredOnly = false
    @State private var addingNote = false

    private var entries: [NoteEntry] {
        library.allNotes.filter { !starredOnly || $0.note.starred }
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 14) {
                    HStack(spacing: 8) {
                        FilterChip(title: "全部", selected: !starredOnly) { starredOnly = false }
                        FilterChip(title: "收藏", selected: starredOnly) { starredOnly = true }
                    }
                    if entries.isEmpty {
                        ContentUnavailableView(starredOnly ? "还没有收藏" : "还没有摘录",
                                               systemImage: "text.quote",
                                               description: Text(starredOnly
                                                                 ? "点摘录上的星标即可收藏。"
                                                                 : "点右上角，记下第一句话。"))
                            .padding(.top, 40)
                    }
                    ForEach(entries) { entry in
                        NoteCard(entry: entry)
                    }
                }
                .padding(.horizontal, 20)
                .padding(.bottom, 30)
            }
            .background(PaperBackground())
            .navigationTitle("摘录笔记")
            .navigationDestination(for: UUID.self) { id in
                BookDetailView(bookID: id)
            }
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button {
                        addingNote = true
                    } label: {
                        Image(systemName: "square.and.pencil")
                    }
                    .disabled(library.books.isEmpty)
                    .accessibilityLabel("写摘录")
                }
            }
            .sheet(isPresented: $addingNote) {
                NoteEditor(bookID: nil, note: nil)
            }
        }
    }
}

struct NoteCard: View {
    @EnvironmentObject private var library: Library
    let entry: NoteEntry
    var showsBook = true
    var query = ""

    @State private var editing = false
    @State private var confirmingDelete = false

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(alignment: .top, spacing: 12) {
                RoundedRectangle(cornerRadius: 2)
                    .fill(Theme.cover(entry.book.colorIndex)[0])
                    .frame(width: 4)
                VStack(alignment: .leading, spacing: 10) {
                    HighlightedText(text: entry.note.quote, query: query)
                        .font(.system(.body, design: .serif))
                        .lineSpacing(6)
                    if !entry.note.thought.isEmpty {
                        HighlightedText(text: entry.note.thought, query: query)
                            .font(.subheadline)
                            .foregroundStyle(.secondary)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .fixedSize(horizontal: false, vertical: true)

            HStack(spacing: 0) {
                VStack(alignment: .leading, spacing: 2) {
                    if showsBook {
                        NavigationLink(value: entry.book.id) {
                            Text("《\(entry.book.title)》")
                                .font(.subheadline.weight(.semibold))
                                .foregroundStyle(Theme.accent)
                                .lineLimit(1)
                                .frame(minHeight: 28)
                                .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                    }
                    Text("第 \(entry.note.page) 页 · \(Theme.dayText(entry.note.date))")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
                Spacer(minLength: 8)
                Button {
                    library.toggleStar(entry.note, in: entry.book.id)
                } label: {
                    Image(systemName: entry.note.starred ? "star.fill" : "star")
                        .foregroundStyle(entry.note.starred ? Theme.accent : Color.secondary)
                        .frame(width: 44, height: 44)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel(entry.note.starred ? "取消收藏" : "收藏")
                Menu {
                    Button {
                        editing = true
                    } label: {
                        Label("编辑", systemImage: "pencil")
                    }
                    Button(role: .destructive) {
                        confirmingDelete = true
                    } label: {
                        Label("删除", systemImage: "trash")
                    }
                } label: {
                    Image(systemName: "ellipsis")
                        .foregroundStyle(Color.secondary)
                        .frame(width: 44, height: 44)
                        .contentShape(Rectangle())
                }
                .accessibilityLabel("摘录操作")
            }
        }
        .padding(.top, 18)
        .padding(.leading, 18)
        .padding(.trailing, 10)
        .padding(.bottom, 8)
        .card()
        .sheet(isPresented: $editing) {
            NoteEditor(bookID: entry.book.id, note: entry.note)
        }
        .alert("删除这条摘录？", isPresented: $confirmingDelete) {
            Button("删除", role: .destructive) {
                library.deleteNote(entry.note.id, in: entry.book.id)
            }
            Button("取消", role: .cancel) {}
        }
    }
}

struct NoteEditor: View {
    @EnvironmentObject private var library: Library
    @Environment(\.dismiss) private var dismiss

    /// When nil, the user picks a book in the form.
    let bookID: UUID?
    let note: Note?

    @State private var selectedBook: UUID?
    @State private var quote: String
    @State private var thought: String
    @State private var page: String

    init(bookID: UUID?, note: Note?) {
        self.bookID = bookID
        self.note = note
        _selectedBook = State(initialValue: bookID)
        _quote = State(initialValue: note?.quote ?? "")
        _thought = State(initialValue: note?.thought ?? "")
        _page = State(initialValue: note.map { String($0.page) } ?? "")
    }

    private var trimmedQuote: String {
        quote.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    var body: some View {
        NavigationStack {
            Form {
                if bookID == nil {
                    Section {
                        Picker("书籍", selection: $selectedBook) {
                            ForEach(library.books) { book in
                                Text(book.title).tag(Optional(book.id))
                            }
                        }
                    }
                }
                Section("原文摘录") {
                    TextField("写下打动你的句子", text: $quote, axis: .vertical)
                        .font(.system(.body, design: .serif))
                        .lineLimit(4...10)
                }
                Section("我的想法") {
                    TextField("可以留空", text: $thought, axis: .vertical)
                        .lineLimit(3...8)
                }
                Section("页码") {
                    TextField("默认为当前阅读页", text: $page)
                        .keyboardType(.numberPad)
                }
            }
            .navigationTitle(note == nil ? "写摘录" : "编辑摘录")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("取消") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("保存") { save() }
                        .disabled(trimmedQuote.isEmpty || selectedBook == nil)
                }
            }
            .onAppear {
                if selectedBook == nil {
                    selectedBook = library.books.max { $0.lastRead < $1.lastRead }?.id
                }
            }
        }
        .tint(Theme.accent)
    }

    private func save() {
        guard let id = selectedBook, let book = library.book(id) else { return }
        var result = note ?? Note(quote: "", page: 0)
        result.quote = trimmedQuote
        result.thought = thought.trimmingCharacters(in: .whitespacesAndNewlines)
        result.page = min(max(0, Int(page) ?? book.currentPage), book.totalPages)
        library.save(result, in: id)
        dismiss()
    }
}
