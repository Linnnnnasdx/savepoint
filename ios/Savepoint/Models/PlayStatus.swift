import SwiftUI

enum PlayStatus: String, Codable, CaseIterable, Identifiable, Hashable {
    case backlog
    case playing
    case completed
    case mastered
    case dropped

    var id: String { rawValue }

    var displayName: String {
        switch self {
        case .backlog: return "待玩"
        case .playing: return "進行中"
        case .completed: return "已通關"
        case .mastered: return "全成就"
        case .dropped: return "暫棄"
        }
    }

    var systemImage: String {
        switch self {
        case .backlog: return "tray.full"
        case .playing: return "play.circle.fill"
        case .completed: return "checkmark.circle.fill"
        case .mastered: return "trophy.fill"
        case .dropped: return "xmark.circle"
        }
    }

    var tintColor: Color {
        switch self {
        case .backlog: return .secondary
        case .playing: return Color(red: 0.38, green: 0.65, blue: 0.98)
        case .completed: return Color(red: 0.32, green: 0.82, blue: 0.55)
        case .mastered: return Color(red: 0.98, green: 0.78, blue: 0.28)
        case .dropped: return Color(red: 0.92, green: 0.42, blue: 0.42)
        }
    }
}
