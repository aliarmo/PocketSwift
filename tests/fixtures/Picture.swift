import SwiftUI

@main
struct PictureTest: App {
    var body: some Scene {
        WindowGroup {
            VStack {
                Image("Mark").resizable().scaledToFit().frame(width: 160, height: 160)
                Text("Bundled picture")
            }
        }
    }
}
