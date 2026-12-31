import SwiftUI

enum WorkoutKind: String, Codable, CaseIterable, Identifiable {
    case run, walk, cycle, strength, yoga, hiit, stretch

    var id: String { rawValue }

    var name: String {
        switch self {
        case .run: return "Run"
        case .walk: return "Walk"
        case .cycle: return "Ride"
        case .strength: return "Strength"
        case .yoga: return "Yoga"
        case .hiit: return "HIIT"
        case .stretch: return "Stretch"
        }
    }

    var symbol: String {
        switch self {
        case .run: return "figure.run"
        case .walk: return "figure.walk"
        case .cycle: return "figure.outdoor.cycle"
        case .strength: return "dumbbell.fill"
        case .yoga: return "figure.mind.and.body"
        case .hiit: return "flame.fill"
        case .stretch: return "figure.cooldown"
        }
    }

    var color: Color {
        switch self {
        case .run: return Theme.move
        case .walk: return Theme.time
        case .cycle: return Theme.count
        case .strength: return .indigo
        case .yoga: return .purple
        case .hiit: return .orange
        case .stretch: return .teal
        }
    }

    /// Rough kcal burned per minute
    var caloriesPerMinute: Double {
        switch self {
        case .run: return 10
        case .walk: return 4
        case .cycle: return 8
        case .strength: return 6
        case .yoga: return 3
        case .hiit: return 11
        case .stretch: return 2.5
        }
    }

    func estimatedCalories(minutes: Int) -> Int {
        Int((caloriesPerMinute * Double(minutes)).rounded())
    }
}

struct Workout: Codable, Identifiable, Equatable {
    var id = UUID()
    var kind: WorkoutKind
    var minutes: Int
    var calories: Int
    var date: Date
    var note: String
}

enum WorkoutStorage {
    static let key = "workouts"

    static func decode(_ json: String) -> [Workout] {
        guard let data = json.data(using: .utf8),
              let items = try? JSONDecoder().decode([Workout].self, from: data) else { return [] }
        return items.sorted { $0.date > $1.date }
    }

    static func encode(_ workouts: [Workout]) -> String {
        guard let data = try? JSONEncoder().encode(workouts) else { return "[]" }
        return String(data: data, encoding: .utf8) ?? "[]"
    }

    static func saving(_ workout: Workout, in json: String) -> String {
        var items = decode(json)
        if let index = items.firstIndex(where: { $0.id == workout.id }) {
            items[index] = workout
        } else {
            items.append(workout)
        }
        return encode(items)
    }

    static func deleting(_ workout: Workout, in json: String) -> String {
        encode(decode(json).filter { $0.id != workout.id })
    }

    static func samples(now: Date = Date()) -> [Workout] {
        let calendar = Calendar.current
        let today = calendar.startOfDay(for: now)

        func make(_ daysAgo: Int, _ hour: Int, _ kind: WorkoutKind, _ minutes: Int, _ note: String) -> Workout {
            var date = max(today, now.addingTimeInterval(-3600))
            if daysAgo > 0 {
                let day = calendar.date(byAdding: .day, value: -daysAgo, to: today) ?? today
                date = calendar.date(byAdding: .hour, value: hour, to: day) ?? day
            }
            return Workout(kind: kind, minutes: minutes,
                           calories: kind.estimatedCalories(minutes: minutes),
                           date: date, note: note)
        }

        return [
            make(0, 0, .run, 25, "Easy run"),
            make(1, 19, .strength, 45, "Upper body"),
            make(2, 7, .cycle, 30, ""),
            make(3, 20, .yoga, 40, "Wind down"),
            make(5, 18, .hiit, 20, ""),
            make(6, 9, .walk, 50, "Walk in the park")
        ]
    }
}

struct DayTotal: Identifiable {
    let date: Date
    let label: String
    let minutes: Int
    let isToday: Bool
    var id: Date { date }
}

enum WorkoutStats {
    /// Minutes per day, Monday to Sunday
    static func week(_ workouts: [Workout], now: Date) -> [DayTotal] {
        let calendar = Calendar.current
        let today = calendar.startOfDay(for: now)
        let offset = (calendar.component(.weekday, from: today) + 5) % 7
        let labels = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
        return labels.indices.map { index in
            let day = calendar.date(byAdding: .day, value: index - offset, to: today) ?? today
            let total = workouts
                .filter { calendar.isDate($0.date, inSameDayAs: day) }
                .reduce(0) { $0 + $1.minutes }
            return DayTotal(date: day, label: labels[index], minutes: total, isToday: index == offset)
        }
    }

    static func dateText(_ date: Date) -> String {
        let calendar = Calendar.current
        let parts = calendar.dateComponents([.month, .day, .hour, .minute], from: date)
        let time = String(format: "%02d:%02d", parts.hour ?? 0, parts.minute ?? 0)
        if calendar.isDateInToday(date) { return "Today \(time)" }
        if calendar.isDateInYesterday(date) { return "Yesterday \(time)" }
        let months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
        return "\(months[(parts.month ?? 1) - 1]) \(parts.day ?? 1), \(time)"
    }
}
