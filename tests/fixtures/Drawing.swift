import SwiftUI

@main
struct TestApp: App {
    var body: some Scene { WindowGroup { Plot() } }
}
struct Plot: View {
    @State var dense = true
    @GestureState private var shift = CGSize.zero
    var body: some View {
        VStack {
            Button(dense ? "Simplify" : "Fill") {
                withAnimation(.easeInOut(duration: 0.2)) { dense.toggle() }
            }
            Canvas { context, size in
                for i in 0..<(dense ? 400 : 1) {
                    let x = Double(i % 20) * size.width / 20
                    let y = Double(i / 20) * size.height / 20
                    let rect = CGRect(x: x, y: y, width: 8, height: 8)
                    context.fill(i % 2 == 0 ? Path(rect) : Path(ellipseIn: rect), with: .color(.pink))
                }
                if !dense {
                    let triangle = Path { path in
                        path.move(to: CGPoint(x: 0, y: 200))
                        path.addLine(to: CGPoint(x: 100, y: 0))
                        path.addLine(to: CGPoint(x: 200, y: 200))
                        path.closeSubpath()
                    }
                    context.fill(triangle, with: .color(.green))
                }
            }.frame(width: 200, height: 200)
            Circle().fill(.orange).frame(width: 64, height: 64)
                .offset(shift).opacity(dense ? 1 : 0.6)
                .gesture(
                    DragGesture(minimumDistance: 0).updating($shift) { drag, value, _ in
                        value = drag.translation
                    })
        }
    }
}
