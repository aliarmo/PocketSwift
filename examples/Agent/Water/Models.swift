import SwiftUI

struct DrinkEntry: Codable, Identifiable, Equatable {
    var id: UUID = UUID()
    var date: Date
    var amount: Int
}

enum StoreKey {
    static let entries = "drinkEntries"
    static let goal = "dailyGoal"
    static let cups = "quickCups"
    static let reminderOn = "reminderOn"
    static let startHour = "reminderStartHour"
    static let endHour = "reminderEndHour"
    static let interval = "reminderInterval"
}

enum Defaults {
    static let goal = 2000
    static let cups = "150,250,350,500"
    static let startHour = 8
    static let endHour = 22
    static let interval = 120
}

enum WaterLog {
    static func decode(_ json: String) -> [DrinkEntry] {
        guard let data = json.data(using: .utf8) else { return [] }
        return (try? JSONDecoder().decode([DrinkEntry].self, from: data)) ?? []
    }

    static func encode(_ entries: [DrinkEntry]) -> String {
        guard let data = try? JSONEncoder().encode(entries) else { return "[]" }
        return String(data: data, encoding: .utf8) ?? "[]"
    }

    static func entries(_ all: [DrinkEntry], on day: Date) -> [DrinkEntry] {
        all.filter { Calendar.current.isDate($0.date, inSameDayAs: day) }
            .sorted { $0.date > $1.date }
    }

    static func total(_ entries: [DrinkEntry]) -> Int {
        entries.reduce(0) { $0 + $1.amount }
    }

    static func cups(_ text: String) -> [Int] {
        text.split(separator: ",").compactMap { Int($0) }
    }
}

enum DateText {
    static let weekdays = ["日", "一", "二", "三", "四", "五", "六"]

    static func weekday(_ date: Date) -> String {
        weekdays[Calendar.current.component(.weekday, from: date) - 1]
    }

    static func monthDay(_ date: Date) -> String {
        let month = Calendar.current.component(.month, from: date)
        let day = Calendar.current.component(.day, from: date)
        return "\(month)月\(day)日"
    }

    static func minutes(_ date: Date) -> Int {
        let hour = Calendar.current.component(.hour, from: date)
        let minute = Calendar.current.component(.minute, from: date)
        return hour * 60 + minute
    }

    static func clock(_ minutes: Int) -> String {
        String(format: "%02d:%02d", minutes / 60, minutes % 60)
    }

    /// 以周一为第一天的一周，offset 为 0 表示本周。
    static func week(offset: Int, now: Date) -> [Date] {
        let calendar = Calendar.current
        let today = calendar.startOfDay(for: now)
        let sinceMonday = (calendar.component(.weekday, from: today) + 5) % 7
        return (0..<7).compactMap { index in
            calendar.date(byAdding: .day, value: index - sinceMonday + offset * 7, to: today)
        }
    }
}

struct Theme {
    let dark: Bool

    init(_ scheme: ColorScheme) {
        dark = scheme == .dark
    }

    var background: Color {
        dark ? Color(red: 0.03, green: 0.10, blue: 0.14) : Color(red: 0.91, green: 0.96, blue: 0.96)
    }
    var card: Color {
        dark ? Color(red: 0.07, green: 0.17, blue: 0.22) : .white
    }
    var ink: Color {
        dark ? Color(red: 0.90, green: 0.97, blue: 0.98) : Color(red: 0.04, green: 0.20, blue: 0.27)
    }
    var muted: Color {
        dark ? Color(red: 0.60, green: 0.74, blue: 0.78) : Color(red: 0.29, green: 0.44, blue: 0.50)
    }
    var glass: Color {
        dark ? Color(red: 0.11, green: 0.24, blue: 0.30) : Color(red: 0.82, green: 0.91, blue: 0.93)
    }
    var accent: Color {
        dark ? Color(red: 0.27, green: 0.76, blue: 0.84) : Color(red: 0.00, green: 0.47, blue: 0.58)
    }
    var coral: Color { Color(red: 0.96, green: 0.45, blue: 0.34) }
    var waterTop: Color { Color(red: 0.10, green: 0.62, blue: 0.72) }
    var waterBottom: Color { Color(red: 0.01, green: 0.36, blue: 0.51) }
    var water: LinearGradient {
        LinearGradient(colors: [waterTop, waterBottom], startPoint: .top, endPoint: .bottom)
    }
}

struct PressStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .scaleEffect(configuration.isPressed ? 0.94 : 1)
            .animation(.easeOut(duration: 0.15), value: configuration.isPressed)
    }
}
