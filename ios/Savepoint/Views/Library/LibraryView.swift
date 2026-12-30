import SwiftUI

private enum LibraryLayoutMode: String {
    case grid
    case list
}

struct LibraryView: View {
    @Environment(AppStore.self) private var appStore

    @State private var selectedPlatform: Platform? = nil
    @State private var selectedStatus: PlayStatus? = nil
    @State private var searchText = ""
    @State private var layoutMode: LibraryLayoutMode = .grid

    private let gridColumns = [
        GridItem(.flexible(), spacing: 12),
        GridItem(.flexible(), spacing: 12)
    ]

    private var filteredGames: [GameSummary] {
        let trimmedQuery = searchText.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()

        return appStore.games.filter { game in
            if let platform = selectedPlatform, game.sourcePlatform != platform {
                return false
            }
            if let status = selectedStatus, game.playStatus != status {
                return false
            }
            if !trimmedQuery.isEmpty {
                let matchesTitle = game.title.lowercased().contains(trimmedQuery)
                let matchesNotes = game.notes.lowercased().contains(trimmedQuery)
                return matchesTitle || matchesNotes
            }
            return true
        }
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    if appStore.isOfflineMode {
                        OfflineBanner()
                            .padding(.horizontal)
                    }

                    filterControls

                    if filteredGames.isEmpty {
                        ContentUnavailableView(
                            "找不到符合條件的遊戲",
                            systemImage: "magnifyingglass",
                            description: Text("試著調整平台、狀態篩選或搜尋關鍵字。")
                        )
                        .padding(.top, 40)
                    } else if layoutMode == .grid {
                        LazyVGrid(columns: gridColumns, spacing: 14) {
                            ForEach(filteredGames) { game in
                                NavigationLink(value: game) {
                                    LibraryGridCard(game: game)
                                }
                                .buttonStyle(.plain)
                            }
                        }
                        .padding(.horizontal)
                    } else {
                        LazyVStack(spacing: 10) {
                            ForEach(filteredGames) { game in
                                NavigationLink(value: game) {
                                    LibraryListRow(game: game)
                                }
                                .buttonStyle(.plain)
                            }
                        }
                        .padding(.horizontal)
                    }
                }
                .padding(.vertical, 10)
            }
            .background(Color(uiColor: .systemGroupedBackground))
            .navigationTitle("遊戲庫")
            .searchable(text: $searchText, prompt: "搜尋遊戲名稱或個人筆記")
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button {
                        withAnimation(.snappy) {
                            layoutMode = layoutMode == .grid ? .list : .grid
                        }
                    } label: {
                        Image(systemName: layoutMode == .grid ? "list.bullet" : "square.grid.2x2")
                    }
                    .accessibilityLabel(layoutMode == .grid ? "切換為列表檢視" : "切換為網格檢視")
                }
            }
            .refreshable {
                await appStore.refreshLibrary()
            }
            .navigationDestination(for: GameSummary.self) { game in
                GameDetailView(
                    game: game,
                    apiClient: appStore.apiClient,
                    cacheStore: appStore.cacheStore
                )
            }
        }
    }

    private var filterControls: some View {
        VStack(alignment: .leading, spacing: 10) {
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 8) {
                    FilterChip(
                        title: "全平台",
                        isSelected: selectedPlatform == nil,
                        tint: .accentColor
                    ) {
                        selectedPlatform = nil
                    }

                    ForEach(Platform.allCases) { platform in
                        FilterChip(
                            title: platform.displayName,
                            systemImage: platform.systemImage,
                            isSelected: selectedPlatform == platform,
                            tint: platform.tintColor
                        ) {
                            selectedPlatform = (selectedPlatform == platform) ? nil : platform
                        }
                    }
                }
                .padding(.horizontal)
            }

            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 8) {
                    FilterChip(
                        title: "全部狀態",
                        isSelected: selectedStatus == nil,
                        tint: .secondary
                    ) {
                        selectedStatus = nil
                    }

                    ForEach(PlayStatus.allCases) { status in
                        FilterChip(
                            title: status.displayName,
                            isSelected: selectedStatus == status,
                            tint: status.tintColor
                        ) {
                            selectedStatus = (selectedStatus == status) ? nil : status
                        }
                    }
                }
                .padding(.horizontal)
            }

            HStack {
                Text("共 \(filteredGames.count) 款遊戲")
                    .font(.caption)
                    .foregroundStyle(.secondary)
                Spacer()
            }
            .padding(.horizontal)
        }
    }
}

