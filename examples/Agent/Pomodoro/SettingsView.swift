import SwiftUI

struct SettingsView: View {
    @ObservedObject var timer: PomodoroTimer
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    DurationRow(timer: timer, phase: .focus)
                }

                Section {
                    DurationRow(timer: timer, phase: .rest)
                } footer: {
                    Text("已经开始的计时不受影响，新时长从下一轮或重置后生效。")
                }

                Section {
                    Button("恢复默认时长") {
                        timer.restoreDefaultDurations()
                    }
                    .disabled(timer.usesDefaultDurations)
                }
            }
            .navigationTitle("设置")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("完成") { dismiss() }
                }
            }
        }
        .tint(timer.phase.color)
    }
}

struct DurationRow: View {
    @ObservedObject var timer: PomodoroTimer
    let phase: PomodoroPhase

    private var minutes: Binding<Int> {
        Binding(
            get: { timer.minutes(for: phase) },
            set: { timer.setMinutes($0, for: phase) }
        )
    }

    private var sliderValue: Binding<Double> {
        Binding(
            get: { Double(timer.minutes(for: phase)) },
            set: { timer.setMinutes(Int($0.rounded()), for: phase) }
        )
    }

    private var sliderRange: ClosedRange<Double> {
        Double(phase.minutesRange.lowerBound)...Double(phase.minutesRange.upperBound)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Stepper(value: minutes, in: phase.minutesRange) {
                HStack(spacing: 10) {
                    Image(systemName: phase.icon)
                        .foregroundStyle(phase.color)
                    VStack(alignment: .leading, spacing: 2) {
                        Text("\(phase.title)时长")
                            .font(.subheadline)
                            .foregroundStyle(.secondary)
                        Text("\(timer.minutes(for: phase)) 分钟")
                            .font(.title3.weight(.bold))
                            .monospacedDigit()
                    }
                }
            }

            Slider(value: sliderValue, in: sliderRange, step: 1)
                .tint(phase.color)
                .frame(minHeight: 44)
                .accessibilityLabel("\(phase.title)时长")
                .accessibilityValue("\(timer.minutes(for: phase)) 分钟")
        }
        .padding(.vertical, 6)
    }
}

#Preview {
    SettingsView(timer: PomodoroTimer())
}
