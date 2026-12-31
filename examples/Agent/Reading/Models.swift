import SwiftUI

struct Note: Identifiable, Codable, Equatable {
    var id = UUID()
    var quote: String
    var thought: String = ""
    var page: Int
    var date = Date()
    var starred = false
}

enum ReadingStatus: String, CaseIterable, Identifiable {
    case reading = "在读"
    case wanted = "想读"
    case finished = "读完"

    var id: String { rawValue }
}

struct Book: Identifiable, Codable, Equatable {
    var id = UUID()
    var title: String
    var author: String
    var totalPages: Int
    var currentPage: Int = 0
    var colorIndex: Int = 0
    var symbol: String = "book"
    var lastRead = Date()
    var notes: [Note] = []

    var progress: Double {
        guard totalPages > 0 else { return 0 }
        return min(1, Double(currentPage) / Double(totalPages))
    }

    var percentText: String { "\(Int(progress * 100))%" }

    var status: ReadingStatus {
        if currentPage <= 0 { return .wanted }
        return currentPage >= totalPages ? .finished : .reading
    }
}

/// A note together with the book it came from.
struct NoteEntry: Identifiable {
    let book: Book
    let note: Note
    var id: UUID { note.id }
}

final class Library: ObservableObject {
    @Published var books: [Book] = []
    private var isLoaded = false

    var allNotes: [NoteEntry] {
        books
            .flatMap { book in book.notes.map { NoteEntry(book: book, note: $0) } }
            .sorted { $0.note.date > $1.note.date }
    }

    func load(from json: String) {
        guard !isLoaded else { return }
        isLoaded = true
        if let data = json.data(using: .utf8),
           let saved = try? JSONDecoder().decode([Book].self, from: data) {
            books = saved
        } else {
            books = Library.samples
        }
    }

    func encoded() -> String? {
        guard isLoaded, let data = try? JSONEncoder().encode(books) else { return nil }
        return String(data: data, encoding: .utf8)
    }

    func book(_ id: UUID) -> Book? {
        books.first { $0.id == id }
    }

    func save(_ book: Book) {
        if let index = books.firstIndex(where: { $0.id == book.id }) {
            books[index] = book
        } else {
            books.insert(book, at: 0)
        }
    }

    func deleteBook(_ id: UUID) {
        books.removeAll { $0.id == id }
    }

    func setPage(_ page: Int, for id: UUID) {
        guard let index = books.firstIndex(where: { $0.id == id }) else { return }
        let clamped = min(max(0, page), books[index].totalPages)
        guard clamped != books[index].currentPage else { return }
        books[index].currentPage = clamped
        books[index].lastRead = Date()
    }

    func save(_ note: Note, in bookID: UUID) {
        guard let index = books.firstIndex(where: { $0.id == bookID }) else { return }
        if let noteIndex = books[index].notes.firstIndex(where: { $0.id == note.id }) {
            books[index].notes[noteIndex] = note
        } else {
            books[index].notes.insert(note, at: 0)
        }
    }

    func toggleStar(_ note: Note, in bookID: UUID) {
        var updated = note
        updated.starred.toggle()
        save(updated, in: bookID)
    }

    func deleteNote(_ noteID: UUID, in bookID: UUID) {
        guard let index = books.firstIndex(where: { $0.id == bookID }) else { return }
        books[index].notes.removeAll { $0.id == noteID }
    }

    static var samples: [Book] {
        func daysAgo(_ days: Double) -> Date { Date().addingTimeInterval(-days * 86_400) }
        return [
            Book(title: "浮生六记", author: "沈复", totalPages: 208, currentPage: 86,
                 colorIndex: 0, symbol: "leaf", lastRead: daysAgo(0),
                 notes: [
                    Note(quote: "布衣菜饭，可乐终身，不必作远游计也。",
                         thought: "平常日子里的满足，比远方更难得。",
                         page: 42, date: daysAgo(1), starred: true)
                 ]),
            Book(title: "人间词话", author: "王国维", totalPages: 160, currentPage: 112,
                 colorIndex: 1, symbol: "moon.stars", lastRead: daysAgo(2),
                 notes: [
                    Note(quote: "以我观物，故物皆著我之色彩。",
                         thought: "「有我之境」：写景其实是在写自己。",
                         page: 8, date: daysAgo(3))
                 ]),
            Book(title: "呐喊", author: "鲁迅", totalPages: 224, currentPage: 224,
                 colorIndex: 2, symbol: "flame", lastRead: daysAgo(9),
                 notes: [
                    Note(quote: "其实地上本没有路，走的人多了，也便成了路。",
                         thought: "《故乡》的结尾，每次读都有新的感受。",
                         page: 96, date: daysAgo(10), starred: true)
                 ]),
            Book(title: "红楼梦", author: "曹雪芹", totalPages: 1606, currentPage: 320,
                 colorIndex: 3, symbol: "building.columns", lastRead: daysAgo(5),
                 notes: [
                    Note(quote: "假作真时真亦假，无为有处有还无。",
                         page: 12, date: daysAgo(20))
                 ]),
            Book(title: "瓦尔登湖", author: "梭罗", totalPages: 312,
                 colorIndex: 4, symbol: "drop", lastRead: daysAgo(12)),
            Book(title: "朝花夕拾", author: "鲁迅", totalPages: 144,
                 colorIndex: 5, symbol: "sunrise", lastRead: daysAgo(14))
        ]
    }
}
