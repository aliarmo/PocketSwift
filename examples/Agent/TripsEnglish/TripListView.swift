import SwiftUI

struct TripListView: View {
    @EnvironmentObject private var store: TripStore
    @State private var showingNewTrip = false

    private var upcoming: [Trip] {
        store.trips.filter { !$0.isPast }.sorted { $0.startDate < $1.startDate }
    }

    private var past: [Trip] {
        store.trips.filter { $0.isPast }.sorted { $0.startDate > $1.startDate }
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 18) {
                    if store.trips.isEmpty {
                        emptyState
                    }
                    ForEach(upcoming) { trip in
                        link(to: trip)
                    }
                    if !past.isEmpty {
                        Text("Past trips")
                            .font(.title3.bold())
                            .padding(.top, 8)
                        ForEach(past) { trip in
                            link(to: trip)
                        }
                    }
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 12)
            }
            .background(Palette.page.ignoresSafeArea())
            .navigationTitle("My trips")
            .navigationDestination(for: UUID.self) { id in
                if let trip = store.trips.first(where: { $0.id == id }) {
                    TripDetailView(trip: store.binding(for: trip))
                }
            }
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button {
                        showingNewTrip = true
                    } label: {
                        Image(systemName: "plus")
                    }
                    .accessibilityLabel("New trip")
                }
            }
            .sheet(isPresented: $showingNewTrip) {
                TripEditor(trip: nil) { store.add($0) }
            }
        }
    }

    private func link(to trip: Trip) -> some View {
        NavigationLink(value: trip.id) {
            TripCard(trip: trip)
        }
        .buttonStyle(.plain)
    }

    private var emptyState: some View {
        VStack(spacing: 14) {
            Image(systemName: "map")
                .font(.system(size: 44))
                .foregroundStyle(Palette.accent)
            Text("Where to next?")
                .font(.title3.bold())
            Text("Create a trip to plan its days, packing and budget.")
                .font(.subheadline)
                .foregroundStyle(.secondary)
                .multilineTextAlignment(.center)
            Button("New trip") { showingNewTrip = true }
                .buttonStyle(.borderedProminent)
                .controlSize(.large)
        }
        .frame(maxWidth: .infinity)
        .padding(.top, 100)
    }
}

struct TripCard: View {
    let trip: Trip

    var body: some View {
        let sceneryHeight = 150.0 // @tune 110...220 step 10

        VStack(spacing: 0) {
            ZStack(alignment: .bottomLeading) {
                SceneryView(theme: trip.theme)
                VStack(alignment: .leading, spacing: 3) {
                    Text(trip.name)
                        .font(.title2.bold())
                        .lineLimit(1)
                    Text(trip.destination)
                        .font(.subheadline)
                        .lineLimit(1)
                }
                .foregroundStyle(.white)
                .shadow(color: .black.opacity(0.35), radius: 4, y: 1)
                .padding(16)
            }
            .frame(height: sceneryHeight)
            .clipped()

            VStack(spacing: 14) {
                HStack {
                    Text(trip.dateRangeText)
                        .foregroundStyle(.secondary)
                    Spacer()
                    Text(trip.statusText)
                        .fontWeight(.semibold)
                        .foregroundStyle(trip.isPast ? Color.secondary : Palette.accent)
                }
                .font(.subheadline)

                HStack(spacing: 20) {
                    meter("Packing", "\(trip.packedCount)/\(trip.packing.count)", trip.packedRatio, ActivityKind.sight.color)
                    meter("Budget", "\(Int(min(trip.spentRatio, 99) * 100))%", trip.spentRatio,
                          trip.spentRatio > 1 ? .red : Palette.accent)
                }
            }
            .padding(16)
        }
        .cardSurface()
        .contentShape(Rectangle())
    }

    private func meter(_ title: String, _ value: String, _ ratio: Double, _ color: Color) -> some View {
        VStack(spacing: 6) {
            HStack {
                Text(title).foregroundStyle(.secondary)
                Spacer()
                Text(value).monospacedDigit()
            }
            .font(.caption)
            ProgressBar(value: ratio, color: color)
        }
    }
}

struct TripEditor: View {
    @Environment(\.dismiss) private var dismiss
    private let original: Trip?
    private let onSave: (Trip) -> Void

    @State private var name: String
    @State private var destination: String
    @State private var startDate: Date
    @State private var dayCount: Int
    @State private var budgetText: String
    @State private var theme: TripTheme

    init(trip: Trip?, onSave: @escaping (Trip) -> Void) {
        self.original = trip
        self.onSave = onSave
        _name = State(initialValue: trip?.name ?? "")
        _destination = State(initialValue: trip?.destination ?? "")
        _startDate = State(initialValue: trip?.startDate ?? Calendar.current.startOfDay(for: Date()))
        _dayCount = State(initialValue: trip?.dayCount ?? 3)
        _budgetText = State(initialValue: trip.map { amountInput($0.budget) } ?? "3000")
        _theme = State(initialValue: trip?.theme ?? .sunset)
    }

    private var isValid: Bool {
        !trimmed(name).isEmpty && parseAmount(budgetText) != nil
    }

    var body: some View {
        NavigationStack {
            Form {
                Section("Destination") {
                    TextField("Trip name", text: $name)
                    TextField("City or region", text: $destination)
                }
                Section("Time") {
                    DatePicker("Start date", selection: $startDate, displayedComponents: .date)
                    Stepper("\(dayCount) \(dayCount == 1 ? "day" : "days")", value: $dayCount, in: 1...30)
                }
                Section("Total budget ($)") {
                    TextField("Amount", text: $budgetText)
                        .keyboardType(.decimalPad)
                }
                Section("Cover") {
                    HStack(spacing: 10) {
                        ForEach(TripTheme.allCases) { option in
                            themeButton(option)
                        }
                    }
                    .padding(.vertical, 4)
                }
            }
            .navigationTitle(original == nil ? "New trip" : "Edit trip")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Save") { save() }
                        .disabled(!isValid)
                }
            }
        }
    }

    private func themeButton(_ option: TripTheme) -> some View {
        Button {
            theme = option
        } label: {
            VStack(spacing: 6) {
                SceneryView(theme: option)
                    .frame(height: 56)
                    .clipShape(RoundedRectangle(cornerRadius: 10))
                    .overlay(
                        RoundedRectangle(cornerRadius: 10)
                            .stroke(theme == option ? Palette.accent : Color.clear, lineWidth: 3)
                    )
                Text(option.name)
                    .font(.caption)
                    .foregroundStyle(theme == option ? Color.primary : Color.secondary)
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(theme == option ? .isSelected : [])
    }

    private func save() {
        guard let budget = parseAmount(budgetText) else { return }
        let place = trimmed(destination)
        var trip = original ?? Trip(name: "", destination: "", startDate: startDate, dayCount: dayCount,
                                    budget: budget, theme: theme, packing: SampleData.starterPacking())
        trip.name = trimmed(name)
        trip.destination = place.isEmpty ? "To be decided" : place
        trip.startDate = Calendar.current.startOfDay(for: startDate)
        trip.dayCount = dayCount
        trip.budget = budget
        trip.theme = theme
        // When a trip gets shorter, move later activities to its last day
        for index in trip.activities.indices where trip.activities[index].day >= dayCount {
            trip.activities[index].day = dayCount - 1
        }
        onSave(trip)
        dismiss()
    }
}
