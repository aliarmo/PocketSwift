import SwiftUI

enum Theme {
    static let accent = Color(red: 0.36, green: 0.35, blue: 0.90)
    static let accentLight = Color(red: 0.62, green: 0.40, blue: 0.94)

    static func color(for priority: TodoPriority) -> Color {
        switch priority {
        case .high: return .red
        case .medium: return .orange
        case .low: return .blue
        }
    }

    static var gradient: LinearGradient {
        LinearGradient(colors: [accent, accentLight], startPoint: .topLeading, endPoint: .bottomTrailing)
    }
}

struct ProgressCard: View {
    let done: Int
    let total: Int

    private var fraction: Double {
        total == 0 ? 0 : Double(done) / Double(total)
    }

    private var message: String {
        if total == 0 { return "写下第一件要做的事" }
        if done == total { return "全部完成，干得漂亮！" }
        return "还有 \(total - done) 件待完成"
    }

    var body: some View {
        let cornerRadius = 24.0 // @tune 0...40 step 2

        HStack(spacing: 16) {
            VStack(alignment: .leading, spacing: 6) {
                Text(message)
                    .font(.headline)
                Text("已完成 \(done) / \(total)")
                    .font(.subheadline)
                    .opacity(0.9)
            }
            Spacer()
            ZStack {
                Circle()
                    .stroke(Color.white.opacity(0.25), lineWidth: 7)
                Circle()
                    .trim(from: 0, to: fraction)
                    .stroke(Color.white, style: StrokeStyle(lineWidth: 7, lineCap: .round))
                    .rotationEffect(.degrees(-90))
                Text("\(Int(fraction * 100))%")
                    .font(.caption)
                    .fontWeight(.bold)
                    .monospacedDigit()
            }
            .frame(width: 60, height: 60)
        }
        .foregroundStyle(.white)
        .padding(20)
        .background(Theme.gradient)
        .clipShape(RoundedRectangle(cornerRadius: cornerRadius))
        .accessibilityElement(children: .combine)
    }
}

struct TodoRow: View {
    let item: TodoItem
    let onToggle: () -> Void
    let onEdit: () -> Void

    private var statusText: String {
        var parts = [item.isDone ? "已完成" : "未完成", "优先级\(item.priority.title)"]
        if let dueDate = item.dueDate {
            parts.append("截止日期\(DueDate.label(dueDate))")
        }
        if item.isOverdue { parts.append("已逾期") }
        return parts.joined(separator: "，")
    }

    var body: some View {
        HStack(spacing: 4) {
            Button(action: onToggle) {
                HStack(spacing: 14) {
                    Image(systemName: item.isDone ? "checkmark.circle.fill" : "circle")
                        .font(.title2)
                        .foregroundStyle(item.isDone ? Theme.accent : Color.secondary)
                    VStack(alignment: .leading, spacing: 4) {
                        Text(item.title)
                            .strikethrough(item.isDone)
                            .foregroundStyle(item.isDone ? Color.secondary : Color.primary)
                            .multilineTextAlignment(.leading)
                        details
                    }
                    Spacer(minLength: 0)
                }
                .frame(minHeight: 44)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel(item.title)
            .accessibilityValue(statusText)

            Button(action: onEdit) {
                Image(systemName: "info.circle")
                    .font(.title3)
                    .foregroundStyle(Theme.accent)
                    .frame(width: 44, height: 44)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel("编辑\(item.title)")
        }
    }

    private var details: some View {
        HStack(spacing: 12) {
            HStack(spacing: 4) {
                Image(systemName: "flag.fill")
                Text(item.priority.title)
            }
            .foregroundStyle(item.isDone ? Color.secondary : Theme.color(for: item.priority))

            if let dueDate = item.dueDate {
                HStack(spacing: 4) {
                    Image(systemName: "calendar")
                    Text(DueDate.label(dueDate) + (item.isOverdue ? " 已逾期" : ""))
                }
                .foregroundStyle(item.isOverdue ? Color.red : Color.secondary)
            }
        }
        .font(.caption)
    }
}

struct OptionChip: View {
    let icon: String
    let title: String
    let color: Color

    var body: some View {
        HStack(spacing: 6) {
            Image(systemName: icon)
            Text(title)
        }
        .font(.subheadline)
        .foregroundStyle(color)
        .padding(.horizontal, 14)
        .frame(height: 44)
        .background(color.opacity(0.12))
        .clipShape(Capsule())
    }
}

struct AddBar: View {
    @Binding var text: String
    @Binding var priority: TodoPriority
    @Binding var dueDate: Date?
    let onAdd: () -> Void
    let onPickDate: () -> Void
    @FocusState private var isFocused: Bool

    private var isEmpty: Bool {
        text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    var body: some View {
        VStack(spacing: 8) {
            optionRow
            inputRow
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 10)
        .background(.ultraThinMaterial)
    }

    private var optionRow: some View {
        HStack(spacing: 10) {
            Menu {
                Button("高") { priority = .high }
                Button("中") { priority = .medium }
                Button("低") { priority = .low }
            } label: {
                OptionChip(icon: "flag.fill", title: "优先级：\(priority.title)", color: Theme.color(for: priority))
            }

            Menu {
                Button("今天") { dueDate = DueDate.daysFromToday(0) }
                Button("明天") { dueDate = DueDate.daysFromToday(1) }
                Button("一周后") { dueDate = DueDate.daysFromToday(7) }
                Button("选择日期…", action: onPickDate)
                Button("不设日期") { dueDate = nil }
            } label: {
                OptionChip(
                    icon: "calendar",
                    title: dueDate.map { DueDate.label($0) } ?? "截止日期",
                    color: dueDate == nil ? Color.secondary : Theme.accent
                )
            }
            Spacer(minLength: 0)
        }
    }

    private var inputRow: some View {
        HStack(spacing: 10) {
            TextField("添加待办…", text: $text)
                .focused($isFocused)
                .submitLabel(.done)
                .onSubmit(submit)
                .padding(.horizontal, 18)
                .frame(height: 48)
                .background(Color(.secondarySystemGroupedBackground))
                .clipShape(Capsule())

            Button(action: submit) {
                Image(systemName: "plus")
                    .font(.title3)
                    .fontWeight(.bold)
                    .foregroundStyle(.white)
                    .frame(width: 48, height: 48)
                    .background(Theme.gradient)
                    .clipShape(Circle())
            }
            .buttonStyle(.plain)
            .disabled(isEmpty)
            .opacity(isEmpty ? 0.45 : 1)
            .accessibilityLabel("添加")
        }
    }

    private func submit() {
        guard !isEmpty else { return }
        onAdd()
        isFocused = true
    }
}
