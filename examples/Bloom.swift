import SwiftUI

@main
struct BloomApp: App {
    var body: some Scene { WindowGroup { Bloom() } }
}

struct Bloom: View {
    @State private var playing = true
    @State private var angle = 0.0
    @State private var reversed = false

    var body: some View {
        let petals = 7              // @tune 3...15
        let twist = 0.76            // @tune -1.5...1.5 step 0.02
        let layers = 62             // @tune 10...100 step 2
        let palette = 0             // @tune Solar | Tidal | Orchid | Grove
        let names = ["Solar flare", "Tidal pool", "Wild orchid", "Citrus grove"]
        let accent: Color = [Color(red: 0.79, green: 0.25, blue: 0.10), .indigo, .purple, .green][palette]

        VStack(alignment: .leading, spacing: 18) {
            HStack {
                Text("Bloom").font(.largeTitle).bold()
                Spacer()
                Text("STUDY   /   0\(palette + 1)").font(.caption).bold().foregroundStyle(.secondary)
            }
            GeometryReader { box in
                TimelineView(.animation(minimumInterval: 1.0 / 60, paused: !playing)) { tick in
                    Canvas { context, size in
                        let t = tick.date.timeIntervalSinceReferenceDate
                        let turn = playing ? sin(t * 0.7) * 0.21 : 0.0
                        let rotation = playing ? sin(t * 0.34) * 0.33 : 0.0
                        draw(&context, size, petals, layers, twist + turn, angle + rotation, palette)
                    }
                    .frame(width: box.size.width, height: box.size.height)
                    .contentShape(Rectangle())
                    .gesture(DragGesture(minimumDistance: 0).onChanged { touch in
                        angle = 4 * (touch.location.x / max(1, box.size.width) - 0.5)
                    })
                }
            }
            .background(Color(red: 0.05, green: 0.05, blue: 0.08)).cornerRadius(26)
            HStack {
                VStack(alignment: .leading, spacing: 3) {
                    Text(names[palette]).font(.title2).bold()
                    Text("\(petals) petals  ·  \(layers) layers").font(.subheadline).foregroundStyle(.secondary)
                }
                Spacer()
                Button(playing ? "Pause" : "Play") { playing.toggle() }
                    .buttonStyle(.borderedProminent).tint(accent)
            }
            HStack {
                Text("Drag to rotate").foregroundStyle(.secondary)
                Spacer()
                Button("Flip colors") { reversed.toggle() }.tint(accent)
            }
            .font(.subheadline)
        }.padding(20)
    }

    // Each ring is a closed path. Petals meet at the inner radius.
    func draw(_ context: inout GraphicsContext, _ size: CGSize, _ petals: Int,
              _ layers: Int, _ twist: Double, _ rotation: Double, _ palette: Int) {
        let center = CGPoint(x: size.width / 2, y: size.height / 2)
        let radius = min(size.width, size.height) * 0.46
        let step = 2 * Double.pi / Double(petals)
        let start = [0.99, 0.70, 0.51, 0.40][palette]
        let span = [0.18, -0.22, 0.46, -0.29][palette]
        for i in 0..<layers {
            let s = Double(i) / Double(layers - 1)
            let k = reversed ? 1 - s : s
            let ink = Color(hue: (start + k * span).truncatingRemainder(dividingBy: 1),
                            saturation: 0.99 - 0.48 * k * k,
                            brightness: 0.94 + 0.06 * k, opacity: 0.84)
            let r = radius * (1 - s * 0.86)
            let phase = rotation + twist * s
            let valley = r * (0.50 + 0.12 * s)
            func point(_ a: Double, _ distance: Double) -> CGPoint {
                CGPoint(x: center.x + cos(a) * distance, y: center.y + sin(a) * distance)
            }
            var ring = Path()
            ring.move(to: point(phase, valley))
            for j in 0..<petals {
                let a = phase + Double(j) * step
                ring.addCurve(to: point(a + step, valley),
                              control1: point(a - step * 0.07, r * 1.28),
                              control2: point(a + step * 1.07, r * 1.28))
            }
            ring.closeSubpath()
            context.stroke(ring, with: .color(ink), lineWidth: 1.15)
        }
    }
}
