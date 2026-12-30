import Foundation
import SwiftUI

struct Achievement: Codable, Identifiable, Hashable {
    let id: Int
    let gameId: Int
    let externalId: String
    let title: String
    let description: String
    let iconUrl: String?
    let isUnlocked: Bool
    let unlockedAt: Date?
    let tierOrPoints: String?

    var formattedTierLabel: String? {
        guard let raw = tierOrPoints?.trimmingCharacters(in: .whitespacesAndNewlines), !raw.isEmpty else {
            return nil
        }
        switch raw.lowercased() {
        case "platinum": return "白金"
        case "gold": return "金盃"
        case "silver": return "銀盃"
        case "bronze": return "銅盃"
        default: return raw
        }
    }

    var tierTintColor: Color {
        guard let raw = tierOrPoints?.lowercased() else {
            return isUnlocked ? .accentColor : .secondary
        }
        switch raw {
        case "platinum": return Color(red: 0.72, green: 0.86, blue: 1.0)
        case "gold": return Color(red: 0.98, green: 0.78, blue: 0.28)
        case "silver": return Color(red: 0.78, green: 0.82, blue: 0.88)
        case "bronze": return Color(red: 0.84, green: 0.56, blue: 0.36)
        default: return Color(red: 0.35, green: 0.85, blue: 0.48)
        }
    }
}

enum AchievementFilter: String, CaseIterable, Identifiable {
    case all = "全部"
    case unlocked = "已解鎖"
    case locked = "未解鎖"

    var id: String { rawValue }
}
