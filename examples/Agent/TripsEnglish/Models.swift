import SwiftUI

enum ActivityKind: String, Codable, CaseIterable, Identifiable {
    case transport, sight, food, stay, shopping, other

    var id: String { rawValue }

    var name: String {
        switch self {
        case .transport: return "Transport"
        case .sight: return "Sights"
        case .food: return "Food"
        case .stay: return "Stay"
        case .shopping: return "Shopping"
        case .other: return "Other"
        }
    }

    var icon: String {
        switch self {
        case .transport: return "airplane"
        case .sight: return "camera.fill"
        case .food: return "fork.knife"
        case .stay: return "house.fill"
        case .shopping: return "bag.fill"
        case .other: return "star.fill"
        }
    }

    var color: Color {
        switch self {
        case .transport: return rgb(0x2F7FC1)
        case .sight: return rgb(0x2E9C7A)
        case .food: return rgb(0xE0702A)
        case .stay: return rgb(0x7A62C9)
        case .shopping: return rgb(0xD04C7F)
        case .other: return rgb(0x7B8794)
        }
    }
}

enum PackCategory: String, Codable, CaseIterable, Identifiable {
    case documents, clothes, electronics, toiletries, other

    var id: String { rawValue }

    var name: String {
        switch self {
        case .documents: return "Documents"
        case .clothes: return "Clothes"
        case .electronics: return "Electronics"
        case .toiletries: return "Toiletries"
        case .other: return "Other"
        }
    }

    var icon: String {
        switch self {
        case .documents: return "wallet.pass.fill"
        case .clothes: return "tshirt.fill"
        case .electronics: return "iphone"
        case .toiletries: return "drop.fill"
        case .other: return "shippingbox.fill"
        }
    }
}

struct TripActivity: Identifiable, Codable, Equatable {
    var id = UUID()
    var day: Int
    var minutes: Int
    var title: String
    var place: String = ""
    var note: String = ""
    var kind: ActivityKind
    var done: Bool = false

    var timeText: String {
        let h = minutes / 60
        let m = minutes % 60
        return (h < 10 ? "0" : "") + "\(h):" + (m < 10 ? "0" : "") + "\(m)"
    }
}

struct PackItem: Identifiable, Codable, Equatable {
    var id = UUID()
    var name: String
    var category: PackCategory
    var packed: Bool = false
}

struct TripExpense: Identifiable, Codable, Equatable {
    var id = UUID()
    var title: String
    var amount: Double
    var kind: ActivityKind
}

struct Trip: Identifiable, Codable, Equatable {
    var id = UUID()
    var name: String
    var destination: String
    var startDate: Date
    var dayCount: Int
    var budget: Double
    var theme: TripTheme
    var activities: [TripActivity] = []
    var packing: [PackItem] = []
    var expenses: [TripExpense] = []

    func date(ofDay day: Int) -> Date {
        Calendar.current.date(byAdding: .day, value: day, to: startDate) ?? startDate
    }

    var daysUntilStart: Int {
        let calendar = Calendar.current
        let from = calendar.startOfDay(for: Date())
        let to = calendar.startOfDay(for: startDate)
        return calendar.dateComponents([.day], from: from, to: to).day ?? 0
    }

    var isPast: Bool { daysUntilStart + dayCount <= 0 }
    var isOngoing: Bool { daysUntilStart <= 0 && !isPast }
    var currentDay: Int { isOngoing ? -daysUntilStart : 0 }

    var statusText: String {
        if isPast { return "Finished" }
        if isOngoing { return "Day \(currentDay + 1) of the trip" }
        return daysUntilStart == 1 ? "Tomorrow" : "In \(daysUntilStart) days"
    }

    var dateRangeText: String {
        dayCount == 1
            ? dateText(startDate)
            : dateText(startDate) + " – " + dateText(date(ofDay: dayCount - 1))
    }

    var spent: Double { expenses.reduce(0) { $0 + $1.amount } }
    var spentRatio: Double { budget > 0 ? spent / budget : (spent > 0 ? 1 : 0) }
    var packedCount: Int { packing.filter { $0.packed }.count }
    var packedRatio: Double {
        packing.isEmpty ? 0 : Double(packedCount) / Double(packing.count)
    }

    func activities(on day: Int) -> [TripActivity] {
        activities.filter { $0.day == day }.sorted { $0.minutes < $1.minutes }
    }
}

// MARK: - Formatting

func dateText(_ date: Date) -> String {
    let c = Calendar.current.dateComponents([.month, .day], from: date)
    let months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
    return "\(months[(c.month ?? 1) - 1]) \(c.day ?? 1)"
}

func weekdayText(_ date: Date) -> String {
    let names = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
    let weekday = Calendar.current.component(.weekday, from: date)
    return names[max(0, min(6, weekday - 1))]
}

func money(_ value: Double) -> String {
    let cents = Int64((abs(value) * 100).rounded())
    let digits = Array(String(cents / 100))
    var whole = ""
    for (index, digit) in digits.enumerated() {
        if index > 0 && (digits.count - index) % 3 == 0 { whole += "," }
        whole.append(digit)
    }
    let rest = cents % 100
    let fraction = rest == 0 ? "" : (rest < 10 ? ".0\(rest)" : ".\(rest)")
    return (value < 0 && cents > 0 ? "-$" : "$") + whole + fraction
}

/// Digits only, for text fields
func amountInput(_ value: Double) -> String {
    money(value)
        .replacingOccurrences(of: "$", with: "")
        .replacingOccurrences(of: ",", with: "")
}

func parseAmount(_ text: String) -> Double? {
    let cleaned = text
        .replacingOccurrences(of: ",", with: "")
        .trimmingCharacters(in: .whitespaces)
    guard let value = Double(cleaned), value >= 0, value < 100_000_000 else { return nil }
    return value
}

func trimmed(_ text: String) -> String {
    text.trimmingCharacters(in: .whitespacesAndNewlines)
}
