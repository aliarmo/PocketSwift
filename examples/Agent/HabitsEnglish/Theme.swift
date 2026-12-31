import SwiftUI

enum Theme {
    static let jade = Color(red: 0.08, green: 0.60, blue: 0.48)
    static let flame = Color(red: 0.96, green: 0.48, blue: 0.20)

    static let palette: [Color] = [
        Color(red: 0.94, green: 0.42, blue: 0.32),
        Color(red: 0.18, green: 0.58, blue: 0.88),
        Color(red: 0.55, green: 0.42, blue: 0.86),
        Color(red: 0.12, green: 0.64, blue: 0.50),
        Color(red: 0.90, green: 0.62, blue: 0.12),
        Color(red: 0.88, green: 0.38, blue: 0.60)
    ]

    static let icons = [
        "star.fill", "drop.fill", "book.fill", "figure.run", "dumbbell.fill",
        "moon.zzz.fill", "sunrise.fill", "leaf.fill", "carrot.fill", "pencil",
        "music.note", "brain.head.profile", "heart.fill", "banknote.fill", "paintpalette.fill"
    ]
}

struct ScreenBackground: View {
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        (scheme == .dark
            ? Color(red: 0.05, green: 0.08, blue: 0.08)
            : Color(red: 0.94, green: 0.97, blue: 0.95))
            .ignoresSafeArea()
    }
}

struct CardModifier: ViewModifier {
    @Environment(\.colorScheme) private var scheme

    func body(content: Content) -> some View {
        content
            .padding(16)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(
                RoundedRectangle(cornerRadius: 22)
                    .fill(scheme == .dark ? Color(red: 0.10, green: 0.15, blue: 0.14) : Color.white)
            )
    }
}

extension View {
    func card() -> some View { modifier(CardModifier()) }
}

struct HabitIcon: View {
    let habit: Habit
    var size: CGFloat = 44

    var body: some View {
        Image(systemName: habit.icon)
            .font(.system(size: size * 0.44, weight: .semibold))
            .foregroundStyle(habit.color)
            .frame(width: size, height: size)
            .background(RoundedRectangle(cornerRadius: size * 0.32).fill(habit.color.opacity(0.16)))
            .accessibilityHidden(true)
    }
}

struct CheckButton: View {
    let habit: Habit
    let isDone: Bool
    let action: () -> Void

    var body: some View {
        Button {
            withAnimation(.spring(response: 0.3, dampingFraction: 0.6)) { action() }
        } label: {
            ZStack {
                Circle()
                    .fill(isDone ? habit.color : Color.clear)
                Circle()
                    .strokeBorder(habit.color.opacity(isDone ? 0 : 0.5), lineWidth: 2.5)
                Image(systemName: "checkmark")
                    .font(.system(size: 17, weight: .bold))
                    .foregroundStyle(Color.white)
                    .scaleEffect(isDone ? 1 : 0.3)
                    .opacity(isDone ? 1 : 0)
            }
            .frame(width: 40, height: 40)
            .frame(width: 48, height: 48)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .sensoryFeedback(.impact, trigger: isDone)
        .accessibilityLabel("Check in \(habit.name)")
        .accessibilityValue(isDone ? "Done" : "Not done")
    }
}
