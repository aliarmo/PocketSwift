import SwiftUI

enum Theme {
    static let accent = Color(red: 0.13, green: 0.58, blue: 0.25)
    static let deep = Color(red: 0.04, green: 0.34, blue: 0.14)
    static let mid = Color(red: 0.10, green: 0.50, blue: 0.21)
}

struct CategoryIcon: View {
    let category: EntryCategory
    var size: CGFloat = 40

    var body: some View {
        Image(systemName: category.symbol)
            .font(.system(size: size * 0.42, weight: .semibold))
            .foregroundStyle(Color.white)
            .frame(width: size, height: size)
            .background(category.color, in: Circle())
            .accessibilityHidden(true)
    }
}

struct MonthPicker: View {
    @Binding var month: Date

    private var isCurrent: Bool { Month.start(of: month) >= Month.start(of: Date()) }

    var body: some View {
        HStack {
            Button {
                month = Month.shift(month, by: -1)
            } label: {
                Image(systemName: "chevron.left")
                    .frame(width: 44, height: 44)
                    .contentShape(Rectangle())
            }
            .accessibilityLabel("上个月")

            Spacer()
            Text(Month.title(month))
                .font(.headline)
                .monospacedDigit()
            Spacer()

            Button {
                month = Month.shift(month, by: 1)
            } label: {
                Image(systemName: "chevron.right")
                    .frame(width: 44, height: 44)
                    .contentShape(Rectangle())
            }
            .disabled(isCurrent)
            .opacity(isCurrent ? 0.35 : 1)
            .accessibilityLabel("下个月")
        }
        .buttonStyle(.plain)
    }
}

struct BalanceCard: View {
    @Binding var month: Date
    let income: Int64
    let expense: Int64

    var body: some View {
        VStack(spacing: 14) {
            MonthPicker(month: $month)

            VStack(spacing: 4) {
                Text("本月结余")
                    .font(.subheadline)
                    .opacity(0.85)
                Text(Money.text(income - expense))
                    .font(.system(size: 38, weight: .bold, design: .rounded))
                    .monospacedDigit()
                    .lineLimit(1)
                    .minimumScaleFactor(0.5)
            }

            HStack {
                figure("收入", income)
                Rectangle()
                    .fill(Color.white.opacity(0.25))
                    .frame(width: 1, height: 34)
                figure("支出", expense)
            }
        }
        .foregroundStyle(Color.white)
        .padding(.horizontal, 12)
        .padding(.top, 8)
        .padding(.bottom, 20)
        .background(
            LinearGradient(colors: [Theme.mid, Theme.deep], startPoint: .topLeading, endPoint: .bottomTrailing),
            in: RoundedRectangle(cornerRadius: 24)
        )
    }

    private func figure(_ title: String, _ cents: Int64) -> some View {
        VStack(spacing: 2) {
            Text(title)
                .font(.caption)
                .opacity(0.85)
            Text(Money.text(cents))
                .font(.headline)
                .monospacedDigit()
                .lineLimit(1)
                .minimumScaleFactor(0.6)
        }
        .frame(maxWidth: .infinity)
    }
}

struct EntryRow: View {
    let entry: Entry

    var body: some View {
        HStack(spacing: 12) {
            CategoryIcon(category: entry.category)
            VStack(alignment: .leading, spacing: 2) {
                Text(entry.category.title)
                    .font(.body)
                if !entry.note.isEmpty {
                    Text(entry.note)
                        .font(.caption)
                        .foregroundStyle(Color.secondary)
                        .lineLimit(2)
                }
            }
            Spacer(minLength: 8)
            Text(Money.signed(entry))
                .font(.body)
                .fontWeight(.semibold)
                .monospacedDigit()
                .foregroundStyle(entry.kind == .income ? Theme.accent : Color.primary)
                .lineLimit(1)
        }
        .frame(minHeight: 44)
        .contentShape(Rectangle())
    }
}
