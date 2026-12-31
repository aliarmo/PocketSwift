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
        // Treat calories as entered by hand only when they differ from the estimate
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
                Section("Type") {
                    LazyVGrid(columns: [GridItem(.adaptive(minimum: 70), spacing: 8)], spacing: 8) {
                        ForEach(WorkoutKind.allCases) { item in
                            kindButton(item)
                        }
                    }
                    .padding(.vertical, 6)
                }

                Section {
                    Stepper(value: $minutes, in: 5...300, step: 5) {
                        LabeledContent("Time", value: "\(minutes) min")
                    }
                    Stepper(value: caloriesBinding, in: 0...5000, step: 10) {
                        LabeledContent("Energy", value: "\(calories) kcal")
                    }
                    if customCalories != nil {
                        Button("Use the estimate") { customCalories = nil }
                    }
                } footer: {
                    Text("Energy is a rough estimate from type and time. You can adjust it.")
                }

                Section {
                    DatePicker("Date", selection: $date, in: ...Date())
                        .environment(\.locale, Locale(identifier: "en_US"))
                    TextField("Note (optional)", text: $note)
                }
            }
            .navigationTitle(workout == nil ? "Add workout" : "Edit workout")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Save", action: save)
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
                    LabeledContent("Energy", value: "\(goalCalories) kcal")
                }
                Stepper(value: $goalMinutes, in: 5...300, step: 5) {
                    LabeledContent("Time", value: "\(goalMinutes) min")
                }
                Stepper(value: $goalCount, in: 1...10) {
                    LabeledContent("Workouts", value: "\(goalCount)")
                }
            }
            .navigationTitle("Daily goals")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") { dismiss() }
                }
            }
        }
        .tint(Theme.move)
        .presentationDetents([.medium])
    }
}
