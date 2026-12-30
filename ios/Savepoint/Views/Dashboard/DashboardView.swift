import SwiftUI

struct DashboardView: View {
    @Environment(AppStore.self) private var appStore

    private let statColumns = [
        GridItem(.flexible(), spacing: 12),
        GridItem(.flexible(), spacing: 12)
    ]

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 20) {
                    if appStore.isOfflineMode {
                        OfflineBanner()
                            .padding(.horizontal)
                    }

                    if let statusBanner = appStore.statusBannerMessage {
                        HStack(spacing: 8) {
                            Image(systemName: "checkmark.circle.fill")
                                .foregroundStyle(.green)
                            Text(statusBanner)
                                .font(.caption)
                            Spacer()
                            Button {
                                appStore.statusBannerMessage = nil
                            } label: {
                                Image(systemName: "xmark")
                                    .font(.caption2)
                                    .foregroundStyle(.secondary)
                            }
                        }
                        .padding(.horizontal, 12)
                        .padding(.vertical, 8)
                        .background(Color.green.opacity(0.14), in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                        .padding(.horizontal)
                    }

                    platformSyncHeader
                    summarySection
                    recentGamesCarousel
                }
                .padding(.vertical, 12)
            }
            .background(Color(uiColor: .systemGroupedBackground))
            .navigationTitle("Savepoint")
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button {
                        Task { await appStore.triggerSync(platform: nil) }
                    } label: {
                        if appStore.isSyncingAll {
                            ProgressView()
                                .controlSize(.small)
                        } else {
                            Label("同步全部", systemImage: "arrow.triangle.2.circlepath")
                        }
                    }
                    .disabled(appStore.isSyncingAll)
                }
            }
            .refreshable {
                await appStore.refreshDashboard()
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

    private var platformSyncHeader: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("平台同步狀態")
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(.secondary)
                .padding(.horizontal)

            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 10) {
                    ForEach(platformStatuses) { status in
                        Button {
                            Task { await appStore.triggerSync(platform: status.platform) }
                        } label: {
                            SyncStatusCapsule(
                                statusSummary: status,
                                isSyncing: appStore.syncingPlatforms.contains(status.platform) || appStore.isSyncingAll
                            )
                        }
                        .buttonStyle(.plain)
                    }
                }
                .padding(.horizontal)
            }
        }
    }

    private var platformStatuses: [PlatformStatusSummary] {
        if let statuses = appStore.dashboard?.platformStatuses, !statuses.isEmpty {
            return statuses
        }
        return Platform.allCases.map { platform in
            PlatformStatusSummary(
                platform: platform,
                status: .never,
                lastSyncedAt: nil,
                message: "尚未同步",
                gameCount: 0
            )
        }
    }

    private var summarySection: some View {
        let summary = appStore.dashboard?.summary

        return VStack(alignment: .leading, spacing: 10) {
            Text("總覽摘要")
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(.secondary)
                .padding(.horizontal)

            LazyVGrid(columns: statColumns, spacing: 12) {
                StatCardView(
                    title: "總遊戲數",
                    value: "\(summary?.totalGames ?? appStore.games.count)",
                    systemImage: "square.grid.2x2.fill",
                    tint: .accentColor,
                    subtitle: "跨三平台彙整"
                )

                StatCardView(
                    title: "進行中",
                    value: "\(summary?.playingCount ?? 0)",
                    systemImage: "play.circle.fill",
                    tint: PlayStatus.playing.tintColor,
                    subtitle: "待玩 \(summary?.backlogCount ?? 0)"
                )

                StatCardView(
                    title: "已通關",
                    value: "\(summary?.completedCount ?? 0)",
                    systemImage: "checkmark.seal.fill",
                    tint: PlayStatus.completed.tintColor,
                    subtitle: "全成就 \(summary?.masteredCount ?? 0)"
                )

                StatCardView(
                    title: "平均成就完成率",
                    value: String(format: "%.1f%%", summary?.averageCompletionRate ?? 0),
                    systemImage: "trophy.fill",
                    tint: PlayStatus.mastered.tintColor,
                    subtitle: "含獎盃 / 成就進度"
                )
            }
            .padding(.horizontal)
        }
    }

    private var recentGamesCarousel: some View {
        let recent = appStore.dashboard?.recentGames ?? Array(appStore.games.prefix(10))

        return VStack(alignment: .leading, spacing: 12) {
            HStack {
                Text("近期遊玩")
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(.secondary)
                Spacer()
                if appStore.isLoadingDashboard {
                    ProgressView()
                        .controlSize(.small)
                }
            }
            .padding(.horizontal)

            if recent.isEmpty {
                ContentUnavailableView(
                    "尚無遊玩紀錄",
                    systemImage: "gamecontroller",
                    description: Text("請下拉更新或前往「設定」同步您的遊戲庫。")
                )
                .padding(.vertical, 24)
            } else {
                ScrollView(.horizontal, showsIndicators: false) {
                    LazyHStack(spacing: 14) {
                        ForEach(recent) { game in
                            NavigationLink(value: game) {
                                RecentGameCard(game: game)
                            }
                            .buttonStyle(.plain)
                        }
                    }
                    .padding(.horizontal)
                }
            }
        }
    }
}

private struct RecentGameCard: View {
    let game: GameSummary

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            ZStack(alignment: .topLeading) {
                GameCoverView(
                    title: game.title,
                    coverUrl: game.coverUrl,
                    platform: game.sourcePlatform,
                    cornerRadius: 14
                )
                .frame(width: 164, height: 220)

                PlatformBadge(platform: game.sourcePlatform)
                    .padding(8)
            }

            VStack(alignment: .leading, spacing: 6) {
                Text(game.title)
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(.primary)
                    .lineLimit(1)

                HStack(spacing: 6) {
                    PlayStatusBadge(status: game.playStatus)
                    Spacer()
                    if let playtime = game.formattedPlaytime {
                        Text(playtime)
                            .font(.caption2)
                            .foregroundStyle(.secondary)
                    }
                }

                AchievementProgressBar(
                    unlocked: game.unlockedAchievementsCount,
                    total: game.totalAchievementsCount,
                    tint: game.sourcePlatform.tintColor
                )
            }
            .frame(width: 164, alignment: .leading)
        }
        .padding(10)
        .background(Color(uiColor: .secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 18, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 18, style: .continuous)
                .strokeBorder(Color.white.opacity(0.06), lineWidth: 1)
        )
    }
}
