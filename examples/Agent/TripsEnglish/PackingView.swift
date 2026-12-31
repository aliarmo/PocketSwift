import SwiftUI

struct PackingView: View {
    @Binding var trip: Trip
    @State private var newName = ""
    @State private var newCategory: PackCategory = .clothes
    @State private var organizing = false

    private var summary: String {
        if trip.packing.isEmpty { return "Nothing on the list" }
        let left = trip.packing.count - trip.packedCount
        return left == 0 ? "All packed and ready to go" : "\(left) left to pack"
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            VStack(alignment: .leading, spacing: 10) {
                HStack {
                    Text(summary)
                        .font(.headline)
                    Spacer()
                    if !trip.packing.isEmpty {
                        Button(organizing ? "Done" : "Edit") {
                            withAnimation { organizing.toggle() }
                        }
                        .font(.subheadline.weight(.semibold))
                        .frame(minWidth: 44, minHeight: 44)
                    }
                }
                ProgressBar(value: trip.packedRatio, color: ActivityKind.sight.color)
                Text("Packed \(trip.packedCount) / \(trip.packing.count)")
                    .font(.caption)
                    .monospacedDigit()
                    .foregroundStyle(.secondary)
            }
            .padding(16)
            .cardSurface()

            addBar

            ForEach(PackCategory.allCases) { category in
                let items = trip.packing.filter { $0.category == category }
                if !items.isEmpty {
                    group(category, items)
                }
            }
        }
    }

    private var addBar: some View {
        HStack(spacing: 8) {
            Picker("Category", selection: $newCategory) {
                ForEach(PackCategory.allCases) { category in
                    Text(category.name).tag(category)
                }
            }
            .pickerStyle(.menu)
            .labelsHidden()

            TextField("Add item", text: $newName)
                .submitLabel(.done)
                .onSubmit(add)
                .frame(minHeight: 44)

            Button(action: add) {
                Image(systemName: "plus.circle.fill")
                    .font(.title2)
                    .frame(width: 44, height: 44)
                    .contentShape(Rectangle())
            }
            .disabled(trimmed(newName).isEmpty)
            .accessibilityLabel("Add item")
        }
        .padding(.horizontal, 8)
        .padding(.vertical, 4)
        .cardSurface()
    }

    private func group(_ category: PackCategory, _ items: [PackItem]) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 6) {
                Image(systemName: category.icon)
                Text(category.name)
            }
            .font(.subheadline.weight(.semibold))
            .foregroundStyle(.secondary)

            VStack(spacing: 0) {
                ForEach(items) { item in
                    row(item)
                    if item.id != items.last?.id {
                        Divider().padding(.leading, 50)
                    }
                }
            }
            .cardSurface()
        }
    }

    private func row(_ item: PackItem) -> some View {
        HStack(spacing: 0) {
            Button {
                toggle(item)
            } label: {
                HStack(spacing: 12) {
                    Image(systemName: item.packed ? "checkmark.circle.fill" : "circle")
                        .font(.title3)
                        .foregroundStyle(item.packed ? ActivityKind.sight.color : Color.secondary)
                    Text(item.name)
                        .strikethrough(item.packed)
                        .foregroundStyle(item.packed ? Color.secondary : Color.primary)
                    Spacer()
                }
                .padding(.leading, 14)
                .frame(minHeight: 48)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityValue(item.packed ? "Packed" : "Not packed")

            if organizing {
                Button {
                    withAnimation { trip.packing.removeAll { $0.id == item.id } }
                    if trip.packing.isEmpty { organizing = false }
                } label: {
                    Image(systemName: "trash")
                        .foregroundStyle(.red)
                        .frame(width: 48, height: 48)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Delete \(item.name)")
            }
        }
    }

    private func toggle(_ item: PackItem) {
        guard let index = trip.packing.firstIndex(where: { $0.id == item.id }) else { return }
        withAnimation(.easeOut(duration: 0.2)) {
            trip.packing[index].packed.toggle()
        }
    }

    private func add() {
        let name = trimmed(newName)
        guard !name.isEmpty else { return }
        withAnimation {
            trip.packing.append(PackItem(name: name, category: newCategory))
        }
        newName = ""
    }
}
