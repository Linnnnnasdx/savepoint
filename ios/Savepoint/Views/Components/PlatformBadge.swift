import SwiftUI

struct PlatformBadge: View {
    let platform: Platform
    var compact: Bool = false

    var body: some View {
        HStack(spacing: 4) {
            Image(systemName: platform.systemImage)
                .font(.caption2.weight(.semibold))
            if !compact {
                Text(platform.displayName)
                    .font(.caption2.weight(.semibold))
            }
        }
        .foregroundStyle(platform.tintColor)
        .padding(.horizontal, compact ? 6 : 8)
        .padding(.vertical, 4)
        .background(platform.tintColor.opacity(0.16), in: Capsule())
        .overlay(
            Capsule()
                .strokeBorder(platform.tintColor.opacity(0.35), lineWidth: 0.75)
        )
    }
}

struct PlayStatusBadge: View {
    let status: PlayStatus

    var body: some View {
        HStack(spacing: 4) {
            Image(systemName: status.systemImage)
                .font(.caption2)
            Text(status.displayName)
                .font(.caption2.weight(.medium))
        }
        .foregroundStyle(status.tintColor)
        .padding(.horizontal, 8)
        .padding(.vertical, 4)
        .background(status.tintColor.opacity(0.14), in: Capsule())
    }
}
