import SwiftUI

struct TodayView: View {
    @Environment(HabitStore.self) private var store
    @State private var draft: Habit?

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 14) {
                    if store.habits.isEmpty {
                        emptyState
                    } else {
                        TodayHero(tally: store.tally(on: store.today), today: store.today)
                        ForEach(store.habits) { habit in
                            HabitRow(habit: habit, today: store.today,
                                     onEdit: { draft = habit },
                                     onToggle: { store.toggle(habit.id, on: store.today) })
                        }
                    }
                }
                .padding(16)
            }
            .background(ScreenBackground())
            .navigationTitle("Today")
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button { draft = store.newHabit() } label: {
                        Image(systemName: "plus")
                    }
                    .accessibilityLabel("Add habit")
                }
            }
            .sheet(item: $draft) { habit in
                HabitEditor(habit: habit)
            }
        }
    }

    private var emptyState: some View {
        VStack(spacing: 14) {
            Image(systemName: "leaf.fill")
                .font(.system(size: 48))
                .foregroundStyle(Theme.jade)
            Text("No habits yet")
                .font(.title3.bold())
            Text("Start with one small thing you can do every day")
                .foregroundStyle(.secondary)
            Button("Add habit") { draft = store.newHabit() }
                .buttonStyle(.borderedProminent)
                .controlSize(.large)
        }
        .frame(maxWidth: .infinity)
        .padding(.top, 100)
    }
}

struct TodayHero: View {
    let tally: Tally
    let today: Int

    private var message: String {
        if tally.isPerfect { return "All done today!" }
        if tally.done == 0 { return "Make your first check-in" }
        return "\(tally.total - tally.done) to go"
    }

    var body: some View {
        let ringWidth = 11.0 // @tune 4...18 step 1
        HStack(spacing: 18) {
            VStack(alignment: .leading, spacing: 6) {
                Text(Day.title(today))
                    .font(.subheadline.weight(.medium))
                    .opacity(0.85)
                Text(message)
                    .font(.title2.bold())
                    .fixedSize(horizontal: false, vertical: true)
            }
            Spacer(minLength: 0)
            ZStack {
                Circle()
                    .stroke(Color.white.opacity(0.25), lineWidth: ringWidth)
                Circle()
                    .trim(from: 0, to: tally.rate)
                    .stroke(Color.white, style: StrokeStyle(lineWidth: ringWidth, lineCap: .round))
                    .rotationEffect(.degrees(-90))
                Text("\(tally.done)/\(tally.total)")
                    .font(.title3.bold())
                    .monospacedDigit()
            }
            .frame(width: 88, height: 88)
            .padding(6)
        }
        .foregroundStyle(Color.white)
        .padding(20)
        .background(
            RoundedRectangle(cornerRadius: 28)
                .fill(LinearGradient(
                    colors: [Color(red: 0.05, green: 0.52, blue: 0.43), Color(red: 0.03, green: 0.34, blue: 0.38)],
                    startPoint: .topLeading, endPoint: .bottomTrailing))
        )
        .accessibilityElement(children: .combine)
    }
}

struct HabitRow: View {
    let habit: Habit
    let today: Int
    let onEdit: () -> Void
    let onToggle: () -> Void