private struct FilterChip: View {
    let title: String
    var systemImage: String? = nil
    let isSelected: Bool
    let tint: Color
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: 5) {
                if let systemImage {
                    Image(systemName: systemImage)
                        .font(.caption2)
                }
                Text(title)
                    .font(.caption.weight(isSelected ? .semibold : .regular))
            }
            .foregroundStyle(isSelected ? .white : .secondary)
            .padding(.horizontal, 12)
            .padding(.vertical, 7)
            .background(
                isSelected ? tint.opacity(0.85) : Color(uiColor: .secondarySystemGroupedBackground),
                in: Capsule()
            )
            .overlay(
                Capsule()
                    .strokeBorder(isSelected ? tint : Color.white.opacity(0.08), lineWidth: 1)
            )
        }
        .buttonStyle(.plain)
    }
}

private struct LibraryGridCard: View {
    let game: GameSummary

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            ZStack(alignment: .topLeading) {
                GameCoverView(
                    title: game.title,
                    coverUrl: game.coverUrl,
                    platform: game.sourcePlatform,
                    cornerRadius: 12
                )
                .aspectRatio(2.0 / 3.0, contentMode: .fit)

                PlatformBadge(platform: game.sourcePlatform, compact: true)
                    .padding(6)
            }

            Text(game.title)
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(.primary)
                .lineLimit(1)

            HStack(spacing: 4) {
                PlayStatusBadge(status: game.playStatus)
                Spacer(minLength: 2)
                if let playtime = game.formattedPlaytime {
                    Text(playtime)
                        .font(.caption2)
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                }
            }

            AchievementProgressBar(
                unlocked: game.unlockedAchievementsCount,
                total: game.totalAchievementsCount,
                tint: game.sourcePlatform.tintColor
            )
        }
        .padding(10)
        .background(Color(uiColor: .secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 16, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 16, style: .continuous)
                .strokeBorder(Color.white.opacity(0.06), lineWidth: 1)
        )
    }
}

private struct LibraryListRow: View {
    let game: GameSummary

    var body: some View {
        HStack(spacing: 12) {
            GameCoverView(
                title: game.title,
                coverUrl: game.coverUrl,
                platform: game.sourcePlatform,
                cornerRadius: 10
            )
            .frame(width: 60, height: 84)

            VStack(alignment: .leading, spacing: 6) {
                HStack(alignment: .firstTextBaseline) {
                    Text(game.title)
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(.primary)
                        .lineLimit(1)
                    Spacer()
                    PlatformBadge(platform: game.sourcePlatform)
                }

                HStack(spacing: 8) {
                    PlayStatusBadge(status: game.playStatus)
                    if let playtime = game.formattedPlaytime {
                        Label(playtime, systemImage: "clock")
                            .font(.caption2)
                            .foregroundStyle(.secondary)
                    }
                    Spacer()
                }

                AchievementProgressBar(
                    unlocked: game.unlockedAchievementsCount,
                    total: game.totalAchievementsCount,
                    tint: game.sourcePlatform.tintColor
                )
            }
        }
        .padding(10)
        .background(Color(uiColor: .secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 14, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 14, style: .continuous)
                .strokeBorder(Color.white.opacity(0.06), lineWidth: 1)
        )
    }
}
