import SwiftUI

struct GameDetailView: View {
    @Environment(AppStore.self) private var appStore
    @State private var store: GameDetailStore

    @MainActor
    init(game: GameSummary, apiClient: APIClient, cacheStore: LocalCacheStore) {
        _store = State(
            initialValue: GameDetailStore(
                game: game,
                apiClient: apiClient,
                cacheStore: cacheStore
            )
        )
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                if store.isOfflineFallback {
                    OfflineBanner(message: "無法連線至後端，目前顯示本機快取成就資料")
                }

                heroHeader
                statusAndNotesSection
                achievementsSection
            }
            .padding()
        }
        .background(Color(uiColor: .systemGroupedBackground))
        .navigationTitle(store.game.title)
        .navigationBarTitleDisplayMode(.inline)
        .task {
            await store.loadInitial()
        }
        .refreshable {
            await store.refreshForce()
        }
        .alert(
            "發生錯誤",
            isPresented: Binding(
                get: { store.errorMessage != nil },
                set: { if !$0 { store.errorMessage = nil } }
            )
        ) {
            Button("確定", role: .cancel) { store.errorMessage = nil }
        } message: {
            Text(store.errorMessage ?? "")
        }
    }

    private var heroHeader: some View {
        HStack(alignment: .top, spacing: 14) {
            GameCoverView(
                title: store.game.title,
                coverUrl: store.game.coverUrl,
                platform: store.game.sourcePlatform,
                cornerRadius: 14
            )
            .frame(width: 112, height: 156)

            VStack(alignment: .leading, spacing: 10) {
                PlatformBadge(platform: store.game.sourcePlatform)

                Text(store.game.title)
                    .font(.headline)
                    .foregroundStyle(.primary)
                    .fixedSize(horizontal: false, vertical: true)

                VStack(alignment: .leading, spacing: 4) {
                    if let playtime = store.game.formattedPlaytime {
                        Label("遊玩時數：\(playtime)", systemImage: "clock.fill")
                            .font(.caption)
                            .foregroundStyle(.secondary)
                    } else {
                        Label("遊玩時數：未回報", systemImage: "clock")
                            .font(.caption)
                            .foregroundStyle(.tertiary)
                    }

                    if let lastPlayed = store.game.lastPlayedAt {
                        HStack(spacing: 4) {
                            Image(systemName: "calendar")
                            Text("最後遊玩：")
                            Text(lastPlayed, style: .date)
                        }
                        .font(.caption)
                        .foregroundStyle(.secondary)
                    }
                }

                Spacer(minLength: 4)

                AchievementProgressBar(
                    unlocked: store.game.unlockedAchievementsCount,
                    total: store.game.totalAchievementsCount,
                    tint: store.game.sourcePlatform.tintColor
                )
            }
        }
        .padding(14)
        .background(Color(uiColor: .secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 18, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 18, style: .continuous)
                .strokeBorder(Color.white.opacity(0.06), lineWidth: 1)
        )
    }

    private var statusAndNotesSection: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Text("遊玩狀態與個人筆記")
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(.secondary)
                Spacer()
                if let feedback = store.feedbackMessage {
                    Label(feedback, systemImage: "checkmark.circle.fill")
                        .font(.caption)
                        .foregroundStyle(.green)
                }
            }

            VStack(alignment: .leading, spacing: 14) {
                HStack {
                    Text("遊玩狀態")
                        .font(.subheadline)
                    Spacer()
                    Picker("遊玩狀態", selection: $store.editedStatus) {
                        ForEach(PlayStatus.allCases) { status in
                            Label(status.displayName, systemImage: status.systemImage)
                                .tag(status)
                        }
                    }
                    .pickerStyle(.menu)
                    .tint(store.editedStatus.tintColor)
                }

                Divider()

                VStack(alignment: .leading, spacing: 6) {
                    Text("破關 / 收集筆記")
                        .font(.caption.weight(.medium))
                        .foregroundStyle(.secondary)

                    TextEditor(text: $store.editedNotes)
                        .frame(minHeight: 96)
                        .scrollContentBackground(.hidden)
                        .padding(8)
                        .background(Color(uiColor: .tertiarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                        .font(.subheadline)
                }

                Button {
                    Task {
                        await store.saveEdits { updatedGame in
                            appStore.applyUpdatedGame(updatedGame)
                        }
                    }
                } label: {
                    HStack {
                        Spacer()
                        if store.isSaving {
                            ProgressView()
                                .controlSize(.small)
                        } else {
                            Label("儲存狀態與筆記", systemImage: "square.and.arrow.down")
                                .font(.subheadline.weight(.semibold))
                        }
                        Spacer()
                    }
                    .padding(.vertical, 10)
                }
                .buttonStyle(.borderedProminent)
                .disabled(store.isSaving || !store.hasUnsavedChanges)
            }
            .padding(14)
            .background(Color(uiColor: .secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 16, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: 16, style: .continuous)
                    .strokeBorder(Color.white.opacity(0.06), lineWidth: 1)
            )
        }
    }

    private var achievementsSection: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Text(store.game.sourcePlatform == .psn ? "獎盃清單" : "成就清單")
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(.secondary)
                Spacer()
                if store.isLoading {
                    ProgressView()
                        .controlSize(.small)
                } else {
                    Text("\(store.filteredAchievements.count) 項")
                        .font(.caption)
                        .foregroundStyle(.tertiary)
                }
            }

            Picker("成就篩選", selection: $store.filter) {
                ForEach(AchievementFilter.allCases) { option in
                    Text(option.rawValue).tag(option)
                }
            }
            .pickerStyle(.segmented)

            if store.isLoading && store.achievements.isEmpty {
                VStack(spacing: 10) {
                    ProgressView()
                    Text("正在載入成就資料...")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
                .frame(maxWidth: .infinity)
                .padding(.vertical, 28)
            } else if store.filteredAchievements.isEmpty {
                ContentUnavailableView(
                    "沒有符合條件的成就",
                    systemImage: "trophy",
                    description: Text("下拉畫面可強制向後端重新抓取最新成就進度。")
                )
                .padding(.vertical, 20)
            } else {
                LazyVStack(spacing: 10) {
                    ForEach(store.filteredAchievements) { achievement in
                        AchievementRowView(achievement: achievement)
                    }
                }
            }
        }
    }
}

