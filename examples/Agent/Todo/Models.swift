import Foundation

enum TodoPriority: Int, CaseIterable, Identifiable, Codable {
    case low = 0
    case medium = 1
    case high = 2

    var id: Int { rawValue }

    var title: String {
        switch self {
        case .low: return "低"
        case .medium: return "中"
        case .high: return "高"
        }
    }
}

struct TodoItem: Identifiable, Codable, Equatable {
    var id = UUID()
    var title: String
    var isDone = false
    var createdAt = Date()
    var priority: TodoPriority = .medium
    var dueDate: Date? = nil

    var isOverdue: Bool {
        guard let dueDate, !isDone else { return false }
        return dueDate < Calendar.current.startOfDay(for: Date())
    }
}

extension TodoItem {
    private enum CodingKeys: String, CodingKey {
        case id, title, isDone, createdAt, priority, dueDate
    }

    // 旧版本保存的数据没有优先级和截止日期，缺失时使用默认值。
    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        let id = try container.decode(UUID.self, forKey: .id)
        let title = try container.decode(String.self, forKey: .title)
        let isDone = try container.decode(Bool.self, forKey: .isDone)
        let createdAt = try container.decode(Date.self, forKey: .createdAt)
        let priority = try container.decodeIfPresent(TodoPriority.self, forKey: .priority) ?? .medium
        let dueDate = try container.decodeIfPresent(Date.self, forKey: .dueDate)
        self.init(id: id, title: title, isDone: isDone, createdAt: createdAt, priority: priority, dueDate: dueDate)
    }

    /// 未完成在前；按截止日期从早到晚，无日期排最后；同一天按优先级从高到低。
    static func comesBefore(_ a: TodoItem, _ b: TodoItem) -> Bool {
        if a.isDone != b.isDone { return !a.isDone }
        let calendar = Calendar.current
        let dayA = a.dueDate.map { calendar.startOfDay(for: $0) } ?? Date.distantFuture
        let dayB = b.dueDate.map { calendar.startOfDay(for: $0) } ?? Date.distantFuture
        if dayA != dayB { return dayA < dayB }
        if a.priority != b.priority { return a.priority.rawValue > b.priority.rawValue }
        return a.createdAt > b.createdAt
    }
}

enum DueDate {
    static func daysFromToday(_ days: Int) -> Date {
        let calendar = Calendar.current
        let today = calendar.startOfDay(for: Date())
        return calendar.date(byAdding: .day, value: days, to: today) ?? today
    }

    static func label(_ date: Date) -> String {
        let calendar = Calendar.current
        if calendar.isDate(date, inSameDayAs: daysFromToday(0)) { return "今天" }
        if calendar.isDate(date, inSameDayAs: daysFromToday(1)) { return "明天" }
        if calendar.isDate(date, inSameDayAs: daysFromToday(-1)) { return "昨天" }
        let parts = calendar.dateComponents([.year, .month, .day], from: date)
        let text = "\(parts.month ?? 1)月\(parts.day ?? 1)日"
        let thisYear = calendar.component(.year, from: Date())
        if let year = parts.year, year != thisYear { return "\(year)年" + text }
        return text
    }
}

enum TodoFilter: String, CaseIterable, Identifiable {
    case all = "全部"
    case active = "未完成"
    case done = "已完成"

    var id: String { rawValue }
}

enum TodoCoder {
    static func decode(_ json: String) -> [TodoItem] {
        guard let data = json.data(using: .utf8),
              let items = try? JSONDecoder().decode([TodoItem].self, from: data) else {
            return []
        }
        return items
    }

    static func encode(_ items: [TodoItem]) -> String? {
        guard let data = try? JSONEncoder().encode(items) else { return nil }
        return String(data: data, encoding: .utf8)
    }
}
