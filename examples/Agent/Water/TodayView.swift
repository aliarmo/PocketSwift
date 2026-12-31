import SwiftUI

struct TodayView: View {
    let openSettings: () -> Void

    @Environment(\.colorScheme) private var scheme
    @AppStorage(StoreKey.entries) private var entriesJSON = "[]"
    @AppStorage(StoreKey.goal) private var goal = Defaults.goal
    @AppStorage(StoreKey.cups) private var cupsText = Defaults.cups
    @AppStorage(StoreKey.reminderOn) private var reminderOn = false
    @AppStorage(StoreKey.startHour) private var startHour = Defaults.startHour
    @AppStorage(StoreKey.endHour) private var endHour = Defaults.endHour
    @AppStorage(StoreKey.interval) private var interval = Defaults.interval

    @State private var now = Date()
    @State private var showCustom = false
    @State private var addCount = 0

    private let clock = Timer.publish(every: 20, on: .main, in: .common).autoconnect()

    private var theme: Theme { Theme(scheme) }

    var body: some View {
        let cupHeight = 320.0 // @tune 220...420 step 10
        let today = WaterLog.entries(WaterLog.decode(entriesJSON), on: now)
        let total = WaterLog.total(today)

        ScrollView {
            VStack(spacing: 18) {
                header
                reminderRow(lastDrink: today.first?.date)

                CupView(progress: Double(total) / Double(max(goal, 1)), theme: theme)
                    .frame(width: cupHeight * 0.76, height: cupHeight)

                VStack(spacing: 4) {
                    Text("\(total) / \(goal) ml")
                        .font(.system(.title2, design: .rounded))
                        .fontWeight(.bold)
                        .monospacedDigit()
                        .foregroundStyle(theme.ink)
                    Text(total >= goal ? "今天的目标完成了" : "还差 \(goal - total) ml")
                        .font(.subheadline)
                        .foregroundStyle(theme.muted)
                }

                HStack(spacing: 10) {
                    ForEach(Array(WaterLog.cups(cupsText).enumerated()), id: \.offset) { _, amount in
                        quickButton(amount)
                    }
                }

                HStack(spacing: 10) {
                    secondaryButton("自定义", icon: "plus") { showCustom = true }
                    secondaryButton("撤销上一杯", icon: "arrow.uturn.backward") { undo() }
                        .disabled(today.isEmpty)
                        .opacity(today.isEmpty ? 0.45 : 1)
                }
            }
            .padding(.horizontal, 20)
            .padding(.vertical, 12)
        }
        .background(theme.background.ignoresSafeArea())
        .onReceive(clock) { now = $0 }
        .onAppear { now = Date() }
        .sensoryFeedback(.impact, trigger: addCount)
        .sheet(isPresented: $showCustom) {
            CustomAmountSheet { add($0) }
                .presentationDetents([.medium])
        }
    }

    private var header: some View {
        HStack(alignment: .firstTextBaseline) {
            Text("今日喝水")
                .font(.system(.largeTitle, design: .rounded))
                .fontWeight(.bold)
                .foregroundStyle(theme.ink)
            Spacer()
            Text("\(DateText.monthDay(now)) 周\(DateText.weekday(now))")
                .font(.subheadline)
                .foregroundStyle(theme.muted)
        }
    }

    private func reminderRow(lastDrink: Date?) -> some View {
        let due = isDue(lastDrink: lastDrink)
        return Button(action: openSettings) {
            HStack(spacing: 8) {
                Image(systemName: reminderOn ? "bell.fill" : "bell.slash")
                    .foregroundStyle(due ? theme.coral : theme.accent)
                Text(reminderText(due: due))
                    .foregroundStyle(theme.ink)
                Spacer()
                Image(systemName: "chevron.right")
                    .font(.caption)
                    .foregroundStyle(theme.muted)
            }
            .font(.subheadline)
            .padding(.horizontal, 14)
            .frame(minHeight: 44)
            .background(theme.card)
            .clipShape(RoundedRectangle(cornerRadius: 14))
        }
        .buttonStyle(PressStyle())
    }

