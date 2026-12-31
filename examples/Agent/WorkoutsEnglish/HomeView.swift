import SwiftUI

enum HomeSheet: Identifiable {
    case add
    case edit(Workout)
    case goals

    var id: String {
        switch self {
        case .add: return "add"
        case .edit(let workout): return workout.id.uuidString
        case .goals: return "goals"
        }
    }
}

enum HomeRoute: Hashable {
    case history
}

struct HomeView: View {
    @AppStorage(WorkoutStorage.key) private var workoutsJSON = ""
    @AppStorage("goalCalories") private var goalCalories = 400
    @AppStorage("goalMinutes") private var goalMinutes = 45
    @AppStorage("goalCount") private var goalCount = 2
    @Environment(\.scenePhase) private var scenePhase
    @State private var sheet: HomeSheet?
    @State private var path: [HomeRoute] = []
    @State private var now = Date()

    var body: some View {
        let workouts = WorkoutStorage.decode(workoutsJSON)
        let today = workouts.filter { Calendar.current.isDate($0.date, inSameDayAs: now) }

        NavigationStack(path: $path) {
            List {
                ActivityCard(
                    calories: today.reduce(0) { $0 + $1.calories },
                    minutes: today.reduce(0) { $0 + $1.minutes },
                    count: today.count,
                    goalCalories: goalCalories,
                    goalMinutes: goalMinutes,
                    goalCount: goalCount
                )
                .cardRow()

                WeekChartCard(days: WorkoutStats.week(workouts, now: now))
                    .cardRow()

                HStack {
                    Text("Recent workouts")
                        .font(.title3.bold())
                    Spacer()
                    if !workouts.isEmpty {
                        Button("See all") { path.append(.history) }
                            .font(.subheadline)
                            .buttonStyle(.borderless)
                            .frame(minHeight: 44)
                    }
                }
                .cardRow()

                if workouts.isEmpty {
                    ContentUnavailableView(
                        "No workouts yet",
                        systemImage: "figure.run",
                        description: Text("Tap the button below to log your first one")
                    )
                    .cardRow()
                } else {
                    ForEach(Array(workouts.prefix(5))) { workout in
                        WorkoutListItem(workout: workout) {
                            sheet = .edit(workout)
                        } onDelete: {
                            delete(workout)
                        }
                    }
                }
            }
            .listStyle(.plain)
            .scrollContentBackground(.hidden)
            .background(Theme.background)
            .navigationTitle("Today")
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button {
                        sheet = .goals
                    } label: {
                        Image(systemName: "target")
                    }
                    .accessibilityLabel("Set daily goals")
                }
            }
            .safeAreaInset(edge: .bottom) {
                Button {
                    sheet = .add
                } label: {
                    Label("Add workout", systemImage: "plus")
                        .font(.headline)
                        .foregroundStyle(.white)
                        .frame(maxWidth: .infinity, minHeight: 52)
                        .background(Theme.move, in: Capsule())
                }
                .buttonStyle(.plain)
                .padding(.horizontal, 20)
                .padding(.vertical, 8)
            }
            .navigationDestination(for: HomeRoute.self) { _ in
                HistoryView()
            }
        }
        .sheet(item: $sheet) { item in
            switch item {
            case .add:
                WorkoutEditor(workout: nil, onSave: save)
            case .edit(let workout):
                WorkoutEditor(workout: workout, onSave: save)
            case .goals:
                GoalsView()
            }
        }
        .onAppear {
            now = Date()
            if workoutsJSON.isEmpty {
                workoutsJSON = WorkoutStorage.encode(WorkoutStorage.samples())
            }
        }
        .onChange(of: scenePhase) { _, phase in
            if phase == .active { now = Date() }
        }
    }

    private func save(_ workout: Workout) {
        now = Date()
        withAnimation {
            workoutsJSON = WorkoutStorage.saving(workout, in: workoutsJSON)
        }
    }

    private func delete(_ workout: Workout) {
        withAnimation {
            workoutsJSON = WorkoutStorage.deleting(workout, in: workoutsJSON)
        }
    }
}

struct HistoryView: View {
    @AppStorage(WorkoutStorage.key) private var workoutsJSON = ""
    @State private var editing: Workout?

    var body: some View {
        let workouts = WorkoutStorage.decode(workoutsJSON)

        List {
            ForEach(workouts) { workout in
                WorkoutListItem(workout: workout) {
                    editing = workout
                } onDelete: {
                    withAnimation {
                        workoutsJSON = WorkoutStorage.deleting(workout, in: workoutsJSON)
                    }
                }
            }
        }
        .listStyle(.plain)
        .scrollContentBackground(.hidden)
        .background(Theme.background)
        .overlay {
            if workouts.isEmpty {
                ContentUnavailableView("No workouts yet", systemImage: "figure.run")
            }
        }
        .navigationTitle("All workouts")
        .navigationBarTitleDisplayMode(.inline)
        .sheet(item: $editing) { workout in
            WorkoutEditor(workout: workout) { updated in
                workoutsJSON = WorkoutStorage.saving(updated, in: workoutsJSON)
            }
        }
    }
}

#Preview {
    HomeView()
}
