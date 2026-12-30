import SwiftUI

struct AchievementProgressBar: View {
    let unlocked: Int
    let total: Int
    let tint: Color

    private var progress: Double {
        guard total > 0 else { return 0 }
        return min(max(Double(unlocked) / Double(total), 0), 1)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 5) {
            HStack {
                Label("\(unlocked) / \(total)", systemImage: "trophy.fill")
                    .font(.caption2.weight(.medium).monospacedDigit())
                    .foregroundStyle(.secondary)
                Spacer()
                Text(total > 0 ? "\(Int((progress * 100).rounded()))%" : "—")
                    .font(.caption2.weight(.semibold).monospacedDigit())
                    .foregroundStyle(total > 0 ? tint : .secondary)
            }

            GeometryReader { proxy in
                ZStack(alignment: .leading) {
                    Capsule()
                        .fill(Color.white.opacity(0.10))
                    Capsule()
                        .fill(tint)
                        .frame(width: max(0, proxy.size.width * progress))
                }
            }
            .frame(height: 6)
        }
    }
}
