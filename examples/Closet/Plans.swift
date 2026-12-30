// PocketSwift: calendar-data-only
import Foundation
import SwiftUI

// Store a calendar day, not a UTC midnight. A saved outfit should stay on the
// selected date after the user travels to a different time zone.
struct WearPlan: Codable, Equatable, Identifiable {
    let year, month, day, look: Int

    init(_ date: Date, look: Int) {
        let parts = Calendar.current.dateComponents([.year, .month, .day], from: date)
        year = parts.year ?? 0
        month = parts.month ?? 0
        day = parts.day ?? 0
        self.look = look
    }

    var id: Int { year * 10000 + month * 100 + day }
    var title: String { "\(year) 年 \(month) 月 \(day) 日" }
    var date: Date {
        Calendar.current.date(from: DateComponents(year: year, month: month, day: day, hour: 12))
            ?? Date()
    }
}

struct Plans: View {
    @Environment(\.dismiss) private var dismiss
    @State private var removal: WearPlan?
    @Binding var plans: [WearPlan]
    let select: (WearPlan) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            HStack {
                Text("穿搭日历").font(.title).bold()
                Spacer()
                Button("返回搭配") { dismiss() }
            }
            Text("按日期排列  ·  \(plans.count) 套").font(.caption).foregroundStyle(.secondary)
            if plans.isEmpty {
                Text("还没有计划。在搭配页选好日期后，点保存。")
                    .foregroundStyle(.secondary)
                Spacer()
            } else {
                ScrollView {
                    VStack(spacing: 12) {
                        ForEach(plans) { plan in
                            row(plan)
                        }
                    }
                }
            }
        }
        .padding(20)
        .alert(
            "移除这天的计划？",
            isPresented: Binding(
                get: { removal != nil },
                set: { if !$0 { removal = nil } }
            )
        ) {
            Button("取消", role: .cancel) {}
            Button("移除", role: .destructive) {
                if let id = removal?.id { plans.removeAll { $0.id == id } }
            }
        }
    }

    func row(_ plan: WearPlan) -> some View {
        HStack(spacing: 12) {
            Button {
                select(plan)
                dismiss()
            } label: {
                HStack(spacing: 12) {
                    FlatLay(look: outfits[plan.look])
                        .frame(width: 72, height: 62)
                    VStack(alignment: .leading, spacing: 4) {
                        Text(plan.title).font(.caption).foregroundStyle(.secondary)
                        Text(outfits[plan.look].title).font(.headline)
                    }
                    Spacer()
                }
            }.buttonStyle(.plain)
            Button {
                removal = plan
            } label: {
                Image(systemName: "trash").padding(10)
            }.foregroundStyle(.secondary).accessibilityLabel("移除 " + plan.title)
        }
        .padding(12)
        .background(Color.gray.opacity(0.1)).cornerRadius(18)
    }
}
