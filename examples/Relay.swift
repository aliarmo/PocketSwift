import Combine
import SwiftUI

@main
struct RelayApp: App {
    var body: some Scene { WindowGroup { MotionStudy() } }
}

struct MotionStudy: View {
    @State private var across = false
    @State private var running = true
    @State private var curve = 0
    @State private var sends = 0
    let names = ["Spring", "Linear", "Ease"]
    let ink = Color(red: 0.08, green: 0.09, blue: 0.12)
    let coral = Color(red: 0.98, green: 0.30, blue: 0.19)

    var timing: Animation {
        switch curve {
        case 0: return .spring(response: 0.61, dampingFraction: 0.57)
        case 1: return .linear(duration: 0.82)
        default: return .easeInOut(duration: 0.82)
        }
    }

    func send() {
        sends += 1
        across.toggle()
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            HStack {
                Text("Relay").font(.largeTitle).bold()
                Spacer()
                if running {
                    Indicator()
                    Text("AUTO").font(.caption).bold()
                        .onReceive(Timer.publish(every: 1.85, on: .main, in: .common).autoconnect()) {
                            _ in
                            send()
                        }
                } else {
                    Text("MANUAL").font(.caption).bold()
                }
            }
            GeometryReader { geo in
                let span = max(0, geo.size.width * 0.205)
                let height = min(202, max(32, min(geo.size.height * 0.50, geo.size.width * 0.51)))
                ZStack {
                    ForEach(0..<12, id: \.self) { i in
                        let t = Double(i) / 11
                        Capsule()
                            .fill(Color(red: 1, green: 0.22 + t * 0.62, blue: 0.22 + t * 0.12))
                            .frame(width: 17, height: height)
                            .rotationEffect(.degrees((across ? -1 : 1) * (16 + t * 64)))
                            .offset(
                                x: (across ? span : -span) * (1.5 - t),
                                y: (t - 0.5) * height * 0.76
                            )
                            .animation(timing.delay(0.025 * Double(i)), value: across)
                    }
                    VStack {
                        HStack {
                            Text("MOTION    /    0\(curve + 1)")
                            Spacer()
                            Text(across ? "B" : "A")
                        }
                        Spacer()
                        HStack {
                            Text(names[curve])
                            Spacer()
                            Text("Passes · \(sends)")
                        }
                    }
                    .font(.caption).bold().foregroundStyle(.white).padding(20)
                }
                .frame(width: geo.size.width, height: geo.size.height)
                .background(ink).cornerRadius(25)
                .onTapGesture { send() }
            }
            HStack(spacing: 10) {
                ForEach(0..<names.count, id: \.self) { i in
                    Button {
                        curve = i
                        send()
                    } label: {
                        Text(names[i]).font(.subheadline).bold()
                            .frame(maxWidth: .infinity).frame(height: 42)
                            .foregroundStyle(curve == i ? Color.white : Color.primary)
                            .background(curve == i ? coral : Color.gray.opacity(0.12)).cornerRadius(14)
                    }.buttonStyle(.plain)
                }
            }
            HStack {
                Button("Send across") { send() }.buttonStyle(.bordered)
                Spacer()
                Button(running ? "Pause" : "Play") { running.toggle() }
                    .buttonStyle(.borderedProminent)
            }.tint(coral)
        }.padding(20)
    }
}

struct Indicator: View {
    @State private var dimmed = false

    var body: some View {
        Circle().fill(.orange).frame(width: 9, height: 9)
            .opacity(dimmed ? 0.3 : 1)
            .onAppear {
                withAnimation(.easeInOut(duration: 0.68).repeatForever()) { dimmed = true }
            }
    }
}
