import Foundation
import Observation

@MainActor
@Observable
final class GameDetailStore {
    private let apiClient: APIClient
    private let cacheStore: LocalCacheStore

    var game: GameSummary
    var achievements: [Achievement] = []
    var filter: AchievementFilter = .all

    var editedStatus: PlayStatus
    var editedNotes: String

    var isLoading = false
    var isSaving = false
    var isOfflineFallback = false
    var lastLazyFetched = false
    var feedbackMessage: String?
    var errorMessage: String?

    init(
        game: GameSummary,
        apiClient: APIClient,
        cacheStore: LocalCacheStore
    ) {
        self.game = game
        self.apiClient = apiClient
        self.cacheStore = cacheStore
        self.editedStatus = game.playStatus
        self.editedNotes = game.notes

        if let cached = cacheStore.loadGameDetail(gameId: game.id) {
            self.game = cached.game
            self.achievements = cached.achievements
            self.editedStatus = cached.game.playStatus
            self.editedNotes = cached.game.notes
        }
    }

    var filteredAchievements: [Achievement] {
        switch filter {
        case .all:
            return achievements
        case .unlocked:
            return achievements.filter { $0.isUnlocked }
        case .locked:
            return achievements.filter { !$0.isUnlocked }
        }
    }

    var hasUnsavedChanges: Bool {
        editedStatus != game.playStatus || editedNotes != game.notes
    }

    func loadInitial() async {
        await fetchDetail(force: false)
    }

    func refreshForce() async {
        await fetchDetail(force: true)
    }

    private func fetchDetail(force: Bool) async {
        isLoading = true
        defer { isLoading = false }

        do {
            let response = try await apiClient.fetchGameDetail(
                id: game.id,
                lazyFetch: true,
                force: force
            )
            game = response.game
            achievements = response.achievements
            editedStatus = response.game.playStatus
            editedNotes = response.game.notes
            lastLazyFetched = response.lazyFetched
            isOfflineFallback = false
            cacheStore.saveGameDetail(response)
        } catch {
            isOfflineFallback = true
            if achievements.isEmpty, let cached = cacheStore.loadGameDetail(gameId: game.id) {
                game = cached.game
                achievements = cached.achievements
            } else if achievements.isEmpty {
                errorMessage = error.localizedDescription
            }
        }
    }

    func saveEdits(onSuccess: @escaping (GameSummary) -> Void) async {
        isSaving = true
        feedbackMessage = nil
        errorMessage = nil
        defer { isSaving = false }

        let payload = GamePatchRequest(
            playStatus: editedStatus,
            notes: editedNotes,
            canonicalGameId: nil
        )

        do {
            let response = try await apiClient.patchGame(id: game.id, payload: payload)
            game = response.game
            editedStatus = response.game.playStatus
            editedNotes = response.game.notes
            isOfflineFallback = false

            let detailSnapshot = GameDetailResponse(
                game: response.game,
                achievements: achievements,
                lazyFetched: lastLazyFetched
            )
            cacheStore.saveGameDetail(detailSnapshot)
            onSuccess(response.game)
            feedbackMessage = "已儲存變更"
        } catch {
            errorMessage = error.localizedDescription
        }
    }
}
