import SwiftUI

/// 上宽下窄、底部圆角的玻璃杯轮廓。
struct GlassShape: Shape {
    func path(in rect: CGRect) -> Path {
        let inset = rect.width * 0.13
        let radius = min(rect.width, rect.height) * 0.14
        let sideX = inset * (1 - radius / max(rect.height, 1))
        var path = Path()
        path.move(to: CGPoint(x: rect.minX, y: rect.minY))
        path.addLine(to: CGPoint(x: rect.minX + sideX, y: rect.maxY - radius))
        path.addQuadCurve(
            to: CGPoint(x: rect.minX + inset + radius, y: rect.maxY),
            control: CGPoint(x: rect.minX + inset, y: rect.maxY)
        )
        path.addLine(to: CGPoint(x: rect.maxX - inset - radius, y: rect.maxY))
        path.addQuadCurve(
            to: CGPoint(x: rect.maxX - sideX, y: rect.maxY - radius),
            control: CGPoint(x: rect.maxX - inset, y: rect.maxY)
        )
        path.addLine(to: CGPoint(x: rect.maxX, y: rect.minY))
        path.closeSubpath()
        return path
    }
}

/// 小号静态水杯，用于按钮和每周记录。
struct MiniGlass: View {
    let level: Double
    let theme: Theme

    var body: some View {
        GeometryReader { proxy in
            ZStack(alignment: .bottom) {
                Rectangle().fill(theme.glass)
                Rectangle()
                    .fill(theme.water)
                    .frame(height: proxy.size.height * min(max(level, 0), 1))
            }
            .clipShape(GlassShape())
        }
        .accessibilityHidden(true)
    }
}

/// 今日页的大水杯：水位、波浪、气泡和百分比都随时间绘制。
struct CupView: View {
    let progress: Double
    let theme: Theme

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var from = 0.0
    @State private var target = 0.0
    @State private var changedAt = Date()

    var body: some View {
        let waveHeight = 6.0 // @tune 0...16 step 1
        let waveSpeed = 2.0 // @tune 0...6 step 0.5

        TimelineView(.animation) { timeline in
            Canvas { context, size in
                draw(
                    context, size: size, date: timeline.date,
                    waveHeight: reduceMotion ? 0 : waveHeight, speed: waveSpeed
                )
            }
        }
        .onAppear { move(to: progress) }
        .onChange(of: progress) { _, newValue in move(to: newValue) }
        .accessibilityElement()
        .accessibilityLabel("今日喝水进度")
        .accessibilityValue("百分之\(Int(progress * 100))")
    }

    private func move(to value: Double) {
        guard value != target else { return }
        let now = Date()
        from = shownProgress(at: now)
        target = value
        changedAt = now
    }

    private func shownProgress(at date: Date) -> Double {
        if reduceMotion { return target }
        let t = min(max(date.timeIntervalSince(changedAt) / 1.3, 0), 1)
        let eased = 1 - pow(1 - t, 3)
        return from + (target - from) * eased
    }

    private func wave(size: CGSize, surface: Double, amplitude: Double, phase: Double) -> Path {
        let width = Double(size.width)
        var path = Path()
        path.move(to: CGPoint(x: 0, y: Double(size.height)))
        var x = 0.0
        while x <= width + 4 {
            let y = surface + sin(x / width * 2 * Double.pi * 1.2 + phase) * amplitude
            path.addLine(to: CGPoint(x: x, y: y))
            x += 4
        }
        path.addLine(to: CGPoint(x: width + 4, y: Double(size.height)))
        path.closeSubpath()
        return path
    }

    private func draw(_ context: GraphicsContext, size: CGSize, date: Date, waveHeight: Double, speed: Double) {
        let width = Double(size.width)
        let height = Double(size.height)
        let rect = CGRect(x: 4, y: 4, width: width - 8, height: height - 8)
        let cup = GlassShape().path(in: rect)
        let time = date.timeIntervalSinceReferenceDate.truncatingRemainder(dividingBy: 10_000)

        let shown = shownProgress(at: date)
        let level = min(max(shown, 0), 1)
        let goalY = height * 0.12
        let bottomY = height - 4
        let surface = bottomY - (bottomY - goalY) * level
        let elapsed = max(date.timeIntervalSince(changedAt), 0)
        let slosh = 1 + 1.6 * exp(-elapsed * 1.4)
        let amplitude = waveHeight * slosh * min(level * 8, 1)

        context.fill(cup, with: .color(theme.glass))

        let percent = "\(Int((shown * 100).rounded()))%"
        let center = CGPoint(x: width / 2, y: height * 0.52)
        let font = Font.system(size: 58, weight: .bold, design: .rounded)
        context.draw(Text(percent).font(font).foregroundColor(theme.ink), at: center)

        if level > 0.001 {
            var inside = context
            inside.clip(to: cup)

            let back = wave(size: size, surface: surface - 3, amplitude: amplitude, phase: -time * speed * 0.8 + 2)
            inside.fill(back, with: .color(theme.waterTop.opacity(0.45)))

            let front = wave(size: size, surface: surface, amplitude: amplitude, phase: time * speed)
            inside.clip(to: front)
            inside.fill(
                Path(CGRect(x: 0, y: 0, width: width, height: height)),
                with: .linearGradient(
                    Gradient(colors: [theme.waterTop, theme.waterBottom]),
                    startPoint: CGPoint(x: width / 2, y: surface),
                    endPoint: CGPoint(x: width / 2, y: height)
                )
            )

            if !reduceMotion {
                for index in 0..<9 {
                    let seed = Double(index)
                    let travel = (time * (0.07 + seed * 0.008) + seed * 0.37)
                        .truncatingRemainder(dividingBy: 1)
                    let radius = 2.0 + Double(index % 3) * 1.6
                    let x = width * (0.22 + 0.07 * seed) + sin(time + seed) * 4
                    let y = height - travel * (height - surface)
                    let bubble = CGRect(x: x - radius, y: y - radius, width: radius * 2, height: radius * 2)
                    inside.fill(Path(ellipseIn: bubble), with: .color(.white.opacity(0.35 * (1 - travel))))
                }
            }

            // 水面以下的数字用白色重画，保证两侧都清晰。
            inside.draw(Text(percent).font(font).foregroundColor(.white), at: center)
        }

        var goalLine = Path()
        goalLine.move(to: CGPoint(x: width * 0.76, y: goalY))
        goalLine.addLine(to: CGPoint(x: width * 0.92, y: goalY))
        context.stroke(goalLine, with: .color(theme.coral), style: StrokeStyle(lineWidth: 4, lineCap: .round))

        context.stroke(
            cup,
            with: .color(theme.accent.opacity(0.55)),
            style: StrokeStyle(lineWidth: 4, lineCap: .round, lineJoin: .round)
        )
    }
}
