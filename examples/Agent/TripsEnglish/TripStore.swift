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
            PackItem(name: "ID / passport", category: .documents),
            PackItem(name: "Change of clothes", category: .clothes),
            PackItem(name: "Phone charger", category: .electronics),
            PackItem(name: "Toothbrush", category: .toiletries),
            PackItem(name: "Medicine", category: .other)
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
        var trip = Trip(name: "Slow days in Kyoto", destination: "Kyoto, Japan", startDate: start(12),
                        dayCount: 4, budget: 3000, theme: .blossom)
        trip.activities = [
            TripActivity(day: 0, minutes: 9 * 60 + 20, title: "Fly to Osaka Kansai", place: "Pudong Airport T2", note: "Arrive two hours early", kind: .transport),
            TripActivity(day: 0, minutes: 15 * 60, title: "Check in to the machiya", place: "Shimogyo", kind: .stay),
            TripActivity(day: 0, minutes: 18 * 60 + 30, title: "Dinner at Nishiki Market", place: "Nishikikoji Street", note: "Tamagoyaki and grilled seafood", kind: .food),
            TripActivity(day: 1, minutes: 7 * 60 + 30, title: "Fushimi Inari Shrine", place: "Fushimi", note: "Go early to avoid the crowds", kind: .sight),
            TripActivity(day: 1, minutes: 12 * 60, title: "Udon lunch", place: "Gion", kind: .food),
            TripActivity(day: 1, minutes: 14 * 60, title: "Kiyomizu-dera and Ninenzaka", place: "Higashiyama", kind: .sight),
            TripActivity(day: 2, minutes: 9 * 60, title: "Arashiyama bamboo grove", place: "Ukyo", kind: .sight),
            TripActivity(day: 2, minutes: 16 * 60, title: "Shop for matcha gifts", place: "Shijo Kawaramachi", kind: .shopping),
            TripActivity(day: 3, minutes: 10 * 60, title: "Walk along the Kamo River", place: "Sanjo Bridge", kind: .other),
            TripActivity(day: 3, minutes: 16 * 60 + 40, title: "Flight home", place: "Kansai Airport T1", kind: .transport)
        ]
        trip.packing = [
            PackItem(name: "Passport", category: .documents, packed: true),
            PackItem(name: "Printed visa", category: .documents, packed: true),
            PackItem(name: "Down jacket", category: .clothes),
            PackItem(name: "Walking shoes", category: .clothes, packed: true),
            PackItem(name: "Plug adapter", category: .electronics),
            PackItem(name: "Power bank", category: .electronics, packed: true),
            PackItem(name: "Hand cream", category: .toiletries),
            PackItem(name: "Folding umbrella", category: .other)
        ]
        trip.expenses = [
            TripExpense(title: "Return flights", amount: 890, kind: .transport),
            TripExpense(title: "Machiya, three nights", amount: 700, kind: .stay),
            TripExpense(title: "Kimono rental deposit", amount: 90, kind: .sight)
        ]
        return trip
    }

    private static func dali() -> Trip {
        var trip = Trip(name: "Lakeside Dali", destination: "Yunnan, China", startDate: start(47),
                        dayCount: 5, budget: 1000, theme: .mountain)
        trip.activities = [
            TripActivity(day: 0, minutes: 11 * 60, title: "Arrive in Dali", place: "Dali Station", kind: .transport),
            TripActivity(day: 0, minutes: 17 * 60, title: "Stroll the old town", place: "Dali Old Town", kind: .sight),
            TripActivity(day: 1, minutes: 9 * 60, title: "Cycle around Erhai Lake", place: "Lakeside path", note: "Bring sunscreen", kind: .sight),
            TripActivity(day: 1, minutes: 12 * 60 + 30, title: "Bai-style lunch", place: "Xizhou", kind: .food)
        ]
        trip.packing = starterPacking()
        trip.expenses = [TripExpense(title: "Train tickets", amount: 170, kind: .transport)]
        return trip
    }

    private static func qingdao() -> Trip {
        var trip = Trip(name: "Weekend by the sea", destination: "Qingdao, China", startDate: start(-40),
                        dayCount: 2, budget: 450, theme: .ocean)
        trip.activities = [
            TripActivity(day: 0, minutes: 10 * 60, title: "Sea view from the pier", place: "Shinan", kind: .sight, done: true),
            TripActivity(day: 1, minutes: 11 * 60 + 30, title: "Seafood lunch", place: "Yingkou Road Market", kind: .food, done: true)
        ]
        trip.packing = starterPacking().map { item in
            var copy = item
            copy.packed = true
            return copy
        }
        trip.expenses = [
            TripExpense(title: "Hotel", amount: 130, kind: .stay),
            TripExpense(title: "Return train tickets", amount: 158, kind: .transport),
            TripExpense(title: "Seafood dinner", amount: 96, kind: .food)
        ]
        return trip
    }
}