    var body: some View {
        let streak = habit.currentStreak(today: today)
        HStack(spacing: 12) {
            Button(action: onEdit) {
                HStack(spacing: 12) {
                    HabitIcon(habit: habit)
                    VStack(alignment: .leading, spacing: 6) {
                        Text(habit.name)
                            .font(.headline)
                            .foregroundStyle(Color.primary)
                            .lineLimit(2)
                            .multilineTextAlignment(.leading)
                        HStack(spacing: 10) {
                            HStack(spacing: 4) {
                                Image(systemName: "flame.fill")
                                    .foregroundStyle(streak > 0 ? Theme.flame : Color.secondary.opacity(0.5))
                                Text("\(streak)-day streak")
                                    .foregroundStyle(Color.secondary)
                            }
                            .font(.caption.weight(.semibold))
                            HStack(spacing: 4) {
                                ForEach(0..<7, id: \.self) { index in
                                    Circle()
                                        .fill(habit.done.contains(Day.add(index - 6, to: today))
                                              ? habit.color : Color.primary.opacity(0.12))
                                        .frame(width: 7, height: 7)
                                }
                            }
                            .accessibilityHidden(true)
                        }
                    }
                    Spacer(minLength: 0)
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityHint("Edit habit")

            CheckButton(habit: habit, isDone: habit.done.contains(today), action: onToggle)
        }
        .card()
    }
}

struct HabitEditor: View {
    @Environment(HabitStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var habit: Habit
    @State private var confirmDelete = false

    init(habit: Habit) {
        _habit = State(initialValue: habit)
    }

    private var isExisting: Bool { store.habits.contains { $0.id == habit.id } }
    private var trimmedName: String { habit.name.trimmingCharacters(in: .whitespacesAndNewlines) }
    private let columns = Array(repeating: GridItem(.flexible(), spacing: 10), count: 5)

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    HStack(spacing: 12) {
                        HabitIcon(habit: habit, size: 52)
                        TextField("Habit name", text: $habit.name)
                            .font(.title3.weight(.semibold))
                            .frame(minHeight: 44)
                    }
                    .card()

                    VStack(alignment: .leading, spacing: 12) {
                        Text("Color").font(.headline)
                        HStack(spacing: 0) {
                            ForEach(0..<Theme.palette.count, id: \.self) { index in
                                Button { habit.colorIndex = index } label: {
                                    Circle()
                                        .fill(Theme.palette[index])
                                        .frame(width: 32, height: 32)
                                        .padding(4)
                                        .overlay(
                                            Circle().strokeBorder(
                                                habit.colorIndex == index ? Theme.palette[index] : Color.clear,
                                                lineWidth: 2)
                                        )
                                        .frame(maxWidth: .infinity, minHeight: 44)
                                        .contentShape(Rectangle())
                                }
                                .buttonStyle(.plain)
                                .accessibilityLabel("Color \(index + 1)")
                                .accessibilityAddTraits(habit.colorIndex == index ? .isSelected : [])
                            }
                        }
                    }
                    .card()

                    VStack(alignment: .leading, spacing: 12) {
                        Text("Icon").font(.headline)
                        LazyVGrid(columns: columns, spacing: 10) {
                            ForEach(Theme.icons, id: \.self) { icon in
                                let selected = habit.icon == icon
                                Button { habit.icon = icon } label: {
                                    Image(systemName: icon)
                                        .font(.system(size: 20, weight: .semibold))
                                        .foregroundStyle(selected ? Color.white : Color.secondary)
                                        .frame(maxWidth: .infinity, minHeight: 48)
                                        .background(
                                            RoundedRectangle(cornerRadius: 14)
                                                .fill(selected ? habit.color : Color.primary.opacity(0.06))
                                        )
                                }
                                .buttonStyle(.plain)
                                .accessibilityAddTraits(selected ? .isSelected : [])
                            }
                        }
                    }
                    .card()

                    if isExisting {
                        Button(role: .destructive) { confirmDelete = true } label: {
                            Text("Delete habit")
                                .foregroundStyle(Color.red)
                                .frame(maxWidth: .infinity, minHeight: 48)
                                .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                    }
                }
                .padding(16)
            }
            .background(ScreenBackground())
            .navigationTitle(isExisting ? "Edit habit" : "New habit")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Save") {
                        habit.name = trimmedName
                        store.upsert(habit)
                        dismiss()
                    }
                    .disabled(trimmedName.isEmpty)
                }
            }
            .alert("Delete this habit?", isPresented: $confirmDelete) {
                Button("Delete", role: .destructive) {
                    store.delete(habit.id)
                    dismiss()
                }
                Button("Cancel", role: .cancel) {}
            } message: {
                Text("Its check-ins will be deleted too. This cannot be undone.")
            }
        }
        .tint(Theme.jade)
        .fontDesign(.rounded)
    }
}
