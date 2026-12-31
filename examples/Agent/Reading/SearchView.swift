import SwiftUI

struct SearchView: View {
    @EnvironmentObject private var library: Library
    @State private var text = ""

    private var query: String {
        text.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private func matches(_ value: String) -> Bool {
        value.range(of: query, options: .caseInsensitive) != nil
    }

    private var books: [Book] {
        library.books.filter { matches($0.title) || matches($0.author) }
    }

    private var notes: [NoteEntry] {
        library.allNotes.filter { matches($0.note.quote) || matches($0.note.thought) }
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 14) {
                    if query.isEmpty {
                        ContentUnavailableView("搜索你的书架", systemImage: "magnifyingglass",
                                               description: Text("可以搜书名、作者、摘录原文和想法。"))
                            .padding(.top, 60)
                    } else if books.isEmpty && notes.isEmpty {
                        ContentUnavailableView("没有找到「\(query)」", systemImage: "magnifyingglass",
                                               description: Text("换个关键词试试。"))
                            .padding(.top, 60)
                    } else {
                        if !books.isEmpty {
                            heading("书籍", count: books.count)
                            ForEach(books) { book in
                                NavigationLink(value: book.id) {
                                    bookRow(book)
                                }
                                .buttonStyle(.plain)
                            }
                        }
                        if !notes.isEmpty {
                            heading("摘录", count: notes.count)
                            ForEach(notes) { entry in
                                NoteCard(entry: entry, query: query)
                            }
                        }
                    }
                }
                .padding(.horizontal, 20)
                .padding(.bottom, 30)
            }
            .scrollDismissesKeyboard(.interactively)
            .background(PaperBackground())
            .navigationTitle("搜索")
            .navigationDestination(for: UUID.self) { id in
                BookDetailView(bookID: id)
            }
            .searchable(text: $text, prompt: "书名、作者或摘录")
        }
    }

    private func heading(_ title: String, count: Int) -> some View {
        Text("\(title) \(count)")
            .font(.system(.title3, design: .serif).weight(.bold))
            .padding(.top, 10)
    }

    private func bookRow(_ book: Book) -> some View {
        HStack(spacing: 14) {
            BookCover(book: book, radius: 4)
                .frame(width: 48)
            VStack(alignment: .leading, spacing: 4) {
                HighlightedText(text: book.title, query: query)
                    .font(.system(.headline, design: .serif))
                HighlightedText(text: book.author, query: query)
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                Text("\(book.status.rawValue) · \(book.percentText)")
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
            Spacer(minLength: 0)
            Image(systemName: "chevron.right")
                .font(.caption.weight(.semibold))
                .foregroundStyle(.secondary)
        }
        .padding(14)
        .card()
    }
}
