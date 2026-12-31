import SwiftUI

struct ShelfView: View {
    @EnvironmentObject private var library: Library
    @State private var filter: ReadingStatus?
    @State private var addingBook = false

    private var visibleBooks: [Book] {
        library.books
            .filter { filter == nil || $0.status == filter }
            .sorted { $0.lastRead > $1.lastRead }
    }

    private var currentBook: Book? {
        library.books
            .filter { $0.status == .reading }
            .max { $0.lastRead < $1.lastRead }
    }

    var body: some View {
        let coverWidth = 100.0 // @tune 80...160 step 5
        let coverRadius = 8.0 // @tune 0...24 step 1

        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 20) {
                    if let book = currentBook {
                        NavigationLink(value: book.id) {
                            ContinueCard(book: book)
                        }
                        .buttonStyle(.plain)
                    }

                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 8) {
                            FilterChip(title: "全部 \(library.books.count)", selected: filter == nil) {
                                filter = nil
                            }
                            ForEach(ReadingStatus.allCases) { status in
                                FilterChip(title: "\(status.rawValue) \(count(status))",
                                           selected: filter == status) {
                                    filter = status
                                }
                            }
                        }
                    }

                    if visibleBooks.isEmpty {
                        ContentUnavailableView("这里还没有书", systemImage: "books.vertical",
                                               description: Text("点右上角的加号，添加一本书。"))
                            .padding(.top, 30)
                    } else {
                        LazyVGrid(columns: [GridItem(.adaptive(minimum: coverWidth), spacing: 18, alignment: .top)],
                                  spacing: 24) {
                            ForEach(visibleBooks) { book in
                                NavigationLink(value: book.id) {
                                    ShelfItem(book: book, radius: coverRadius)
                                }
                                .buttonStyle(.plain)
                            }
                        }
                    }
                }
                .padding(.horizontal, 20)
                .padding(.bottom, 30)
            }
            .background(PaperBackground())
            .navigationTitle("我的书架")
            .navigationDestination(for: UUID.self) { id in
                BookDetailView(bookID: id)
            }
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button {
                        addingBook = true
                    } label: {
                        Image(systemName: "plus")
                    }
                    .accessibilityLabel("添加书籍")
                }
            }
            .sheet(isPresented: $addingBook) {
                BookEditor(book: nil)
            }
        }
    }

    private func count(_ status: ReadingStatus) -> Int {
        library.books.filter { $0.status == status }.count
    }
}

private struct ContinueCard: View {
    let book: Book

    var body: some View {
        HStack(spacing: 18) {
            BookCover(book: book, radius: 6)
                .frame(width: 84)
            VStack(alignment: .leading, spacing: 8) {
                Text("继续阅读")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(Theme.accent)
                Text(book.title)
                    .font(.system(.title2, design: .serif).weight(.bold))
                    .lineLimit(2)
                Text("第 \(book.currentPage) 页，还剩 \(book.totalPages - book.currentPage) 页")
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                HStack(spacing: 10) {
                    ProgressBar(value: book.progress, height: 6)
                    Text(book.percentText)
                        .font(.caption.weight(.semibold))
                        .monospacedDigit()
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .padding(16)
        .card()
    }
}

private struct ShelfItem: View {
    let book: Book
    let radius: Double

    private var caption: String {
        switch book.status {
        case .reading: return book.percentText
        case .wanted: return "想读"
        case .finished: return "已读完"
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            BookCover(book: book, radius: radius)
            ProgressBar(value: book.progress, height: 4)
            HStack {
                Text(caption)
                Spacer(minLength: 4)
                if !book.notes.isEmpty {
                    Label("\(book.notes.count)", systemImage: "text.quote")
                        .accessibilityLabel("\(book.notes.count) 条摘录")
                }
            }
            .font(.caption)
            .foregroundStyle(.secondary)
        }
    }
}
