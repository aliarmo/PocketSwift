import SwiftUI

enum FloatPhase: CaseIterable {
    case rest, lift, settle

    var offset: CGFloat {
        switch self {
        case .rest: return 0
        case .lift: return -12
        case .settle: return 3
        }
    }

    var scale: CGFloat {
        switch self {
        case .rest: return 1
        case .lift: return 1.08
        case .settle: return 0.97
        }
    }

    var degrees: Double {
        switch self {
        case .rest: return 0
        case .lift: return -6
        case .settle: return 4
        }
    }

    var haloScale: CGFloat {
        self == .lift ? 1.2 : 0.95
    }
}

struct EmptyStateView: View {
    let icon: String
    let title: String
    let message: String

    var body: some View {
        VStack(spacing: 16) {
            PhaseAnimator(FloatPhase.allCases) { phase in
                ZStack {
                    Circle()
                        .fill(Theme.accent.opacity(0.14))
                        .frame(width: 104, height: 104)
                        .scaleEffect(phase.haloScale)
                    Image(systemName: icon)
                        .font(.system(size: 32, weight: .semibold))
                        .foregroundStyle(.white)
                        .frame(width: 72, height: 72)
                        .background(Theme.gradient)
                        .clipShape(RoundedRectangle(cornerRadius: 22))
                        .rotationEffect(.degrees(phase.degrees))
                        .scaleEffect(phase.scale)
                        .offset(y: phase.offset)
                }
                .frame(width: 140, height: 140)
            } animation: { _ in
                .easeInOut(duration: 0.9)
            }
            .accessibilityHidden(true)

            VStack(spacing: 6) {
                Text(title)
                    .font(.headline)
                Text(message)
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                    .multilineTextAlignment(.center)
            }
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 16)
    }
}
