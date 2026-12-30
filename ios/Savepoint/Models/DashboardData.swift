import Foundation

struct DashboardSummary: Codable, Hashable {
    let totalGames: Int
    let playingCount: Int
    let completedCount: Int
    let masteredCount: Int
    let backlogCount: Int
    let droppedCount: Int
    let averageCompletionRate: Double
}

struct PlatformStatusSummary: Codable, Identifiable, Hashable {
    let platform: Platform
    let status: SyncStatus
    let lastSyncedAt: Date?
    let message: String
    let gameCount: Int

    var id: Platform { platform }
}

struct DashboardResponse: Codable {
    let summary: DashboardSummary
    let platformStatuses: [PlatformStatusSummary]
    let recentGames: [GameSummary]
}