    private func isDue(lastDrink: Date?) -> Bool {
        guard reminderOn else { return false }
        let minute = DateText.minutes(now)
        guard minute >= startHour * 60, minute <= endHour * 60 else { return false }
        let last = lastDrink.map { DateText.minutes($0) } ?? startHour * 60
        return minute - last >= interval
    }

    private func reminderText(due: Bool) -> String {
        guard reminderOn else { return "提醒未开启，点这里设置" }
        if due { return "有一阵没喝水了，来一杯吧" }
        let times = Reminders.times(startHour: startHour, endHour: endHour, interval: interval)
        let minute = DateText.minutes(now)
        if let next = times.first(where: { $0 > minute }) {
            return "下次提醒 \(DateText.clock(next))"
        }
        return "下次提醒 明天 \(DateText.clock(startHour * 60))"
    }

    private func quickButton(_ amount: Int) -> some View {
        Button {
            add(amount)
        } label: {
            VStack(spacing: 8) {
                MiniGlass(level: 0.15 + Double(amount) / 700, theme: theme)
                    .frame(width: 26, height: 32)
                Text("+\(amount)")
                    .font(.system(.headline, design: .rounded))
                    .monospacedDigit()
                    .lineLimit(1)
                    .minimumScaleFactor(0.7)
                    .foregroundStyle(theme.ink)
            }
            .frame(maxWidth: .infinity)
            .padding(.vertical, 12)
            .background(theme.card)
            .clipShape(RoundedRectangle(cornerRadius: 18))
        }
        .buttonStyle(PressStyle())
        .accessibilityLabel("加 \(amount) 毫升")
    }

    private func secondaryButton(_ title: String, icon: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: 6) {
                Image(systemName: icon)
                Text(title)
            }
            .font(.subheadline.weight(.semibold))
            .foregroundStyle(theme.accent)
            .frame(maxWidth: .infinity, minHeight: 44)
            .contentShape(Rectangle())
        }
        .buttonStyle(PressStyle())
    }

    private func add(_ amount: Int) {
        now = Date()
        var all = WaterLog.decode(entriesJSON)
        all.append(DrinkEntry(date: now, amount: amount))
        entriesJSON = WaterLog.encode(all)
        addCount += 1
    }

    private func undo() {
        var all = WaterLog.decode(entriesJSON)
        guard let last = WaterLog.entries(all, on: now).first else { return }
        all.removeAll { $0.id == last.id }
        entriesJSON = WaterLog.encode(all)
    }
}

struct CustomAmountSheet: View {
    let onAdd: (Int) -> Void

    @Environment(\.dismiss) private var dismiss
    @Environment(\.colorScheme) private var scheme
    @State private var amount = 300.0

    var body: some View {
        let theme = Theme(scheme)
        VStack(spacing: 24) {
            Text("这次喝了多少？")
                .font(.headline)
                .foregroundStyle(theme.ink)
            Text("\(Int(amount)) ml")
                .font(.system(size: 48, weight: .bold, design: .rounded))
                .monospacedDigit()
                .foregroundStyle(theme.ink)
            Slider(value: $amount, in: 10...1000, step: 10)
                .tint(theme.accent)
                .accessibilityLabel("水量")
            Button {
                onAdd(Int(amount))
                dismiss()
            } label: {
                Text("加水")
                    .font(.headline)
                    .foregroundStyle(.white)
                    .frame(maxWidth: .infinity, minHeight: 52)
                    .background(theme.waterBottom)
                    .clipShape(RoundedRectangle(cornerRadius: 16))
            }
            .buttonStyle(PressStyle())
        }
        .padding(24)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(theme.background.ignoresSafeArea())
    }
}
