import SwiftUI

enum Theme {
    static let accent = Color(red: 0.80, green: 0.38, blue: 0.24)

    static let covers: [[Color]] = [
        [Color(red: 0.32, green: 0.52, blue: 0.43), Color(red: 0.14, green: 0.30, blue: 0.26)],
        [Color(red: 0.30, green: 0.38, blue: 0.60), Color(red: 0.13, green: 0.17, blue: 0.34)],
        [Color(red: 0.76, green: 0.33, blue: 0.25), Color(red: 0.45, green: 0.13, blue: 0.13)],
        [Color(red: 0.64, green: 0.34, blue: 0.46), Color(red: 0.34, green: 0.14, blue: 0.26)],
        [Color(red: 0.25, green: 0.54, blue: 0.62), Color(red: 0.09, green: 0.28, blue: 0.36)],
        [Color(red: 0.80, green: 0.56, blue: 0.27), Color(red: 0.51, green: 0.29, blue: 0.12)]
    ]

    static let symbols = ["book", "leaf", "moon.stars", "flame", "building.columns", "drop",
                          "sunrise", "bird", "heart", "globe", "lightbulb", "music.note"]

    static func cover(_ index: Int) -> [Color] {
        covers[abs(index) % covers.count]
    }

    static func dayText(_ date: Date) -> String {
        let parts = Calendar.current.dateComponents([.year, .month, .day], from: date)
        return "\(parts.year ?? 0)年\(parts.month ?? 1)月\(parts.day ?? 1)日"
    }
}

struct PaperBackground: View {
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        (scheme == .dark
            ? Color(red: 0.09, green: 0.08, blue: 0.075)
            : Color(red: 0.965, green: 0.94, blue: 0.895))
            .ignoresSafeArea()
    }
}

struct CardModifier: ViewModifier {
    @Environment(\.colorScheme) private var scheme

    func body(content: Content) -> some View {
        content
            .background(
                RoundedRectangle(cornerRadius: 18)
                    .fill(scheme == .dark
                          ? Color(red: 0.16, green: 0.145, blue: 0.135)
                          : Color(red: 1.0, green: 0.99, blue: 0.97))
            )
            .shadow(color: Color.black.opacity(scheme == .dark ? 0 : 0.06), radius: 8, x: 0, y: 3)
    }
}

extension View {
    func card() -> some View { modifier(CardModifier()) }
}

struct BookCover: View {
    let book: Book
    var radius: Double = 8

    var body: some View {
        GeometryReader { proxy in
            let width = proxy.size.width
            ZStack(alignment: .topLeading) {
                LinearGradient(colors: Theme.cover(book.colorIndex),
                               startPoint: .topLeading, endPoint: .bottomTrailing)
                Image(systemName: book.symbol)
                    .font(.system(size: width * 0.5))
                    .foregroundStyle(Color.white.opacity(0.16))
                    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottomTrailing)
                    .padding(width * 0.08)
                VStack(alignment: .leading, spacing: width * 0.05) {
                    Text(book.title.isEmpty ? "书名" : book.title)
                        .font(.system(size: width * 0.16, weight: .bold, design: .serif))
                        .lineLimit(3)
                        .minimumScaleFactor(0.7)
                    Text(book.author)
                        .font(.system(size: width * 0.095, design: .serif))
                        .lineLimit(1)
                        .opacity(0.8)
                }
                .foregroundStyle(Color.white)
                .padding(.leading, width * 0.15)
                .padding(.trailing, width * 0.08)
                .padding(.top, width * 0.14)
                Rectangle()
                    .fill(Color.black.opacity(0.2))
                    .frame(width: width * 0.06)
            }
        }
        .aspectRatio(0.7, contentMode: .fit)
        .clipShape(RoundedRectangle(cornerRadius: radius))
        .shadow(color: Color.black.opacity(0.22), radius: 6, x: 2, y: 5)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(book.title)，\(book.author)")
    }
}

struct ProgressBar: View {
    let value: Double
    var height: Double = 5

    var body: some View {
        GeometryReader { proxy in
            ZStack(alignment: .leading) {
                Capsule().fill(Color.primary.opacity(0.1))
                Capsule()
                    .fill(Theme.accent)
                    .frame(width: proxy.size.width * min(1, max(0, value)))
            }
        }
        .frame(height: height)
        .accessibilityHidden(true)
    }
}

struct FilterChip: View {
    let title: String
    let selected: Bool
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Text(title)
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(selected ? Color.white : Color.primary)
                .padding(.horizontal, 16)
                .frame(height: 36)
                .background(Capsule().fill(selected ? Theme.accent : Color.primary.opacity(0.07)))
                .frame(minHeight: 44)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }
}

/// Text with the first match of `query` emphasised.
struct HighlightedText: View {
    let text: String
    var query: String = ""

    var body: some View {
        if !query.isEmpty, let range = text.range(of: query, options: .caseInsensitive) {
            Text(String(text[..<range.lowerBound]))
                + Text(String(text[range])).foregroundColor(Theme.accent).bold()
                + Text(String(text[range.upperBound...]))
        } else {
            Text(text)
        }
    }
}
