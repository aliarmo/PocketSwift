import Foundation
import SwiftUI

enum PomodoroPhase: String, CaseIterable, Identifiable {
    case focus
    case rest

    var id: String { rawValue }

    var title: String {
        self == .focus ? "专注" : "休息"
    }

    var icon: String {
        self == .focus ? "flame.fill" : "leaf.fill"
    }

    var defaultMinutes: Int {
        self == .focus ? 25 : 5
    }

    var minutesRange: ClosedRange<Int> {
        self == .focus ? 1...90 : 1...30
    }

    var next: PomodoroPhase {
        self == .focus ? .rest : .focus
    }

    var color: Color {
        self == .focus
            ? Color(red: 0.95, green: 0.30, blue: 0.24)
            : Color(red: 0.13, green: 0.65, blue: 0.50)
    }

    var lightColor: Color {
        self == .focus
            ? Color(red: 1.0, green: 0.60, blue: 0.32)
            : Color(red: 0.45, green: 0.84, blue: 0.56)
    }
}

struct DayRecord: Identifiable {
    let id: String
    let label: String
    let count: Int
    let isToday: Bool
}

final class PomodoroTimer: ObservableObject {
    /// 每天完成的番茄数，键为日期
    @Published private(set) var history: [String: Int] = [:]
    @Published private(set) var phase: PomodoroPhase = .focus
    /// 本轮的总时长，开始后不受设置改动影响
    @Published private(set) var total: TimeInterval = 25 * 60
    @Published private(set) var remaining: TimeInterval = 25 * 60
    @Published private(set) var isRunning = false
    @Published private(set) var completedToday = 0
    @Published private(set) var focusMinutesToday = 0
    @Published private(set) var focusMinutes = PomodoroPhase.focus.defaultMinutes
    @Published private(set) var restMinutes = PomodoroPhase.rest.defaultMinutes
    /// 每次计时自然结束时加一，用来触发触感反馈
    @Published private(set) var finishCount = 0

    private var endDate: Date?
    private let countKey = "pomodoro.count"
    private let dayKey = "pomodoro.day"
    private let minutesKey = "pomodoro.minutes"
    private let historyKey = "pomodoro.history"
    private var currentDay = ""

    init() {
        focusMinutes = savedMinutes(for: .focus)
        restMinutes = savedMinutes(for: .rest)
        select(.focus)
        loadHistory()
        refreshToday()
    }

    /// 最近 7 天，从最早一天到今天
    var recentDays: [DayRecord] {
        let calendar = Calendar.current
        let names = ["日", "一", "二", "三", "四", "五", "六"]
        let now = Date()
        return (0..<7).reversed().map { offset in
            let date = calendar.date(byAdding: .day, value: -offset, to: now) ?? now
            let key = dayKey(for: date)
            let weekday = calendar.component(.weekday, from: date)
            return DayRecord(
                id: key,
                label: offset == 0 ? "今天" : "周" + names[(weekday - 1) % 7],
                count: history[key] ?? 0,
                isToday: offset == 0
            )
        }
    }

    private func loadHistory() {
        let defaults = UserDefaults.standard
        if let text = defaults.string(forKey: historyKey),
           let saved = try? JSONDecoder().decode([String: Int].self, from: Data(text.utf8)) {
            history = saved
        }
        // 把旧版本只保存的单日数据并入历史
        if let day = defaults.string(forKey: dayKey), history[day] == nil {
            history[day] = defaults.integer(forKey: countKey)
        }
    }

    private func saveHistory() {
        guard let data = try? JSONEncoder().encode(history) else { return }
        UserDefaults.standard.set(String(decoding: data, as: UTF8.self), forKey: historyKey)
    }

    var progress: Double {
        min(max(1 - remaining / total, 0), 1)
    }

    var hasStarted: Bool {
        remaining < total
    }

    var usesDefaultDurations: Bool {
        PomodoroPhase.allCases.allSatisfy { minutes(for: $0) == $0.defaultMinutes }
    }

    func minutes(for phase: PomodoroPhase) -> Int {
        phase == .focus ? focusMinutes : restMinutes
    }

    func setMinutes(_ value: Int, for target: PomodoroPhase) {
        let range = target.minutesRange
        let minutes = min(max(value, range.lowerBound), range.upperBound)
        if target == .focus {
            focusMinutes = minutes
        } else {
            restMinutes = minutes
        }
        UserDefaults.standard.set(minutes, forKey: durationKey(for: target))
        if target == phase && !isRunning && !hasStarted {
            select(target)
        }
    }

    func restoreDefaultDurations() {
        for phase in PomodoroPhase.allCases {
            setMinutes(phase.defaultMinutes, for: phase)
        }
    }

    private func durationKey(for phase: PomodoroPhase) -> String {
        "pomodoro.duration.\(phase.rawValue)"
    }

    private func savedMinutes(for phase: PomodoroPhase) -> Int {
        let saved = UserDefaults.standard.integer(forKey: durationKey(for: phase))
        return phase.minutesRange.contains(saved) ? saved : phase.defaultMinutes
    }

    var timeText: String {
        let seconds = Int(remaining.rounded(.up))
        return String(format: "%02d:%02d", seconds / 60, seconds % 60)
    }

    func toggle() {
        if isRunning {
            pause()
        } else {
            start()
        }
    }

    func reset() {
        select(phase)
    }

    func select(_ newPhase: PomodoroPhase) {
        isRunning = false
        endDate = nil
        phase = newPhase
        total = TimeInterval(minutes(for: newPhase) * 60)
        remaining = total
    }

    /// 根据结束时刻计算剩余时间，回到前台后依然准确
    func tick() {
        if currentDay != todayKey() {
            refreshToday()
        }
        guard isRunning, let endDate else { return }
        let left = endDate.timeIntervalSinceNow
        if left > 0 {
            remaining = left
        } else {
            finish()
        }
    }

    func refreshToday() {
        let defaults = UserDefaults.standard
        currentDay = todayKey()
        let isToday = defaults.string(forKey: dayKey) == currentDay
        completedToday = isToday ? defaults.integer(forKey: countKey) : 0
        if !isToday {
            focusMinutesToday = 0
        } else if defaults.object(forKey: minutesKey) != nil {
            focusMinutesToday = defaults.integer(forKey: minutesKey)
        } else {
            // 旧数据没有记录时长，当时每个番茄固定 25 分钟
            focusMinutesToday = completedToday * 25
        }
    }

    private func start() {
        endDate = Date().addingTimeInterval(remaining)
        isRunning = true
    }

    private func pause() {
        tick()
        guard isRunning else { return }
        isRunning = false
        endDate = nil
    }

    private func finish() {
        let finished = phase
        let finishedMinutes = Int(total / 60)
        select(finished.next)
        finishCount += 1
        if finished == .focus {
            recordFocus(minutes: finishedMinutes)
            start()
        }
    }

    private func recordFocus(minutes: Int) {
        refreshToday()
        completedToday += 1
        focusMinutesToday += minutes
        history[todayKey()] = completedToday
        saveHistory()
        UserDefaults.standard.set(focusMinutesToday, forKey: minutesKey)
        UserDefaults.standard.set(completedToday, forKey: countKey)
        UserDefaults.standard.set(todayKey(), forKey: dayKey)
    }

    private func todayKey() -> String {
        dayKey(for: Date())
    }

    private func dayKey(for date: Date) -> String {
        let parts = Calendar.current.dateComponents([.year, .month, .day], from: date)
        return "\(parts.year ?? 0)-\(parts.month ?? 0)-\(parts.day ?? 0)"
    }
}
