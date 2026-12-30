import CoreLocation
import SwiftUI
import UIKit

@main
struct FieldNotesApp: App {
    var body: some Scene { WindowGroup { FieldNote() } }
}

struct FieldNote: View {
    @State private var showing = false
    @State private var camera = false
    @State private var image: UIImage? = nil
    @State private var note = ""
    @StateObject private var gps = Position()

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            Text("Field notes").font(.largeTitle).bold()
            Text("OBSERVATION   /   01").font(.caption).bold().foregroundStyle(.secondary)
            if let image = image {
                PhotoDetail(image: image)
            } else {
                VStack(spacing: 12) {
                    Text("No photo yet").font(.title2).bold()
                    Text("Choose a photo or take one.").font(.subheadline)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .foregroundStyle(.white).background(.teal).cornerRadius(24)
            }
            HStack {
                Button("Photos") {
                    camera = false
                    showing = true
                }.buttonStyle(.borderedProminent)
                Button("Camera") {
                    camera = true
                    showing = true
                }.buttonStyle(.bordered)
                    .disabled(!UIImagePickerController.isSourceTypeAvailable(.camera))
                Spacer()
                if image != nil {
                    Button("Remove") { image = nil }
                }
            }
            TextField("What did you notice?", text: $note)
            Divider()
            Text(gps.label).font(.subheadline).foregroundStyle(.secondary)
            Button("Add location") { gps.locate() }
        }.padding(22)
            .sheet(isPresented: $showing) {
                PhotoSource(camera: camera, image: $image, showing: $showing)
            }
    }
}

struct PhotoDetail: View {
    let image: UIImage
    @State private var zoom: CGFloat = 1
    @GestureState private var pinch: CGFloat = 1
    @State private var angle = Angle.zero
    @GestureState private var turn = Angle.zero

    var body: some View {
        Image(uiImage: image).resizable().scaledToFill()
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .scaleEffect(min(5, max(1, zoom * pinch)))
            .rotationEffect(angle + turn)
            .clipped().cornerRadius(24)
            .gesture(
                MagnifyGesture().updating($pinch) { change, delta, _ in
                    delta = change.magnification
                }.onEnded { change in
                    zoom = min(5, max(1, zoom * change.magnification))
                }
            )
            .simultaneousGesture(
                RotateGesture().updating($turn) { change, delta, _ in
                    delta = change.rotation
                }.onEnded { change in angle += change.rotation }
            )
            .onTapGesture(count: 2) { zoom = zoom > 1 ? 1 : 2 }
            .onLongPressGesture {
                angle = .zero
                zoom = 1
            }
    }
}
