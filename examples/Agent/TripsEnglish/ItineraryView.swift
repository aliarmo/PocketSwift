import SwiftUI

struct ItineraryView: View {
    @Binding var trip: Trip
    @State private var selectedDay: Int
    @State private var showingNew = false
    @State private var editing: TripActivity?

    init(trip: Binding<Trip>) {
        _trip = trip
        _selectedDay = State(initialValue: trip.wrappedValue.currentDay)
    }

    private var day: Int { min(selectedDay, trip.dayCount - 1) }

    var body: some View {
        let items = trip.activities(on: day)

        VStack(alignment: .leading, spacing: 16) {
            dayStrip

            if items.isEmpty {
                VStack(spacing: 6) {
                    Text("Nothing planned yet")
                        .font(.headline)
                    Text("Keep the day free, or add a place to visit.")
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                }
                .frame(maxWidth: .infinity)
                .padding(.vertical, 32)
            } else {
                VStack(spacing: 0) {
                    ForEach(items) { item in
                        row(item, isLast: item.id == items.last?.id)
                    }
                }
            }

            AddRowButton(title: "Add activity") { showingNew = true }
        }
        .sheet(isPresented: $showingNew) {
            ActivityEditor(activity: nil, day: day, trip: trip, onSave: save, onDelete: nil)
        }
        .sheet(item: $editing) { item in
            ActivityEditor(activity: item, day: item.day, trip: trip, onSave: save) {
                trip.activities.removeAll { $0.id == item.id }
            }
        }
    }

    private var dayStrip: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                ForEach(0..<trip.dayCount, id: \.self) { index in
                    let selected = index == day
                    let date = trip.date(ofDay: index)
                    Button {
                        withAnimation(.easeOut(duration: 0.2)) { selectedDay = index }
                    } label: {
                        VStack(spacing: 3) {
                            Text("Day \(index + 1)")
                                .font(.subheadline.weight(.semibold))
                            Text("\(dateText(date)) \(weekdayText(date))")
                                .font(.caption2)
                                .opacity(0.8)
                        }
                        .foregroundStyle(selected ? Color.white : Color.primary)
                        .padding(.horizontal, 14)
                        .frame(minHeight: 52)
                        .background(selected ? Palette.accent : Palette.card)
                        .clipShape(RoundedRectangle(cornerRadius: 14))
                    }
                    .buttonStyle(.plain)
                    .accessibilityAddTraits(selected ? .isSelected : [])
                }
            }
        }
    }

    private func row(_ item: TripActivity, isLast: Bool) -> some View {
        HStack(alignment: .top, spacing: 8) {
            Text(item.timeText)
                .font(.subheadline.weight(.semibold))
                .monospacedDigit()
                .foregroundStyle(.secondary)
                .frame(width: 46, height: 44, alignment: .leading)

            Button {
                toggle(item)
            } label: {
                Image(systemName: item.done ? "checkmark" : item.kind.icon)
                    .font(.system(size: 14, weight: .semibold))
                    .foregroundStyle(.white)
                    .frame(width: 32, height: 32)
                    .background(item.done ? Color.gray : item.kind.color)
                    .clipShape(Circle())
                    .frame(width: 44, height: 44)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel(item.done ? "Mark as not done" : "Mark as done")

            Button {
                editing = item
            } label: {
                VStack(alignment: .leading, spacing: 4) {
                    Text(item.title)
                        .font(.headline)
                        .strikethrough(item.done)
                        .foregroundStyle(item.done ? Color.secondary : Color.primary)
                    if !item.place.isEmpty {
                        HStack(spacing: 4) {
                            Image(systemName: "mappin")
                            Text(item.place)
                        }
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                    }
                    if !item.note.isEmpty {
                        Text(item.note)
                            .font(.footnote)
                            .foregroundStyle(.secondary)
                    }
                }
                .multilineTextAlignment(.leading)
                .padding(12)
                .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                .cardSurface()
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityHint("Edit activity")
        }
        .padding(.bottom, isLast ? 0 : 14)
        .background(alignment: .topLeading) {
            if !isLast {
                // 46 time column + 8 spacing + 22 half icon width
                Rectangle()
                    .fill(Palette.track)
                    .frame(width: 2)
                    .frame(maxHeight: .infinity)
                    .padding(.leading, 75)
                    .padding(.top, 38)
            }
        }
    }

    private func toggle(_ item: TripActivity) {
        guard let index = trip.activities.firstIndex(where: { $0.id == item.id }) else { return }
        trip.activities[index].done.toggle()
    }

    private func save(_ item: TripActivity) {
        if let index = trip.activities.firstIndex(where: { $0.id == item.id }) {
            trip.activities[index] = item
        } else {
            trip.activities.append(item)
        }
        selectedDay = item.day
    }
}

struct ActivityEditor: View {
    @Environment(\.dismiss) private var dismiss
    private let trip: Trip
    private let isNew: Bool
    private let onSave: (TripActivity) -> Void
    private let onDelete: (() -> Void)?

    @State private var draft: TripActivity
    @State private var time: Date

    init(activity: TripActivity?, day: Int, trip: Trip,
         onSave: @escaping (TripActivity) -> Void, onDelete: (() -> Void)?) {
        let initial = activity ?? TripActivity(day: day, minutes: 10 * 60, title: "", kind: .sight)
        self.trip = trip
        self.isNew = activity == nil
        self.onSave = onSave
        self.onDelete = onDelete
        _draft = State(initialValue: initial)
        let calendar = Calendar.current
        let date = calendar.date(bySettingHour: initial.minutes / 60, minute: initial.minutes % 60,
                                 second: 0, of: Date()) ?? Date()
        _time = State(initialValue: date)
    }

    var body: some View {
        NavigationStack {
            Form {
                Section("Activity") {
                    TextField("What to do", text: $draft.title)
                    TextField("Place (optional)", text: $draft.place)
                    Picker("Type", selection: $draft.kind) {
                        ForEach(ActivityKind.allCases) { kind in
                            Text(kind.name).tag(kind)
                        }
                    }
                }
                Section("Time") {
                    Picker("Date", selection: $draft.day) {
                        ForEach(0..<trip.dayCount, id: \.self) { index in
                            Text("Day \(index + 1) · \(dateText(trip.date(ofDay: index)))").tag(index)
                        }
                    }
                    DatePicker("Start time", selection: $time, displayedComponents: .hourAndMinute)
                }
                Section("Notes") {
                    TextField("Booking number, reminders… (optional)", text: $draft.note)
                }
                if let onDelete {
                    Section {
                        Button("Delete activity", role: .destructive) {
                            onDelete()
                            dismiss()
                        }
                    }
                }
            }
            .navigationTitle(isNew ? "Add activity" : "Edit activity")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Save") { save() }
                        .disabled(trimmed(draft.title).isEmpty)
                }
            }
        }
    }

    private func save() {
        let parts = Calendar.current.dateComponents([.hour, .minute], from: time)
        var result = draft
        result.title = trimmed(draft.title)
        result.place = trimmed(draft.place)
        result.note = trimmed(draft.note)
        result.minutes = (parts.hour ?? 0) * 60 + (parts.minute ?? 0)
        onSave(result)
        dismiss()
    }
}
