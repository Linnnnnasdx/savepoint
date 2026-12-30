import Foundation
import SwiftUI

enum SyncStatus: String, Codable, Hashable {
    case ok
    case authExpired = "auth_expired"
    case rateLimited = "rate_limited"
    case mock
    case error
    case never

    var displayName: String {
        switch self {
        case .ok: return "正常"
        case .authExpired: return "憑證失效"
        case .rateLimited: return "限流中"
        case .mock: return "模擬資料"
        case .error: return "異常"
        case .never: return "未同步"
        }
    }

    var indicatorColor: Color {
        switch self {
        case .ok: return Color(red: 0.25, green: 0.84, blue: 0.48)
        case .mock: return Color(red: 0.42, green: 0.70, blue: 0.98)
        case .rateLimited: return Color(red: 0.98, green: 0.72, blue: 0.24)
        case .authExpired, .error: return Color(red: 0.96, green: 0.38, blue: 0.38)
        case .never: return .secondary
        }
    }
}

struct SyncLogEntry: Codable, Identifiable, Hashable {
    let id: Int
    let platform: Platform
    let status: SyncStatus
    let lastSyncedAt: Date
    let message: String
}

struct SyncLogsResponse: Codable {
    let latestByPlatform: [SyncLogEntry]
    let logs: [SyncLogEntry]
}

struct SyncTriggerResponse: Codable {
    let results: [SyncLogEntry]
    let skippedLocked: [Platform]
}

struct HealthResponse: Codable {
    let status: String
    let timestamp: Date
    let dbConnected: Bool
}
