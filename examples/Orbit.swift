import SwiftUI

@main
struct OrbitApp: App {
    var body: some Scene { WindowGroup { Orbit() } }
}

struct Orbit: View {
    @State private var running = true
    @State private var speed = 1.0
    @State private var center = CGPoint(x: 0.5, y: 0.5)
    @State private var trails = true

    var body: some View {
        let stars = 72              // @tune 12...180 step 6
        let planets = 4             // @tune 1...4
        let orbitHeight = 0.78      // @tune 0.2...1 step 0.02
        VStack(alignment: .leading, spacing: 16) {
            HStack {
                Text("Orbit").font(.largeTitle).bold()
                Spacer()
                Text(running ? "●   LIVE" : "Ⅱ   HOLD").font(.caption).bold()
                    .foregroundStyle(.indigo)
            }
            Text("Drag the star to bend the orbits.").foregroundStyle(.secondary)
            GeometryReader { geo in
                TimelineView(.animation(minimumInterval: 1.0 / 60, paused: !running)) { tick in
                    Canvas { context, size in
                        let x = size.width * center.x
                        let y = size.height * center.y
                        let r = min(size.width, size.height) * 0.43
                        let t = tick.date.timeIntervalSinceReferenceDate
                        for i in 1...stars {
                            let px = size.width * Double(i * 73 % 103) / 103
                            let py = size.height * Double(i * 41 % 79) / 79
                            let d = i % 5 == 0 ? 2.4 : 1.1
                            context.fill(Path(ellipseIn: CGRect(x: px, y: py, width: d, height: d)),
                                         with: .color(i % 5 == 0 ? .white : .gray))
                        }
                        for i in 1...planets {
                            let a = r * (Double(i) + 0.4) / 4.4
                            let b = a * orbitHeight
                            let angle = t * speed * 1.7 / Double(i)
                            let dot = 3.2 + Double(i)
                            let px = x + cos(angle) * a
                            let py = y + sin(angle) * b
                            if trails {
                                let ring = CGRect(x: x-a, y: y-b, width: 2*a, height: 2*b)
                                context.stroke(Path(ellipseIn: ring), with: .color(.indigo), lineWidth: 1)
                            }
                            let palette: [Color] = [.mint, .orange, .cyan, .pink]
                            let planet = CGRect(x: px-dot, y: py-dot, width: 2*dot, height: 2*dot)
                            context.fill(Path(ellipseIn: planet), with: .color(palette[i-1]))
                        }
                        context.fill(Path(ellipseIn: CGRect(x:x-19,y:y-19,width:38,height:38)), with:.color(.orange))
                        context.fill(Path(ellipseIn: CGRect(x:x-15,y:y-15,width:30,height:30)), with:.color(.yellow))
                    }
                    .frame(width: geo.size.width, height: geo.size.height)
                    .contentShape(Rectangle())
                    .gesture(DragGesture(minimumDistance: 0).onChanged { drag in
                        center = CGPoint(x: min(0.94, max(0.06, drag.location.x / geo.size.width)),
                                         y: min(0.94, max(0.06, drag.location.y / geo.size.height)))
                    })
                }
            }
            .background(.black).cornerRadius(24)
            HStack {
                Text("Speed").bold()
                Spacer()
                Text("\(Int(speed * 100))%").foregroundStyle(.indigo).bold()
            }
            Slider(value: $speed, in: 0.25...3, step: 0.25)
            Toggle("Orbit paths", isOn: $trails)
            HStack(spacing: 12) {
                Button(running ? "Pause" : "Play") { running.toggle() }
                    .buttonStyle(.borderedProminent)
                Spacer()
                Button("Reset") {
                    center = CGPoint(x: 0.5, y: 0.5)
                    speed = 1
                    trails = true
                }.buttonStyle(.bordered)
            }
        }.padding(22)
    }
}
