import Foundation

struct GameSummary: Codable, Identifiable, Hashable {
    let id: Int
    let sourcePlatform: Platform
    let externalId: String
    let title: String
    let coverUrl: String?
    var playStatus: PlayStatus
    let playtimeMinutes: Int?
    let lastPlayedAt: Date?
    let lastSeenAt: Date
    var notes: String
    var canonicalGameId: String?
    let achievementsSyncedAt: Date?
    let unlockedAchievementsCount: Int
    let totalAchievementsCount: Int
    let completionRate: Double

    var formattedPlaytime: String? {
        guard let minutes = playtimeMinutes else { return nil }
        if minutes < 60 {
            return "\(minutes) 分鐘"
        }
        let hours = Double(minutes) / 60.0
        if hours >= 100 {
            return String(format: "%.0f 小時", hours)
        }
        return String(format: "%.1f 小時", hours)
    }

    var completionProgress: Double {
        guard totalAchievementsCount > 0 else { return 0 }
        return min(max(Double(unlockedAchievementsCount) / Double(totalAchievementsCount), 0), 1)
    }

    var formattedCompletionRate: String {
        if totalAchievementsCount == 0 {
            return "—"
        }
        return String(format: "%.0f%%", completionRate)
    }
}

struct GamesListResponse: Codable {
    let games: [GameSummary]
    let total: Int
}

struct GameDetailResponse: Codable {
    let game: GameSummary
    let achievements: [Achievement]
    let lazyFetched: Bool
}

struct GamePatchRequest: Codable {
    let playStatus: PlayStatus?
    let notes: String?
    let canonicalGameId: String?
}

struct GamePatchResponse: Codable {
    let game: GameSummary
}
