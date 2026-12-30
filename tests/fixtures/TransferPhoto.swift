import Foundation
import PhotosUI
import SwiftUI
import UIKit

@main
struct TransferApp: App {
    var body: some Scene { WindowGroup { TransferView() } }
}

struct TransferView: View {
    @State private var picked: PhotosPickerItem?
    @AppStorage("image") private var bytes = Data()
    @State private var message = "Ready"
    var body: some View {
        VStack(spacing: 14) {
            PhotosPicker(selection: $picked, matching: .images) {
                Label("Select", systemImage: "photo")
            }
            .task(id: picked) {
                guard let picked else { return }
                do {
                    guard let data = try await picked.loadTransferable(type: Data.self) else { return }
                    bytes = data
                    message = "Done"
                } catch { message = "Unavailable" }
            }
            Text(message)
            if let image = UIImage(data: bytes) {
                Image(uiImage: image).resizable().scaledToFit().frame(width: 130, height: 95)
                Text("\(Int(image.size.width))x\(Int(image.size.height)) · \(bytes.count)")
            } else {
                Text("No image")
            }
            Button("Clear", systemImage: "trash") { bytes = Data() }
        }
    }
}
