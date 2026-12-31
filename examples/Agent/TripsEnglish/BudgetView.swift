import SwiftUI

struct BudgetView: View {
    @Binding var trip: Trip
    @State private var showingNew = false
    @State private var editing: TripExpense?

    private var remaining: Double { trip.budget - trip.spent }
    private var isOver: Bool { remaining < 0 }

    private var totals: [(kind: ActivityKind, amount: Double)] {
        ActivityKind.allCases
            .map { kind in
                (kind: kind, amount: trip.expenses.filter { $0.kind == kind }.reduce(0) { $0 + $1.amount })
            }
            .filter { $0.amount > 0 }
            .sorted { $0.amount > $1.amount }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            overview

            if !totals.isEmpty {
                VStack(alignment: .leading, spacing: 14) {
                    Text("Where it goes").font(.headline)
                    ForEach(totals, id: \.kind) { entry in
                        VStack(spacing: 6) {
                            HStack {
                                Text(entry.kind.name)
                                Spacer()
                                Text(money(entry.amount)).monospacedDigit()
                            }
                            .font(.subheadline)
                            ProgressBar(value: entry.amount / max(trip.spent, 1), color: entry.kind.color)
                        }
                    }
                }
                .padding(16)
                .cardSurface()
            }

            AddRowButton(title: "Add expense") { showingNew = true }

            if !trip.expenses.isEmpty {
                VStack(spacing: 0) {
                    ForEach(trip.expenses.reversed()) { expense in
                        row(expense)
                        if expense.id != trip.expenses.first?.id {
                            Divider().padding(.leading, 58)
                        }
                    }
                }
                .cardSurface()
            }
        }
        .sheet(isPresented: $showingNew) {
            ExpenseEditor(expense: nil, onSave: save, onDelete: nil)
        }
        .sheet(item: $editing) { expense in
            ExpenseEditor(expense: expense, onSave: save) {
                trip.expenses.removeAll { $0.id == expense.id }
            }
        }
    }

    private var overview: some View {
        let ringWidth = 14.0 // @tune 6...24 step 2

        return HStack(spacing: 22) {
            ZStack {
                Circle()
                    .stroke(Palette.track, lineWidth: ringWidth)
                Circle()
                    .trim(from: 0, to: max(0, min(1, trip.spentRatio)))
                    .stroke(isOver ? Color.red : Palette.accent,
                            style: StrokeStyle(lineWidth: ringWidth, lineCap: .round))
                    .rotationEffect(.degrees(-90))
                    .animation(.easeOut(duration: 0.4), value: trip.spentRatio)
                VStack(spacing: 0) {
                    Text("\(Int(min(trip.spentRatio, 99) * 100))%")
                        .font(.title2.bold())
                        .monospacedDigit()
                    Text("Used")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
            }
            .frame(width: 116, height: 116)

            VStack(alignment: .leading, spacing: 4) {
                Text(isOver ? "Over budget" : "Left to spend")
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                Text(money(abs(remaining)))
                    .font(.title.bold())
                    .monospacedDigit()
                    .foregroundStyle(isOver ? Color.red : Color.primary)
                    .lineLimit(1)
                    .minimumScaleFactor(0.6)
                Text("Spent \(money(trip.spent))")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
                    .padding(.top, 4)
                Text("Budget \(money(trip.budget))")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
            }
            Spacer(minLength: 0)
        }
        .padding(18)
        .cardSurface()
    }

    private func row(_ expense: TripExpense) -> some View {
        Button {
            editing = expense
        } label: {
            HStack(spacing: 12) {
                Image(systemName: expense.kind.icon)
                    .font(.system(size: 14, weight: .semibold))
                    .foregroundStyle(.white)
                    .frame(width: 32, height: 32)
                    .background(expense.kind.color)
                    .clipShape(Circle())
                Text(expense.title)
                    .lineLimit(1)
                Spacer()
                Text(money(expense.amount))
                    .fontWeight(.semibold)
                    .monospacedDigit()
            }
            .foregroundStyle(Color.primary)
            .padding(.horizontal, 14)
            .frame(minHeight: 56)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityHint("Edit expense")
    }

    private func save(_ expense: TripExpense) {
        if let index = trip.expenses.firstIndex(where: { $0.id == expense.id }) {
            trip.expenses[index] = expense
        } else {
            trip.expenses.append(expense)
        }
    }
}

struct ExpenseEditor: View {
    @Environment(\.dismiss) private var dismiss
    private let isNew: Bool
    private let onSave: (TripExpense) -> Void
    private let onDelete: (() -> Void)?

    @State private var draft: TripExpense
    @State private var amountText: String

    init(expense: TripExpense?, onSave: @escaping (TripExpense) -> Void, onDelete: (() -> Void)?) {
        self.isNew = expense == nil
        self.onSave = onSave
        self.onDelete = onDelete
        _draft = State(initialValue: expense ?? TripExpense(title: "", amount: 0, kind: .food))
        _amountText = State(initialValue: expense.map { amountInput($0.amount) } ?? "")
    }

    private var amount: Double? {
        guard let value = parseAmount(amountText), value > 0 else { return nil }
        return value
    }

    var body: some View {
        NavigationStack {
            Form {
                Section("Amount ($)") {
                    TextField("0", text: $amountText)
                        .keyboardType(.decimalPad)
                        .font(.title2.bold())
                }
                Section("Details") {
                    TextField("Lunch, for example (optional)", text: $draft.title)
                    Picker("Type", selection: $draft.kind) {
                        ForEach(ActivityKind.allCases) { kind in
                            Text(kind.name).tag(kind)
                        }
                    }
                }
                if let onDelete {
                    Section {
                        Button("Delete expense", role: .destructive) {
                            onDelete()
                            dismiss()
                        }
                    }
                }
            }
            .navigationTitle(isNew ? "New expense" : "Edit expense")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Save") { save() }
                        .disabled(amount == nil)
                }
            }
        }
    }

    private func save() {
        guard let amount else { return }
        var result = draft
        result.amount = amount
        let title = trimmed(draft.title)
        result.title = title.isEmpty ? draft.kind.name : title
        onSave(result)
        dismiss()
    }
}
