import Foundation

final class LocalCacheStore {
    private let fileManager: FileManager
    private let cacheDirectory: URL
    private let encoder: JSONEncoder
    private let decoder: JSONDecoder

    init(fileManager: FileManager = .default) {
        self.fileManager = fileManager
        self.encoder = SavepointJSON.makeEncoder()
        self.decoder = SavepointJSON.makeDecoder()

        let baseDir = fileManager.urls(for: .cachesDirectory, in: .userDomainMask).first
            ?? fileManager.temporaryDirectory
        let dir = baseDir.appendingPathComponent("SavepointCache", isDirectory: true)
        self.cacheDirectory = dir
        try? fileManager.createDirectory(at: dir, withIntermediateDirectories: true)
    }

    func saveDashboard(_ dashboard: DashboardResponse) {
        write(dashboard, filename: "dashboard.json")
    }

    func loadDashboard() -> DashboardResponse? {
        read(DashboardResponse.self, filename: "dashboard.json")
    }

    func saveGames(_ games: [GameSummary]) {
        write(games, filename: "games.json")
    }

    func loadGames() -> [GameSummary]? {
        read([GameSummary].self, filename: "games.json")
    }

    func saveGameDetail(_ detail: GameDetailResponse) {
        write(detail, filename: "game_detail_\(detail.game.id).json")
    }

    func loadGameDetail(gameId: Int) -> GameDetailResponse? {
        read(GameDetailResponse.self, filename: "game_detail_\(gameId).json")
    }

    func saveSyncLogs(_ response: SyncLogsResponse) {
        write(response, filename: "sync_logs.json")
    }

    func loadSyncLogs() -> SyncLogsResponse? {
        read(SyncLogsResponse.self, filename: "sync_logs.json")
    }

    func updateCachedGame(_ updatedGame: GameSummary) {
        if var games = loadGames(),
           let index = games.firstIndex(where: { $0.id == updatedGame.id }) {
            games[index] = updatedGame
            saveGames(games)
        }

        if let detail = loadGameDetail(gameId: updatedGame.id) {
            let refreshed = GameDetailResponse(
                game: updatedGame,
                achievements: detail.achievements,
                lazyFetched: detail.lazyFetched
            )
            saveGameDetail(refreshed)
        }
    }

    func writeTemporaryExportFile(data: Data) throws -> URL {
        let formatter = DateFormatter()
        formatter.dateFormat = "yyyyMMdd-HHmmss"
        let stamp = formatter.string(from: Date())
        let url = fileManager.temporaryDirectory
            .appendingPathComponent("savepoint-backup-\(stamp).json")
        try data.write(to: url, options: .atomic)
        return url
    }

    private func write<T: Encodable>(_ value: T, filename: String) {
        let url = cacheDirectory.appendingPathComponent(filename)
        guard let data = try? encoder.encode(value) else { return }
        try? data.write(to: url, options: .atomic)
    }

    private func read<T: Decodable>(_ type: T.Type, filename: String) -> T? {
        let url = cacheDirectory.appendingPathComponent(filename)
        guard let data = try? Data(contentsOf: url) else { return nil }
        return try? decoder.decode(type, from: data)
    }
}
