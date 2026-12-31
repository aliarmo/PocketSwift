import SwiftUI

struct SettingsView: View {
    @Environment(\.colorScheme) private var scheme
    @AppStorage(StoreKey.entries) private var entriesJSON = "[]"
    @AppStorage(StoreKey.goal) private var goal = Defaults.goal
    @AppStorage(StoreKey.cups) private var cupsText = Defaults.cups
    @AppStorage(StoreKey.reminderOn) private var reminderOn = false
    @AppStorage(StoreKey.startHour) private var startHour = Defaults.startHour
    @AppStorage(StoreKey.endHour) private var endHour = Defaults.endHour
    @AppStorage(StoreKey.interval) private var interval = Defaults.interval

    @State private var permissionDenied = false
    @State private var confirmClear = false

    var body: some View {
        let theme = Theme(scheme)
        NavigationStack {
            Form {
                Section("每日目标") {
                    Stepper(value: $goal, in: 500...5000, step: 100) {
                        Text("\(goal) ml")
                            .font(.system(.title3, design: .rounded))
                            .fontWeight(.bold)
                            .monospacedDigit()
                    }
                }
                .listRowBackground(theme.card)

                Section {
                    Toggle("喝水提醒", isOn: $reminderOn)
                        .tint(theme.accent)
                    if reminderOn {
                        Picker("开始", selection: $startHour) {
                            ForEach(5..<13, id: \.self) { hour in
                                Text(DateText.clock(hour * 60)).tag(hour)
                            }
                        }
                        Picker("结束", selection: $endHour) {
                            ForEach(13..<24, id: \.self) { hour in
                                Text(DateText.clock(hour * 60)).tag(hour)
                            }
                        }
                        Picker("间隔", selection: $interval) {
                            Text("1 小时").tag(60)
                            Text("1.5 小时").tag(90)
                            Text("2 小时").tag(120)
                            Text("3 小时").tag(180)
                        }
                    }
                } header: {
                    Text("提醒")
                } footer: {
                    if reminderOn {
                        Text(permissionDenied
                             ? "系统通知没有开启，目前只会在今日页显示提醒。可在系统设置里允许通知。"
                             : "每天提醒 \(reminderCount) 次。")
                    }
                }
                .listRowBackground(theme.card)

                Section("快捷杯量") {
                    ForEach(Array(WaterLog.cups(cupsText).enumerated()), id: \.offset) { index, amount in
                        Stepper(value: cupBinding(index), in: 50...1000, step: 50) {
                            Text("\(amount) ml").monospacedDigit()
                        }
                    }
                }
                .listRowBackground(theme.card)

                Section {
                    Button("清除所有喝水记录", role: .destructive) { confirmClear = true }
                        .disabled(WaterLog.decode(entriesJSON).isEmpty)
                }
                .listRowBackground(theme.card)
            }
            .scrollContentBackground(.hidden)
            .background(theme.background.ignoresSafeArea())
            .navigationTitle("设置")
        }
        .onChange(of: reminderOn) { _, _ in updateReminders() }
        .onChange(of: startHour) { _, _ in updateReminders() }
        .onChange(of: endHour) { _, _ in updateReminders() }
        .onChange(of: interval) { _, _ in updateReminders() }
        .alert("清除所有喝水记录？", isPresented: $confirmClear) {
            Button("清除", role: .destructive) { entriesJSON = "[]" }
            Button("取消", role: .cancel) {}
        } message: {
            Text("今日进度和每周记录都会被删除，无法恢复。")
        }
    }

    private var reminderCount: Int {
        Reminders.times(startHour: startHour, endHour: endHour, interval: interval).count
    }

    private func cupBinding(_ index: Int) -> Binding<Int> {
        Binding(
            get: {
                let cups = WaterLog.cups(cupsText)
                return index < cups.count ? cups[index] : 250
            },
            set: { newValue in
                var cups = WaterLog.cups(cupsText)
                guard index < cups.count else { return }
                cups[index] = newValue
                cupsText = cups.map { String($0) }.joined(separator: ",")
            }
        )
    }

    private func updateReminders() {
        guard reminderOn else {
            permissionDenied = false
            Reminders.cancel()
            return
        }
        Task { @MainActor in
            let granted = await Reminders.requestPermission()
            permissionDenied = !granted
            // 等待授权期间开关可能已被关闭。
            if granted && reminderOn {
                Reminders.schedule(startHour: startHour, endHour: endHour, interval: interval)
            }
        }
    }
}
