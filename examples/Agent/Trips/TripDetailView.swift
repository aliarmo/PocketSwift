import SwiftUI

enum DetailSection: String, CaseIterable, Identifiable {
    case itinerary = "时间线"
    case packing = "行李"
    case budget = "预算"

    var id: String { rawValue }
}

struct TripDetailView: View {
    @EnvironmentObject private var store: TripStore
    @Environment(\.dismiss) private var dismiss
    @Binding var trip: Trip

    @State private var section: DetailSection = .itinerary
    @State private var showingEditor = false
    @State private var confirmingDelete = false

    var body: some View {
        ScrollView {
            VStack(spacing: 18) {
                header

                Picker("内容", selection: $section) {
                    ForEach(DetailSection.allCases) { item in
                        Text(item.rawValue).tag(item)
                    }
                }
                .pickerStyle(.segmented)

                switch section {
                case .itinerary: ItineraryView(trip: $trip)
                case .packing: PackingView(trip: $trip)
                case .budget: BudgetView(trip: $trip)
                }
            }
            .padding(.horizontal, 16)
            .padding(.top, 8)
            .padding(.bottom, 32)
        }
        .scrollDismissesKeyboard(.interactively)
        .background(Palette.page.ignoresSafeArea())
        .navigationTitle(trip.name)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Menu {
                    Button {
                        showingEditor = true
                    } label: {
                        Label("编辑行程", systemImage: "pencil")
                    }
                    Button(role: .destructive) {
                        confirmingDelete = true
                    } label: {
                        Label("删除行程", systemImage: "trash")
                    }
                } label: {
                    Image(systemName: "ellipsis")
                }
                .accessibilityLabel("更多操作")
            }
        }
        .sheet(isPresented: $showingEditor) {
            TripEditor(trip: trip) { trip = $0 }
        }
        .alert("删除这个行程？", isPresented: $confirmingDelete) {
            Button("取消", role: .cancel) {}
            Button("删除", role: .destructive) {
                let id = trip.id
                dismiss()
                store.delete(id)
            }
        } message: {
            Text("时间线、行李清单和支出记录会一并删除。")
        }
    }

    private var header: some View {
        ZStack(alignment: .bottomLeading) {
            SceneryView(theme: trip.theme)
            HStack(alignment: .bottom) {
                VStack(alignment: .leading, spacing: 3) {
                    Text(trip.destination)
                        .font(.title3.bold())
                        .lineLimit(1)
                    Text("\(trip.dateRangeText) · \(trip.dayCount) 天")
                        .font(.caption)
                }
                Spacer()
                Text(trip.statusText)
                    .font(.caption.weight(.semibold))
            }
            .foregroundStyle(.white)
            .shadow(color: .black.opacity(0.35), radius: 4, y: 1)
            .padding(14)
        }
        .frame(height: 130)
        .clipShape(RoundedRectangle(cornerRadius: 16))
    }
}
