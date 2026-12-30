import SwiftUI
import UIKit

struct PhotoSource: UIViewControllerRepresentable {
    let camera: Bool
    @Binding var image: UIImage?
    @Binding var showing: Bool

    func makeCoordinator() -> Coordinator { Coordinator(owner: self) }

    func makeUIViewController(context: Context) -> UIImagePickerController {
        let picker = UIImagePickerController()
        picker.sourceType = camera ? .camera : .photoLibrary
        picker.delegate = context.coordinator
        return picker
    }

    func updateUIViewController(_ picker: UIImagePickerController, context: Context) {}

    final class Coordinator: NSObject, UINavigationControllerDelegate, UIImagePickerControllerDelegate {
        let owner: PhotoSource
        init(owner: PhotoSource) { self.owner = owner }

        func imagePickerController(
            _ picker: UIImagePickerController,
            didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]
        ) {
            owner.image = info[.originalImage] as? UIImage
            owner.showing = false
        }

        func imagePickerControllerDidCancel(_ picker: UIImagePickerController) {
            owner.showing = false
        }
    }
}
