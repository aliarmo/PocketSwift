import SwiftUI

/// 用 yyyyMMdd 整数表示某一天，避免时分秒带来的误差
enum Day {
    static func key(_ date: Date) -> Int {
        let c = Calendar.current.dateComponents([.year, .month, .day], from: date)
        return (c.year ?? 2000) * 10000 + (c.month ?? 1) * 100 + (c.day ?? 1)
    }

    static func date(_ key: Int) -> Date {
        var c = DateComponents()
        c.year = key / 10000
        c.month = key / 100 % 100
        c.day = key % 100
        c.hour = 12
        return Calendar.current.date(from: c) ?? Date()
    }

    static func add(_ days: Int, to key: Int) -> Int {
        let moved = Calendar.current.date(byAdding: .day, value: days, to: date(key))
        return Day.key(moved ?? date(key))
    }

    /// 0 = 周一 … 6 = 周日
    static func weekdayIndex(_ key: Int) -> Int {
        (Calendar.current.component(.weekday, from: date(key)) + 5) % 7
    }

    static let weekdayNames = ["一", "二", "三", "四", "五", "六", "日"]

    static func title(_ key: Int) -> String {
        "\(key / 100 % 100)月\(key % 100)日 周\(weekdayNames[weekdayIndex(key)])"
    }

    /// month 为 yyyyMM
    static func days(inMonth month: Int) -> [Int] {
        let first = month * 100 + 1
        let count = Calendar.current.range(of: .day, in: .month, for: date(first))?.count ?? 30
        return (0..<count).map { first + $0 }
    }

    static func shift(month: Int, by value: Int) -> Int {
        let total = (month / 100) * 12 + (month % 100 - 1) + value
        return (total / 12) * 100 + total % 12 + 1
    }
}

struct Habit: Identifiable, Codable, Equatable {
    var id = UUID()
    var name: String
    var icon: String
    var colorIndex: Int
    var created: Int
    var done: Set<Int> = []

    var color: Color { Theme.palette[colorIndex % Theme.palette.count] }

    /// 习惯的起始日，补打更早的日期时会随之提前
    var start: Int { min(created, done.min() ?? created) }

    func currentStreak(today: Int) -> Int {
        var day = done.contains(today) ? today : Day.add(-1, to: today)
        var count = 0
        while done.contains(day) {
            count += 1
            day = Day.add(-1, to: day)
        }
        return count
    }

    var bestStreak: Int {
        var best = 0
        var run = 0
        var expected = 0
        for day in done.sorted() {
            run = day == expected ? run + 1 : 1
            best = max(best, run)
            expected = Day.add(1, to: day)
        }
        return best
    }
}

struct Tally {
    var done = 0
    var total = 0
    var rate: Double { total == 0 ? 0 : Double(done) / Double(total) }
    var isPerfect: Bool { total > 0 && done == total }
}

@Observable
final class HabitStore {
    private static let storageKey = "habits.v1"

    var habits: [Habit] = []
    var today: Int = Day.key(Date())

    init() {
        if let text = UserDefaults.standard.string(forKey: Self.storageKey),
           let saved = try? JSONDecoder().decode([Habit].self, from: Data(text.utf8)) {
            habits = saved
        } else {
            let now = Day.key(Date())
            habits = [
                Habit(name: "喝够八杯水", icon: "drop.fill", colorIndex: 1, created: now),
                Habit(name: "阅读 20 分钟", icon: "book.fill", colorIndex: 2, created: now),
                Habit(name: "运动", icon: "figure.run", colorIndex: 0, created: now)
            ]
        }
    }

    func refreshToday() {
        let now = Day.key(Date())
        if now != today { today = now }
    }

    func toggle(_ id: UUID, on day: Int) {
        guard day <= today, let index = habits.firstIndex(where: { $0.id == id }) else { return }
        if habits[index].done.contains(day) {
            habits[index].done.remove(day)
        } else {
            habits[index].done.insert(day)
        }
        save()
    }

    func upsert(_ habit: Habit) {
        if let index = habits.firstIndex(where: { $0.id == habit.id }) {
            habits[index] = habit
        } else {
            habits.append(habit)
        }
        save()
    }

    func delete(_ id: UUID) {
        habits.removeAll { $0.id == id }
        save()
    }

    func newHabit() -> Habit {
        Habit(name: "", icon: Theme.icons[habits.count % Theme.icons.count],
              colorIndex: habits.count % Theme.palette.count, created: today)
    }

    /// 某一天的完成情况，只计入当天已经开始的习惯
    func tally(on day: Int, habitID: UUID? = nil) -> Tally {
        var result = Tally()
        guard day <= today else { return result }
        for habit in habits where habitID == nil || habit.id == habitID {
            if habit.start <= day { result.total += 1 }
            if habit.done.contains(day) { result.done += 1 }
        }
        return result
    }

    func tally(month: Int, habitID: UUID? = nil) -> Tally {
        var result = Tally()
        for day in Day.days(inMonth: month) {
            let t = tally(on: day, habitID: habitID)
            result.done += t.done
            result.total += t.total
        }
        return result
    }

    func perfectDays(month: Int) -> Int {
        Day.days(inMonth: month).filter { tally(on: $0).isPerfect }.count
    }

    private func save() {
        guard let data = try? JSONEncoder().encode(habits) else { return }
        UserDefaults.standard.set(String(decoding: data, as: UTF8.self), forKey: Self.storageKey)
    }
}
