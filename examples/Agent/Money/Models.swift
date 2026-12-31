import SwiftUI
import SwiftData

enum EntryKind: String, CaseIterable, Identifiable {
    case expense
    case income

    var id: String { rawValue }
    var title: String { self == .expense ? "支出" : "收入" }

    var categories: [EntryCategory] {
        EntryCategory.allCases.filter { $0.kind == self }
    }
}

enum EntryCategory: String, CaseIterable, Identifiable, Hashable {
    case food, shopping, transport, housing, fun, medical, study, phone, social, otherExpense
    case salary, bonus, investment, sideJob, gift, otherIncome

    var id: String { rawValue }

    var kind: EntryKind {
        switch self {
        case .salary, .bonus, .investment, .sideJob, .gift, .otherIncome: return .income
        default: return .expense
        }
    }

    var title: String {
        switch self {
        case .food: return "餐饮"
        case .shopping: return "购物"
        case .transport: return "交通"
        case .housing: return "住房"
        case .fun: return "娱乐"
        case .medical: return "医疗"
        case .study: return "学习"
        case .phone: return "通讯"
        case .social: return "人情"
        case .otherExpense: return "其他"
        case .salary: return "工资"
        case .bonus: return "奖金"
        case .investment: return "理财"
        case .sideJob: return "兼职"
        case .gift: return "红包"
        case .otherIncome: return "其他"
        }
    }

    var symbol: String {
        switch self {
        case .food: return "fork.knife"
        case .shopping: return "bag.fill"
        case .transport: return "car.fill"
        case .housing: return "house.fill"
        case .fun: return "gamecontroller.fill"
        case .medical: return "stethoscope"
        case .study: return "book.fill"
        case .phone: return "phone.fill"
        case .social: return "person.2.fill"
        case .otherExpense, .otherIncome: return "ellipsis"
        case .salary: return "banknote.fill"
        case .bonus: return "trophy.fill"
        case .investment: return "chart.line.uptrend.xyaxis"
        case .sideJob: return "briefcase.fill"
        case .gift: return "gift.fill"
        }
    }

    var color: Color {
        switch self {
        case .food: return Color(red: 0.93, green: 0.49, blue: 0.22)
        case .shopping: return Color(red: 0.86, green: 0.33, blue: 0.49)
        case .transport: return Color(red: 0.24, green: 0.54, blue: 0.85)
        case .housing: return Color(red: 0.55, green: 0.43, blue: 0.80)
        case .fun: return Color(red: 0.80, green: 0.62, blue: 0.12)
        case .medical: return Color(red: 0.83, green: 0.27, blue: 0.27)
        case .study: return Color(red: 0.16, green: 0.62, blue: 0.62)
        case .phone: return Color(red: 0.36, green: 0.65, blue: 0.33)
        case .social: return Color(red: 0.68, green: 0.42, blue: 0.30)
        case .otherExpense, .otherIncome: return Color(red: 0.50, green: 0.54, blue: 0.57)
        case .salary: return Color(red: 0.12, green: 0.58, blue: 0.42)
        case .bonus: return Color(red: 0.85, green: 0.62, blue: 0.14)
        case .investment: return Color(red: 0.24, green: 0.54, blue: 0.85)
        case .sideJob: return Color(red: 0.55, green: 0.43, blue: 0.80)
        case .gift: return Color(red: 0.86, green: 0.31, blue: 0.29)
        }
    }
}

@Model
final class Entry {
    // 金额以分为单位保存，避免小数误差
    var cents: Int64
    var categoryRaw: String
    var date: Date
    var note: String

    init(cents: Int64, category: EntryCategory, date: Date, note: String) {
        self.cents = cents
        self.categoryRaw = category.rawValue
        self.date = date
        self.note = note
    }

    var category: EntryCategory { EntryCategory(rawValue: categoryRaw) ?? .otherExpense }
    var kind: EntryKind { category.kind }
}

enum Money {
    static func text(_ cents: Int64) -> String {
        let value = cents < 0 ? -cents : cents
        let fraction = value % 100
        var grouped = ""
        for (index, digit) in String(value / 100).reversed().enumerated() {
            if index > 0 && index % 3 == 0 { grouped = "," + grouped }
            grouped = String(digit) + grouped
        }
        let tail = fraction < 10 ? "0\(fraction)" : "\(fraction)"
        return (cents < 0 ? "-" : "") + "¥" + grouped + "." + tail
    }

    static func signed(_ entry: Entry) -> String {
        (entry.kind == .income ? "+" : "-") + text(entry.cents)
    }

    static func plain(_ cents: Int64) -> String {
        let fraction = cents % 100
        if fraction == 0 { return "\(cents / 100)" }
        return "\(cents / 100)." + (fraction < 10 ? "0\(fraction)" : "\(fraction)")
    }

    /// 只保留数字和一个小数点，最多九位整数、两位小数
    static func sanitize(_ input: String) -> String {
        var whole = ""
        var fraction = ""
        var hasPoint = false
        for character in input {
            if "0123456789".contains(character) {
                if hasPoint {
                    if fraction.count < 2 { fraction.append(character) }
                } else if whole.count < 9 {
                    whole.append(character)
                }
            } else if character == "." || character == "。" {
                hasPoint = true
            }
        }
        return hasPoint ? whole + "." + fraction : whole
    }

    static func cents(from input: String) -> Int64 {
        let parts = sanitize(input).split(separator: ".", omittingEmptySubsequences: false)
        let whole = parts.first.flatMap { Int64(String($0)) } ?? 0
        var fraction = parts.count > 1 ? String(parts[1]) : ""
        while fraction.count < 2 { fraction += "0" }
        return whole * 100 + (Int64(fraction) ?? 0)
    }
}

enum Month {
    static func start(of date: Date) -> Date {
        let calendar = Calendar.current
        return calendar.date(from: calendar.dateComponents([.year, .month], from: date)) ?? date
    }

    static func shift(_ date: Date, by value: Int) -> Date {
        Calendar.current.date(byAdding: .month, value: value, to: start(of: date)) ?? date
    }

    static func contains(_ date: Date, month: Date) -> Bool {
        start(of: date) == start(of: month)
    }

    static func title(_ date: Date) -> String {
        let parts = Calendar.current.dateComponents([.year, .month], from: date)
        return "\(parts.year ?? 0)年\(parts.month ?? 0)月"
    }

    static func dayTitle(_ date: Date) -> String {
        let calendar = Calendar.current
        let parts = calendar.dateComponents([.month, .day, .weekday], from: date)
        let names = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"]
        let weekday = names[max(0, min(6, (parts.weekday ?? 1) - 1))]
        let day = "\(parts.month ?? 0)月\(parts.day ?? 0)日"
        return day + " " + (calendar.isDateInToday(date) ? "今天" : weekday)
    }
}

extension Array where Element == Entry {
    func total(_ kind: EntryKind) -> Int64 {
        reduce(Int64(0)) { $1.kind == kind ? $0 + $1.cents : $0 }
    }
}
