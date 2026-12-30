import SwiftUI

enum Platform: String, Codable, CaseIterable, Identifiable, Hashable {
    case steam
    case psn
    case xbox

    var id: String { rawValue }

    var displayName: String {
        switch self {
        case .steam: return "Steam"
        case .psn: return "PS5"
        case .xbox: return "Xbox"
        }
    }

    var fullName: String {
        switch self {
        case .steam: return "PC (Steam)"
        case .psn: return "PS5 (PSN)"
        case .xbox: return "Xbox Series S"
        }
    }

    var systemImage: String {
        switch self {
        case .steam: return "desktopcomputer"
        case .psn: return "gamecontroller.fill"
        case .xbox: return "xbox.logo"
        }
    }

    var tintColor: Color {
        switch self {
        case .steam: return Color(red: 0.40, green: 0.75, blue: 0.96)
        case .psn: return Color(red: 0.35, green: 0.55, blue: 1.0)
        case .xbox: return Color(red: 0.30, green: 0.82, blue: 0.45)
        }
    }
}
