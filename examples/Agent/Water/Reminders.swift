import Foundation
import UserNotifications

enum Reminders {
    /// 每天的提醒时间，以当天零点起的分钟数表示。
    static func times(startHour: Int, endHour: Int, interval: Int) -> [Int] {
        guard interval > 0, endHour >= startHour else { return [] }
        return Array(stride(from: startHour * 60, through: endHour * 60, by: interval))
    }

    static func requestPermission() async -> Bool {
        do {
            return try await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound])
        } catch {
            return false
        }
    }

    static func cancel() {
        UNUserNotificationCenter.current().removeAllPendingNotificationRequests()
    }

    static func schedule(startHour: Int, endHour: Int, interval: Int) {
        cancel()
        for minutes in times(startHour: startHour, endHour: endHour, interval: interval) {
            let content = UNMutableNotificationContent()
            content.title = "该喝水了"
            content.body = "喝一杯水，再记上一笔。"
            content.sound = .default

            var components = DateComponents()
            components.hour = minutes / 60
            components.minute = minutes % 60
            let trigger = UNCalendarNotificationTrigger(dateMatching: components, repeats: true)
            let request = UNNotificationRequest(identifier: "water-\(minutes)", content: content, trigger: trigger)
            UNUserNotificationCenter.current().add(request, withCompletionHandler: nil)
        }
    }
}
