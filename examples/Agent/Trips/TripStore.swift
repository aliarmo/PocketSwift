import SwiftUI

final class TripStore: ObservableObject {
    @Published var trips: [Trip] = []
    private var loaded = false

    func load(from json: String) {
        guard !loaded else { return }
        loaded = true
        if let data = json.data(using: .utf8),
           let decoded = try? JSONDecoder().decode([Trip].self, from: data) {
            trips = decoded
        } else {
            trips = SampleData.trips()
        }
    }

    func encoded() -> String? {
        guard let data = try? JSONEncoder().encode(trips) else { return nil }
        return String(data: data, encoding: .utf8)
    }

    func binding(for trip: Trip) -> Binding<Trip> {
        Binding(
            get: { self.trips.first { $0.id == trip.id } ?? trip },
            set: { self.save($0) }
        )
    }

    func save(_ trip: Trip) {
        if let index = trips.firstIndex(where: { $0.id == trip.id }) {
            trips[index] = trip
        }
    }

    func add(_ trip: Trip) {
        trips.append(trip)
    }

    func delete(_ id: UUID) {
        trips.removeAll { $0.id == id }
    }
}

enum SampleData {
    static func starterPacking() -> [PackItem] {
        [
            PackItem(name: "身份证 / 护照", category: .documents),
            PackItem(name: "换洗衣物", category: .clothes),
            PackItem(name: "手机充电器", category: .electronics),
            PackItem(name: "牙刷牙膏", category: .toiletries),
            PackItem(name: "常用药品", category: .other)
        ]
    }

    static func trips() -> [Trip] {
        [kyoto(), dali(), qingdao()]
    }

    private static func start(_ offset: Int) -> Date {
        let today = Calendar.current.startOfDay(for: Date())
        return Calendar.current.date(byAdding: .day, value: offset, to: today) ?? today
    }

    private static func kyoto() -> Trip {
        var trip = Trip(name: "京都慢行", destination: "日本 · 京都", startDate: start(12),
                        dayCount: 4, budget: 9000, theme: .blossom)
        trip.activities = [
            TripActivity(day: 0, minutes: 9 * 60 + 20, title: "飞往大阪关西", place: "浦东机场 T2", note: "提前两小时到机场", kind: .transport),
            TripActivity(day: 0, minutes: 15 * 60, title: "入住町屋旅馆", place: "下京区", kind: .stay),
            TripActivity(day: 0, minutes: 18 * 60 + 30, title: "锦市场晚餐", place: "锦小路通", note: "玉子烧和烤海鲜", kind: .food),
            TripActivity(day: 1, minutes: 7 * 60 + 30, title: "伏见稻荷大社", place: "伏见区", note: "早到可以避开人群", kind: .sight),
            TripActivity(day: 1, minutes: 12 * 60, title: "乌冬午餐", place: "祇园", kind: .food),
            TripActivity(day: 1, minutes: 14 * 60, title: "清水寺与二年坂", place: "东山区", kind: .sight),
            TripActivity(day: 2, minutes: 9 * 60, title: "岚山竹林", place: "右京区", kind: .sight),
            TripActivity(day: 2, minutes: 16 * 60, title: "挑选抹茶伴手礼", place: "四条河原町", kind: .shopping),
            TripActivity(day: 3, minutes: 10 * 60, title: "鸭川散步", place: "三条大桥", kind: .other),
            TripActivity(day: 3, minutes: 16 * 60 + 40, title: "返程航班", place: "关西机场 T1", kind: .transport)
        ]
        trip.packing = [
            PackItem(name: "护照", category: .documents, packed: true),
            PackItem(name: "签证打印件", category: .documents, packed: true),
            PackItem(name: "羽绒服", category: .clothes),
            PackItem(name: "舒适步行鞋", category: .clothes, packed: true),
            PackItem(name: "转换插头", category: .electronics),
            PackItem(name: "充电宝", category: .electronics, packed: true),
            PackItem(name: "护手霜", category: .toiletries),
            PackItem(name: "折叠伞", category: .other)
        ]
        trip.expenses = [
            TripExpense(title: "往返机票", amount: 2680, kind: .transport),
            TripExpense(title: "町屋旅馆三晚", amount: 2100, kind: .stay),
            TripExpense(title: "和服体验订金", amount: 260, kind: .sight)
        ]
        return trip
    }

    private static func dali() -> Trip {
        var trip = Trip(name: "苍山洱海", destination: "云南 · 大理", startDate: start(47),
                        dayCount: 5, budget: 5000, theme: .mountain)
        trip.activities = [
            TripActivity(day: 0, minutes: 11 * 60, title: "抵达大理站", place: "大理站", kind: .transport),
            TripActivity(day: 0, minutes: 17 * 60, title: "古城闲逛", place: "大理古城", kind: .sight),
            TripActivity(day: 1, minutes: 9 * 60, title: "洱海骑行", place: "生态廊道", note: "记得防晒", kind: .sight),
            TripActivity(day: 1, minutes: 12 * 60 + 30, title: "白族风味午餐", place: "喜洲古镇", kind: .food)
        ]
        trip.packing = starterPacking()
        trip.expenses = [TripExpense(title: "高铁票", amount: 860, kind: .transport)]
        return trip
    }

    private static func qingdao() -> Trip {
        var trip = Trip(name: "海边周末", destination: "山东 · 青岛", startDate: start(-40),
                        dayCount: 2, budget: 1800, theme: .ocean)
        trip.activities = [
            TripActivity(day: 0, minutes: 10 * 60, title: "栈桥看海", place: "市南区", kind: .sight, done: true),
            TripActivity(day: 1, minutes: 11 * 60 + 30, title: "海鲜午餐", place: "营口路市场", kind: .food, done: true)
        ]
        trip.packing = starterPacking().map { item in
            var copy = item
            copy.packed = true
            return copy
        }
        trip.expenses = [
            TripExpense(title: "酒店", amount: 520, kind: .stay),
            TripExpense(title: "往返车票", amount: 630, kind: .transport),
            TripExpense(title: "海鲜大餐", amount: 386, kind: .food)
        ]
        return trip
    }
}
