import SwiftUI

struct SyncStatusCapsule: View {
    let statusSummary: PlatformStatusSummary
    var isSyncing: Bool = false

    var body: some View {
        HStack(spacing: 8) {
            if isSyncing {
                ProgressView()
                    .controlSize(.mini)
                    .tint(statusSummary.platform.tintColor)
            } else {
                Circle()
                    .fill(statusSummary.status.indicatorColor)
                    .frame(width: 8, height: 8)
                    .shadow(color: statusSummary.status.indicatorColor.opacity(0.6), radius: 3)
            }

            VStack(alignment: .leading, spacing: 2) {
                HStack(spacing: 4) {
                    Text(statusSummary.platform.displayName)
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(.primary)
                    Text("· \(statusSummary.status.displayName)")
                        .font(.caption2)
                        .foregroundStyle(.secondary)
                }

                if let lastSynced = statusSummary.lastSyncedAt {
                    Text(lastSynced, style: .relative)
                        .font(.caption2)
                        .foregroundStyle(.tertiary)
                } else {
                    Text("尚未同步")
                        .font(.caption2)
                        .foregroundStyle(.tertiary)
                }
            }
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 8)
        .background(Color(uiColor: .secondarySystemGroupedBackground), in: Capsule())
        .overlay(
            Capsule()
                .strokeBorder(Color.white.opacity(0.08), lineWidth: 1)
        )
    }
}
