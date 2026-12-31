import SwiftUI

struct ContentView: View {
    @StateObject private var timer = PomodoroTimer()
    @Environment(\.scenePhase) private var scenePhase
    @State private var showsSettings = false

    private let ticker = Timer.publish(every: 0.25, on: .main, in: .common).autoconnect()

    var body: some View {
        ZStack {
            background

            VStack(spacing: 0) {
                HStack(spacing: 12) {
                    phasePicker
                    Spacer(minLength: 0)
                    settingsButton
                }
                Spacer(minLength: 14)
                TimerRing(timer: timer)
                    .frame(maxWidth: 310)
                Spacer(minLength: 14)
                controls
                Spacer(minLength: 14)
                statsCard
            }
            .padding(.horizontal, 24)
            .padding(.vertical, 16)
        }
        .animation(.easeInOut(duration: 0.5), value: timer.phase)
        .onReceive(ticker) { _ in
            timer.tick()
        }
        .onChange(of: scenePhase) { _, newValue in
            if newValue == .active {
                timer.refreshToday()
                timer.tick()
            }
        }
        .sensoryFeedback(.success, trigger: timer.finishCount)
        .sheet(isPresented: $showsSettings) {
            SettingsView(timer: timer)
        }
    }

    private var settingsButton: some View {
        Button {
            showsSettings = true
        } label: {
            Image(systemName: "gearshape.fill")
                .font(.system(size: 20, weight: .semibold))
                .foregroundStyle(timer.phase.color)
                .frame(width: 52, height: 52)
                .background(Color.primary.opacity(0.07), in: Circle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel("设置")
    }

    private var background: some View {
        ZStack {
            Color(.systemBackground)
            LinearGradient(
                colors: [timer.phase.color.opacity(0.24), timer.phase.lightColor.opacity(0.06)],
                startPoint: .top,
                endPoint: .bottom
            )
        }
        .ignoresSafeArea()
    }

    private var phasePicker: some View {
        HStack(spacing: 4) {
            ForEach(PomodoroPhase.allCases) { phase in
                let selected = timer.phase == phase
                Button {
                    if !selected { timer.select(phase) }
                } label: {
                    Label(phase.title, systemImage: phase.icon)
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(selected ? Color.white : Color.secondary)
                        .frame(maxWidth: .infinity)
                        .frame(height: 44)
                        .background(selected ? phase.color : Color.clear, in: Capsule())
                        .contentShape(Capsule())
                }
                .buttonStyle(.plain)
                .accessibilityAddTraits(selected ? .isSelected : [])
            }
        }
        .padding(4)
        .background(Color.primary.opacity(0.07), in: Capsule())
        .frame(maxWidth: 280)
    }

    private var controls: some View {
        HStack(spacing: 28) {
            sideButton(icon: "arrow.counterclockwise", label: "重置") {
                timer.reset()
            }
            .disabled(!timer.hasStarted)
            .opacity(timer.hasStarted ? 1 : 0.4)

            Button {
                timer.toggle()
            } label: {
                Image(systemName: timer.isRunning ? "pause.fill" : "play.fill")
                    .font(.system(size: 32, weight: .bold))
                    .foregroundStyle(.white)
                    .frame(width: 84, height: 84)
                    .background(
                        LinearGradient(
                            colors: [timer.phase.lightColor, timer.phase.color],
                            startPoint: .topLeading,
                            endPoint: .bottomTrailing
                        ),
                        in: Circle()
                    )
                    .shadow(color: timer.phase.color.opacity(0.4), radius: 14, y: 8)
            }
            .buttonStyle(.plain)
            .accessibilityLabel(timer.isRunning ? "暂停" : "开始")

            sideButton(icon: "forward.fill", label: "跳到\(timer.phase.next.title)") {
                timer.select(timer.phase.next)
            }
        }
    }

    private func sideButton(icon: String, label: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: icon)
                .font(.system(size: 20, weight: .semibold))
                .foregroundStyle(timer.phase.color)
                .frame(width: 56, height: 56)
                .background(timer.phase.color.opacity(0.14), in: Circle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(label)
    }

    private var statsCard: some View {
        VStack(spacing: 14) {
            todaySummary
            Divider()
            WeekChart(days: timer.recentDays)
        }
        .padding(16)
        .background(Color.primary.opacity(0.06), in: RoundedRectangle(cornerRadius: 22))
    }

    private var todaySummary: some View {
        HStack {
            VStack(alignment: .leading, spacing: 4) {
                Text("今日完成")
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                Text("\(timer.completedToday) 个番茄")
                    .font(.title3.weight(.bold))
            }
            Spacer()
            VStack(alignment: .trailing, spacing: 4) {
                Text("专注时长")
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                Text("\(timer.focusMinutesToday) 分钟")
                    .font(.title3.weight(.bold))
            }
        }
    }
}

struct TimerRing: View {
    @ObservedObject var timer: PomodoroTimer

    private var statusText: String {
        if timer.isRunning {
            return timer.phase == .focus ? "保持专注" : "放松一下"
        }
        return timer.hasStarted ? "已暂停" : "准备开始"
    }

    var body: some View {
        let lineWidth = 20.0 // @tune 8...36 step 2

        ZStack {
            Circle()
                .stroke(timer.phase.color.opacity(0.15), lineWidth: lineWidth)

            Circle()
                .trim(from: 0, to: timer.progress)
                .stroke(
                    LinearGradient(
                        colors: [timer.phase.color, timer.phase.lightColor],
                        startPoint: .leading,
                        endPoint: .trailing
                    ),
                    style: StrokeStyle(lineWidth: lineWidth, lineCap: .round)
                )
                .rotationEffect(.degrees(-90))
                .opacity(timer.hasStarted ? 1 : 0)
                .animation(.linear(duration: 0.3), value: timer.progress)

            VStack(spacing: 10) {
                Image(systemName: timer.phase.icon)
                    .font(.system(size: 26))
                    .foregroundStyle(timer.phase.color)
                Text(timer.timeText)
                    .font(.system(size: 64, weight: .bold, design: .rounded))
                    .monospacedDigit()
                    .lineLimit(1)
                    .minimumScaleFactor(0.5)
                Text(statusText)
                    .font(.headline)
                    .foregroundStyle(.secondary)
            }
            .padding(lineWidth + 16)
        }
        .padding(lineWidth / 2)
        .aspectRatio(1, contentMode: .fit)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(timer.phase.title)，\(statusText)")
        .accessibilityValue("剩余 \(timer.timeText)")
    }
}

#Preview {
    ContentView()
}
