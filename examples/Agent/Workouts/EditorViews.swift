import SwiftUI

struct WorkoutEditor: View {
    let workout: Workout?
    let onSave: (Workout) -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var kind: WorkoutKind
    @State private var minutes: Int
    @State private var customCalories: Int?
    @State private var date: Date
    @State private var note: String

    init(workout: Workout?, onSave: @escaping (Workout) -> Void) {
        self.workout = workout
        self.onSave = onSave
        _kind = State(initialValue: workout?.kind ?? .run)
        _minutes = State(initialValue: workout?.minutes ?? 30)
        _date = State(initialValue: workout?.date ?? Date())
        _note = State(initialValue: workout?.note ?? "")
        // 仅当热量与估算值不同时，才视为手动填写
        var custom: Int? = nil
        if let workout, workout.calories != workout.kind.estimatedCalories(minutes: workout.minutes) {
            custom = workout.calories
        }
        _customCalories = State(initialValue: custom)
    }

    private var calories: Int {
        customCalories ?? kind.estimatedCalories(minutes: minutes)
    }

    private var caloriesBinding: Binding<Int> {
        Binding(get: { calories }, set: { customCalories = $0 })
    }

    var body: some View {
        NavigationStack {
            Form {
                Section("类型") {
                    LazyVGrid(columns: [GridItem(.adaptive(minimum: 70), spacing: 8)], spacing: 8) {
                        ForEach(WorkoutKind.allCases) { item in
                            kindButton(item)
                        }
                    }
                    .padding(.vertical, 6)
                }

                Section {
                    Stepper(value: $minutes, in: 5...300, step: 5) {
                        LabeledContent("时长", value: "\(minutes) 分钟")
                    }
                    Stepper(value: caloriesBinding, in: 0...5000, step: 10) {
                        LabeledContent("消耗", value: "\(calories) 千卡")
                    }
                    if customCalories != nil {
                        Button("恢复自动估算") { customCalories = nil }
                    }
                } footer: {
                    Text("消耗按类型和时长粗略估算，可手动调整。")
                }

                Section {
                    DatePicker("时间", selection: $date, in: ...Date())
                        .environment(\.locale, Locale(identifier: "zh_CN"))
                    TextField("备注（可选）", text: $note)
                }
            }
            .navigationTitle(workout == nil ? "添加训练" : "编辑训练")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("取消") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("保存", action: save)
                }
            }
        }
        .tint(Theme.move)
    }

    private func kindButton(_ item: WorkoutKind) -> some View {
        let selected = item == kind
        return Button {
            kind = item
        } label: {
            VStack(spacing: 6) {
                Image(systemName: item.symbol)
                    .font(.title3)
                    .frame(height: 26)
                Text(item.name)
                    .font(.caption)
            }
            .foregroundStyle(selected ? Color.white : item.color)
            .frame(maxWidth: .infinity, minHeight: 66)
            .background(selected ? item.color : item.color.opacity(0.13),
                        in: RoundedRectangle(cornerRadius: 14))
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }

    private func save() {
        onSave(Workout(
            id: workout?.id ?? UUID(),
            kind: kind,
            minutes: minutes,
            calories: calories,
            date: date,
            note: note.trimmingCharacters(in: .whitespacesAndNewlines)
        ))
        dismiss()
    }
}

struct GoalsView: View {
    @AppStorage("goalCalories") private var goalCalories = 400
    @AppStorage("goalMinutes") private var goalMinutes = 45
    @AppStorage("goalCount") private var goalCount = 2
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            Form {
                Stepper(value: $goalCalories, in: 50...3000, step: 50) {
                    LabeledContent("消耗", value: "\(goalCalories) 千卡")
                }
                Stepper(value: $goalMinutes, in: 5...300, step: 5) {
                    LabeledContent("时长", value: "\(goalMinutes) 分钟")
                }
                Stepper(value: $goalCount, in: 1...10) {
                    LabeledContent("训练", value: "\(goalCount) 次")
                }
            }
            .navigationTitle("每日目标")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("完成") { dismiss() }
                }
            }
        }
        .tint(Theme.move)
        .presentationDetents([.medium])
    }
}
