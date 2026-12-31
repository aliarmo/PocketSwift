import SwiftUI

enum RecipeCategory: String, CaseIterable, Identifiable {
    case home = "Classics"
    case veggie = "Veggie"
    case soup = "Soups"
    case staple = "Staples"
    case dessert = "Desserts"

    var id: String { rawValue }

    var color: Color {
        switch self {
        case .home: return Color(red: 0.76, green: 0.27, blue: 0.21)
        case .veggie: return Color(red: 0.20, green: 0.48, blue: 0.32)
        case .soup: return Color(red: 0.16, green: 0.43, blue: 0.54)
        case .staple: return Color(red: 0.67, green: 0.42, blue: 0.09)
        case .dessert: return Color(red: 0.62, green: 0.29, blue: 0.45)
        }
    }
}

struct Ingredient {
    let name: String
    let amount: Double?
    let unit: String

    init(_ name: String, _ amount: Double, _ unit: String) {
        self.name = name
        self.amount = amount
        self.unit = unit
    }

    /// Ingredients without an exact amount
    init(_ name: String) {
        self.name = name
        self.amount = nil
        self.unit = "to taste"
    }

    func text(scale: Double) -> String {
        guard let amount else { return unit }
        let value = (amount * scale * 10).rounded() / 10
        let whole = value.rounded()
        let number = abs(value - whole) < 0.05 ? String(Int(whole)) : String(value)
        return unit.isEmpty ? number : number + " " + unit
    }
}

struct Topping {
    enum Shape { case chunk, round, sliver, strand }

    let shape: Shape
    let color: Color
    let count: Int
    let size: Double

    init(_ shape: Shape, _ color: Color, _ count: Int, _ size: Double) {
        self.shape = shape
        self.color = color
        self.count = count
        self.size = size
    }
}

struct Recipe: Identifiable {
    let id: String
    let name: String
    let category: RecipeCategory
    let summary: String
    let minutes: Int
    let difficulty: String
    let servings: Int
    let base: Color
    let toppings: [Topping]
    let ingredients: [Ingredient]
    let steps: [String]
}

/// Stores a set of IDs as a JSON string for AppStorage
enum IDSet {
    static func decode(_ text: String) -> Set<String> {
        guard let data = text.data(using: .utf8),
              let list = try? JSONDecoder().decode([String].self, from: data) else { return [] }
        return Set(list)
    }

    static func encode(_ ids: Set<String>) -> String {
        guard let data = try? JSONEncoder().encode(ids.sorted()),
              let text = String(data: data, encoding: .utf8) else { return "[]" }
        return text
    }

    static func toggling(_ id: String, in text: String) -> String {
        var ids = decode(text)
        if ids.contains(id) {
            ids.remove(id)
        } else {
            ids.insert(id)
        }
        return encode(ids)
    }
}

enum Theme {
    static func page(_ scheme: ColorScheme) -> Color {
        scheme == .dark ? Color(red: 0.07, green: 0.09, blue: 0.09) : Color(red: 0.93, green: 0.95, blue: 0.95)
    }

    static func card(_ scheme: ColorScheme) -> Color {
        scheme == .dark ? Color(red: 0.13, green: 0.16, blue: 0.16) : Color.white
    }
}
