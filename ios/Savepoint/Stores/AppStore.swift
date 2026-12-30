import Foundation
import Observation

@MainActor
@Observable
final class AppStore {
    let apiClient: APIClient
    let cacheStore: LocalCacheStore

    var dashboard: DashboardResponse?
    var games: [GameSummary] = []
    var syncLogs: [SyncLogEntry] = []
    var latestSyncByPlatform: [SyncLogEntry] = []

    var isLoadingDashboard = false
    var isLoadingLibrary = false
    var isSyncingAll = false
    var syncingPlatforms: Set<Platform> = []
    var isOfflineMode = false
    var errorMessage: String?
    var statusBannerMessage: String?

    init(
        apiClient: APIClient = APIClient(),
        cacheStore: LocalCacheStore = LocalCacheStore()
    ) {
        self.apiClient = apiClient
        self.cacheStore = cacheStore
        hydrateFromCache()
    }

    private func hydrateFromCache() {
        if let cachedDashboard = cacheStore.loadDashboard() {
            self.dashboard = cachedDashboard
        }
        if let cachedGames = cacheStore.loadGames() {
            self.games = cachedGames
        }
        if let cachedLogs = cacheStore.loadSyncLogs() {
            self.syncLogs = cachedLogs.logs
            self.latestSyncByPlatform = cachedLogs.latestByPlatform
        }
    }

    func loadInitialData() async {
        await withTaskGroup(of: Void.self) { group in
            group.addTask { await self.refreshDashboard() }
            group.addTask { await self.refreshLibrary() }
            group.addTask { await self.refreshSyncLogs() }
        }
    }

    func refreshDashboard() async {
        isLoadingDashboard = true
        defer { isLoadingDashboard = false }

        do {
            let response = try await apiClient.fetchDashboard()
            dashboard = response
            isOfflineMode = false
            cacheStore.saveDashboard(response)
        } catch {
            isOfflineMode = true
            if dashboard == nil {
                errorMessage = error.localizedDescription
            }
        }
    }

    func refreshLibrary() async {
        isLoadingLibrary = true
        defer { isLoadingLibrary = false }

        do {
            let response = try await apiClient.fetchGames()
            games = response.games
            isOfflineMode = false
            cacheStore.saveGames(response.games)
        } catch {
            isOfflineMode = true
            if games.isEmpty {
                errorMessage = error.localizedDescription
            }
        }
    }

    func refreshSyncLogs() async {
        do {
            let response = try await apiClient.fetchSyncLogs()
            syncLogs = response.logs
            latestSyncByPlatform = response.latestByPlatform
            isOfflineMode = false
            cacheStore.saveSyncLogs(response)
        } catch {
            isOfflineMode = true
        }
    }

    func triggerSync(platform: Platform? = nil) async {
        if let platform {
            guard !syncingPlatforms.contains(platform) else { return }
            syncingPlatforms.insert(platform)
        } else {
            guard !isSyncingAll else { return }
            isSyncingAll = true
        }

        defer {
            if let platform {
                syncingPlatforms.remove(platform)
            } else {
                isSyncingAll = false
            }
        }

        do {
            let result = try await apiClient.triggerSync(platform: platform)
            isOfflineMode = false
            let syncedNames = result.results.map { $0.platform.displayName }.joined(separator: "、")
            statusBannerMessage = syncedNames.isEmpty ? "同步完成" : "已完成同步：\(syncedNames)"
            await loadInitialData()
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    func applyUpdatedGame(_ updated: GameSummary) {
        if let idx = games.firstIndex(where: { $0.id == updated.id }) {
            games[idx] = updated
        }
        cacheStore.updateCachedGame(updated)
        Task {
            await refreshDashboard()
        }
    }

    func testConnection() async -> Result<HealthResponse, Error> {
        do {
            let health = try await apiClient.fetchHealth()
            isOfflineMode = false
            return .success(health)
        } catch {
            isOfflineMode = true
            return .failure(error)
        }
    }

    func prepareBackupExportURL() async throws -> URL {
        let data = try await apiClient.fetchExportBackupData()
        return try cacheStore.writeTemporaryExportFile(data: data)
    }
}
