import SwiftUI

func rgb(_ hex: UInt32) -> Color {
    Color(
        red: Double((hex >> 16) & 0xFF) / 255,
        green: Double((hex >> 8) & 0xFF) / 255,
        blue: Double(hex & 0xFF) / 255
    )
}

enum Palette {
    static let accent = rgb(0xDB5320)
    static let page = Color(.systemGroupedBackground)
    static let card = Color(.secondarySystemGroupedBackground)
    static let track = Color.gray.opacity(0.2)
}

enum TripTheme: String, Codable, CaseIterable, Identifiable {
    case blossom, mountain, ocean, sunset

    var id: String { rawValue }

    var name: String {
        switch self {
        case .blossom: return "Blossom"
        case .mountain: return "Mountain"
        case .ocean: return "Ocean"
        case .sunset: return "Sunset"
        }
    }

    var sky: [Color] {
        switch self {
        case .blossom: return [rgb(0x9C3D66), rgb(0xE58FA0)]
        case .mountain: return [rgb(0x1F5F6B), rgb(0x7DB8A4)]
        case .ocean: return [rgb(0x1B4F8F), rgb(0x6DB4D8)]
        case .sunset: return [rgb(0x7A2E4D), rgb(0xEE8A4A)]
        }
    }

    var hills: [Color] {
        switch self {
        case .blossom: return [rgb(0xB9557A), rgb(0x86315A), rgb(0x54203F)]
        case .mountain: return [rgb(0x3F8A7C), rgb(0x24645F), rgb(0x123F42)]
        case .ocean: return [rgb(0x3A83B8), rgb(0x225F9A), rgb(0x123A6B)]
        case .sunset: return [rgb(0xC25A44), rgb(0x8A3547), rgb(0x4E1F38)]
        }
    }
}

struct HillShape: Shape {
    var phase: Double
    var base: Double
    var swing: Double

    func path(in rect: CGRect) -> Path {
        var path = Path()
        path.move(to: CGPoint(x: rect.minX, y: rect.maxY))
        let steps = 48
        for step in 0...steps {
            let t = Double(step) / Double(steps)
            let wave = sin(t * 5.2 + phase) * 0.65 + sin(t * 11 + phase * 2) * 0.35
            let y = rect.minY + rect.height * (base + wave * swing)
            path.addLine(to: CGPoint(x: rect.minX + rect.width * t, y: y))
        }
        path.addLine(to: CGPoint(x: rect.maxX, y: rect.maxY))
        path.closeSubpath()
        return path
    }
}

struct SceneryView: View {
    let theme: TripTheme

    var body: some View {
        ZStack {
            LinearGradient(colors: theme.sky, startPoint: .top, endPoint: .bottom)
            GeometryReader { geo in
                Circle()
                    .fill(Color.white.opacity(0.75))
                    .frame(width: 46, height: 46)
                    .position(x: geo.size.width * 0.78, y: geo.size.height * 0.4)
            }
            HillShape(phase: 0.6, base: 0.56, swing: 0.10).fill(theme.hills[0])
            HillShape(phase: 2.4, base: 0.68, swing: 0.08).fill(theme.hills[1])
            HillShape(phase: 4.4, base: 0.82, swing: 0.06).fill(theme.hills[2])
        }
        .accessibilityHidden(true)
    }
}

struct ProgressBar: View {
    let value: Double
    let color: Color

    var body: some View {
        GeometryReader { geo in
            ZStack(alignment: .leading) {
                Capsule().fill(Palette.track)
                Capsule()
                    .fill(color)
                    .frame(width: geo.size.width * max(0, min(1, value)))
            }
        }
        .frame(height: 6)
        .accessibilityHidden(true)
    }
}

extension View {
    func cardSurface() -> some View {
        self
            .background(Palette.card)
            .clipShape(RoundedRectangle(cornerRadius: 16))
    }
}

/// Full-width add button with a dashed border
struct AddRowButton: View {
    let title: String
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: 8) {
                Image(systemName: "plus")
                Text(title)
            }
            .font(.subheadline.weight(.semibold))
            .foregroundStyle(Palette.accent)
            .frame(maxWidth: .infinity, minHeight: 50)
            .overlay(
                RoundedRectangle(cornerRadius: 14)
                    .stroke(Palette.accent.opacity(0.5), style: StrokeStyle(lineWidth: 1.5, dash: [6, 5]))
            )
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }
}