private struct AchievementRowView: View {
    let achievement: Achievement

    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            achievementIcon
                .frame(width: 44, height: 44)

            VStack(alignment: .leading, spacing: 4) {
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    Text(achievement.title)
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(achievement.isUnlocked ? .primary : .secondary)

                    Spacer(minLength: 4)

                    if let tier = achievement.formattedTierLabel {
                        Text(tier)
                            .font(.caption2.weight(.semibold))
                            .foregroundStyle(achievement.tierTintColor)
                            .padding(.horizontal, 7)
                            .padding(.vertical, 3)
                            .background(achievement.tierTintColor.opacity(0.15), in: Capsule())
                    }
                }

                if !achievement.description.isEmpty {
                    Text(achievement.description)
                        .font(.caption)
                        .foregroundStyle(.secondary)
                        .fixedSize(horizontal: false, vertical: true)
                }

                if achievement.isUnlocked, let unlockedAt = achievement.unlockedAt {
                    HStack(spacing: 4) {
                        Image(systemName: "checkmark.circle.fill")
                            .foregroundStyle(.green)
                        Text("解鎖於")
                        Text(unlockedAt, style: .date)
                    }
                    .font(.caption2)
                    .foregroundStyle(.tertiary)
                    .padding(.top, 2)
                } else if !achievement.isUnlocked {
                    Text("尚未解鎖")
                        .font(.caption2)
                        .foregroundStyle(.tertiary)
                        .padding(.top, 2)
                }
            }
        }
        .padding(12)
        .background(Color(uiColor: .secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 14, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 14, style: .continuous)
                .strokeBorder(
                    achievement.isUnlocked ? achievement.tierTintColor.opacity(0.22) : Color.white.opacity(0.05),
                    lineWidth: 1
                )
        )
        .opacity(achievement.isUnlocked ? 1.0 : 0.72)
    }

    @ViewBuilder
    private var achievementIcon: some View {
        if let iconUrl = achievement.iconUrl, let url = URL(string: iconUrl) {
            AsyncImage(url: url) { phase in
                switch phase {
                case .success(let image):
                    image
                        .resizable()
                        .scaledToFill()
                default:
                    defaultIcon
                }
            }
            .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
        } else {
            defaultIcon
        }
    }

    private var defaultIcon: some View {
        ZStack {
            RoundedRectangle(cornerRadius: 10, style: .continuous)
                .fill(
                    achievement.isUnlocked
                        ? achievement.tierTintColor.opacity(0.18)
                        : Color.white.opacity(0.06)
                )

            Image(systemName: achievement.isUnlocked ? "trophy.fill" : "lock.fill")
                .font(.body)
                .foregroundStyle(achievement.isUnlocked ? achievement.tierTintColor : .secondary)
        }
    }
}
