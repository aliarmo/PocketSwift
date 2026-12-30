import Foundation
import PhotosUI
import SwiftUI
import UIKit

@main
struct ClosetApp: App {
    var body: some Scene { WindowGroup { StyleBook() } }
}

struct StyleBook: View {
    @State private var occasion = 0
    @State private var variation = 0
    @State private var date = Date()
    @State private var pickerItem: PhotosPickerItem?
    @State private var photo: UIImage?
    @State private var loading = false
    @State private var problem = ""
    @State private var plans: [WearPlan] = []
    @State private var showingPlans = false
    @State private var restored = false
    @AppStorage("schedule") private var schedule = Data()
    @AppStorage("look") private var favorite = -1

    private let ink = Color(red: 0.15, green: 0.19, blue: 0.17)
    private let paper = Color(red: 0.95, green: 0.94, blue: 0.90)
    private var index: Int { (occasion * 2 + variation) % outfits.count }
    private var look: Outfit { outfits[index] }

    private var day: WearPlan { WearPlan(date, look: index) }
    private var existing: WearPlan? { plans.first { $0.id == day.id } }

    private func wear(_ look: Int) {
        occasion = look / 2
        variation = look % 2
        photo = nil
        pickerItem = nil
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                HStack {
                    VStack(alignment: .leading, spacing: 1) {
                        Text("WARDROBE    /    01").font(.caption2).bold().foregroundStyle(.secondary)
                        Text("搭配手记").font(.largeTitle).bold()
                    }
                    Spacer()
                    Button {
                        showingPlans = true
                    } label: {
                        Image(systemName: "calendar").font(.title2).foregroundStyle(.primary).padding(10)
                    }.accessibilityLabel("穿搭日历")
                    Button {
                        withAnimation(.snappy) { favorite = favorite == index ? -1 : index }
                    } label: {
                        Image(systemName: favorite == index ? "heart.fill" : "heart")
                            .font(.title2).foregroundStyle(favorite == index ? .pink : .primary)
                            .padding(10)
                    }
                    .accessibilityLabel(favorite == index ? "取消收藏" : "收藏搭配")
                }
                Picker("场合", selection: $occasion) {
                    Text("日常").tag(0)
                    Text("通勤").tag(1)
                    Text("周末").tag(2)
                }.pickerStyle(.segmented)
                card
                buttons
                if !problem.isEmpty { Text(problem).font(.caption).foregroundStyle(.red) }
                Divider()
                HStack(spacing: 12) {
                    DatePicker("计划穿搭", selection: $date, displayedComponents: .date)
                    Button(existing == day ? "已安排" : existing == nil ? "保存" : "替换") {
                        let plan = day
                        plans.removeAll { $0.id == plan.id }
                        plans.append(plan)
                        plans.sort { $0.id < $1.id }
                    }
                    .disabled(existing == day)
                }
                if outfits.indices.contains(favorite) {
                    HStack {
                        Text("已收藏 · " + outfits[favorite].title).font(.subheadline)
                        Spacer()
                        Button("查看") { wear(favorite) }
                    }
                } else {
                    Text("点日历查看计划。照片仅在本次预览中显示。")
                        .font(.caption).foregroundStyle(.secondary)
                }
            }
            .padding(22)
            .frame(maxWidth: 540)
        }
        .sheet(isPresented: $showingPlans) {
            Plans(plans: $plans) { plan in
                date = plan.date
                wear(plan.look)
            }
        }
        .onAppear {
            guard !restored else { return }
            restored = true
            if let saved = try? JSONDecoder().decode([WearPlan].self, from: schedule) {
                plans = saved.filter { outfits.indices.contains($0.look) }
            }
        }
        .onChange(of: plans) { _, next in
            if let data = try? JSONEncoder().encode(next) { schedule = data }
        }
        .onChange(of: occasion) { _, _ in
            photo = nil
            pickerItem = nil
        }
        .task(id: pickerItem) {
            problem = ""
            guard let item = pickerItem else {
                loading = false
                return
            }
            loading = true
            do {
                if let bytes = try await item.loadTransferable(type: Data.self),
                    let image = UIImage(data: bytes)
                {
                    try Task.checkCancellation()
                    photo = image
                } else if !Task.isCancelled {
                    problem = "无法读取这张照片，请尝试其他图片。"
                }
            } catch {
                if !Task.isCancelled { problem = "没有读到照片，请重新选择。" }
            }
            if !Task.isCancelled { loading = false }
        }
    }

    var card: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Text("LOOK    /    0\(index + 1)").font(.caption).bold()
                Spacer()
                HStack(spacing: 5) {
                    Circle().fill(look.jacket).frame(width: 14, height: 14)
                    Circle().fill(look.pants).frame(width: 14, height: 14)
                    Circle().fill(look.bag).frame(width: 14, height: 14)
                }
            }
            if let photo {
                Image(uiImage: photo).resizable().scaledToFill()
                    .frame(maxWidth: .infinity).frame(height: 236).clipped().cornerRadius(14)
            } else {
                FlatLay(look: look).frame(height: 236)
            }
            Text(look.title).font(.title2).bold()
            Text(look.caption).font(.subheadline)
        }
        .padding(18)
        .foregroundStyle(ink)
        .background(paper).cornerRadius(24)
        .overlay(alignment: .center) {
            if loading { ProgressView().padding(16).background(.white).cornerRadius(20) }
        }
    }

    var buttons: some View {
        HStack(spacing: 12) {
            Button {
                withAnimation(.snappy) {
                    photo = nil
                    pickerItem = nil
                    variation = 1 - variation
                }
            } label: {
                Label("换个配色", systemImage: "arrow.clockwise").bold().padding(.vertical, 12)
                    .frame(maxWidth: .infinity).foregroundStyle(.white).background(ink).cornerRadius(24)
            }
            PhotosPicker(selection: $pickerItem, matching: .images) {
                Label("试试照片", systemImage: "photo").bold().padding(.vertical, 12)
                    .frame(maxWidth: .infinity).foregroundStyle(ink).background(paper).cornerRadius(24)
            }
        }
    }
}
