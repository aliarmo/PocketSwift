import SwiftUI

@main
struct MyApp: App {
    var body: some Scene {
        WindowGroup {
            HomeView()
                .tint(Theme.move)
        }
    }
}

enum Theme {
    static let move = Color(red: 0.95, green: 0.27, blue: 0.33)
    static let time = Color(red: 0.16, green: 0.70, blue: 0.42)
    static let count = Color(red: 0.12, green: 0.58, blue: 0.90)
    static let background = Color(uiColor: .systemGroupedBackground)
    static let card = Color(uiColor: .secondarySystemGroupedBackground)
}
