import SwiftUI

struct BookDetailView: View {
    @EnvironmentObject private var library: Library
    @Environment(\.dismiss) private var dismiss
    let bookID: UUID

    @State private var editingBook = false
    @State private var addingNote = false
    @State private var confirmingDelete = false

    var body: some View {
        Group {
            if let book = library.book(bookID) {
                content(book)
            } else {
                ContentUnavailableView("这本书已删除", systemImage: "book.closed")
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        .background(PaperBackground())
        .navigationBarTitleDisplayMode(.inline)
    }

    private func content(_ book: Book) -> some View {
        ScrollView {
            VStack(spacing: 24) {
                VStack(spacing: 8) {
                    BookCover(book: book, radius: 10)
                        .frame(width: 150)
                        .padding(.bottom, 10)
                    Text(book.title)
                        .font(.system(.title, design: .serif).weight(.bold))
                        .multilineTextAlignment(.center)
                    Text(book.author)
                        .foregroundStyle(.secondary)
                }

                progressCard(book)

                VStack(alignment: .leading, spacing: 14) {
                    HStack {
                        Text("摘录笔记")
                            .font(.system(.title3, design: .serif).weight(.bold))
                        Spacer()
                        Button {
                            addingNote = true
                        } label: {
                            Label("写摘录", systemImage: "square.and.pencil")
                                .font(.subheadline.weight(.semibold))
                                .frame(minHeight: 44)
                        }
                    }
                    if book.notes.isEmpty {
                        Text("读到喜欢的句子，就记在这里。")
                            .font(.subheadline)
                            .foregroundStyle(.secondary)
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 28)
                            .card()
                    }
                    ForEach(book.notes.sorted { $0.page < $1.page }) { note in
                        NoteCard(entry: NoteEntry(book: book, note: note), showsBook: false)
                    }
                }
            }
            .padding(20)
        }
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Menu {
                    Button {
                        editingBook = true
                    } label: {
                        Label("编辑书籍", systemImage: "pencil")
                    }
                    Button(role: .destructive) {
                        confirmingDelete = true
                    } label: {
                        Label("删除书籍", systemImage: "trash")
                    }
                } label: {
                    Image(systemName: "ellipsis")
                }
                .accessibilityLabel("更多操作")
            }
        }
        .sheet(isPresented: $editingBook) {
            BookEditor(book: book)
        }
        .sheet(isPresented: $addingNote) {
            NoteEditor(bookID: bookID, note: nil)
        }
        .alert("删除《\(book.title)》？", isPresented: $confirmingDelete) {
            Button("删除", role: .destructive) {
                dismiss()
                library.deleteBook(bookID)
            }
            Button("取消", role: .cancel) {}
        } message: {
            Text("书中的 \(book.notes.count) 条摘录也会一起删除。")
        }
    }

    private func progressCard(_ book: Book) -> some View {
        VStack(spacing: 14) {
            HStack(alignment: .firstTextBaseline) {
                Text(book.percentText)
                    .font(.system(size: 38, weight: .bold, design: .serif))
                    .monospacedDigit()
                Spacer()
                Text("\(book.currentPage) / \(book.totalPages) 页")
                    .foregroundStyle(.secondary)
                    .monospacedDigit()
            }
            Slider(value: Binding(
                get: { Double(book.currentPage) },
                set: { library.setPage(Int($0.rounded()), for: bookID) }
            ), in: 0...Double(max(1, book.totalPages)))
            .accessibilityLabel("阅读进度")
            .accessibilityValue("第 \(book.currentPage) 页")

            HStack(spacing: 10) {
                pageButton("−1") { library.setPage(book.currentPage - 1, for: bookID) }
                pageButton("+1") { library.setPage(book.currentPage + 1, for: bookID) }
                pageButton("+10") { library.setPage(book.currentPage + 10, for: bookID) }
                pageButton("读完") { library.setPage(book.totalPages, for: bookID) }
            }
        }
        .padding(18)
        .card()
    }

    private func pageButton(_ title: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(title)
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(Theme.accent)
                .frame(maxWidth: .infinity, minHeight: 44)
                .background(RoundedRectangle(cornerRadius: 12).fill(Theme.accent.opacity(0.12)))
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }
}

struct BookEditor: View {
    @EnvironmentObject private var library: Library
    @Environment(\.dismiss) private var dismiss
    @State private var draft: Book
    @State private var pages: String
    private let isNew: Bool

    init(book: Book?) {
        isNew = book == nil
        _draft = State(initialValue: book ?? Book(title: "", author: "", totalPages: 200))
        _pages = State(initialValue: book.map { String($0.totalPages) } ?? "")
    }

    private var trimmedTitle: String {
        draft.title.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private var canSave: Bool {
        !trimmedTitle.isEmpty && (Int(pages) ?? 0) > 0
    }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    BookCover(book: draft)
                        .frame(width: 120)
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 8)
                }
                Section("书籍信息") {
                    TextField("书名", text: $draft.title)
                    TextField("作者", text: $draft.author)
                    TextField("总页数", text: $pages)
                        .keyboardType(.numberPad)
                }
                Section("封面颜色") {
                    LazyVGrid(columns: Array(repeating: GridItem(.flexible()), count: 6)) {
                        ForEach(0..<Theme.covers.count, id: \.self) { index in
                            Button {
                                draft.colorIndex = index
                            } label: {
                                Circle()
                                    .fill(Theme.cover(index)[0])
                                    .frame(width: 34, height: 34)
                                    .overlay {
                                        if draft.colorIndex == index {
                                            Image(systemName: "checkmark")
                                                .font(.caption.weight(.bold))
                                                .foregroundStyle(Color.white)
                                        }
                                    }
                                    .frame(width: 44, height: 44)
                                    .contentShape(Rectangle())
                            }
                            .buttonStyle(.plain)
                            .accessibilityLabel("颜色 \(index + 1)")
                        }
                    }
                }
                Section("封面图案") {
                    LazyVGrid(columns: Array(repeating: GridItem(.flexible()), count: 6)) {
                        ForEach(Theme.symbols, id: \.self) { symbol in
                            Button {
                                draft.symbol = symbol
                            } label: {
                                Image(systemName: symbol)
                                    .font(.title3)
                                    .foregroundStyle(draft.symbol == symbol ? Theme.accent : Color.secondary)
                                    .frame(width: 44, height: 44)
                                    .contentShape(Rectangle())
                            }
                            .buttonStyle(.plain)
                        }
                    }
                }
            }
            .navigationTitle(isNew ? "添加书籍" : "编辑书籍")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("取消") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("保存") { save() }
                        .disabled(!canSave)
                }
            }
        }
        .tint(Theme.accent)
    }

    private func save() {
        var book = draft
        book.title = trimmedTitle
        book.author = draft.author.trimmingCharacters(in: .whitespacesAndNewlines)
        if book.author.isEmpty { book.author = "佚名" }
        book.totalPages = max(1, Int(pages) ?? 1)
        book.currentPage = min(book.currentPage, book.totalPages)
        library.save(book)
        dismiss()
    }
}
