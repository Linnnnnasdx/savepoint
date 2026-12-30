import Foundation

enum APIError: LocalizedError {
    case invalidBaseURL(String)
    case invalidResponse
    case syncInProgress
    case serverError(statusCode: Int, message: String)
    case networkError(Error)
    case decodingError(Error)

    var errorDescription: String? {
        switch self {
        case .invalidBaseURL(let url):
            return "無效的後端網址：\(url)"
        case .invalidResponse:
            return "後端回傳格式異常。"
        case .syncInProgress:
            return "該平台目前正在同步中，請稍後再試。"
        case .serverError(let code, let message):
            return "伺服器錯誤 (\(code))：\(message)"
        case .networkError(let error):
            return "無法連線至後端伺服器：\(error.localizedDescription)"
        case .decodingError(let error):
            return "資料解析失敗：\(error.localizedDescription)"
        }
    }
}

private struct ServerErrorPayload: Decodable {
    let error: String?
    let message: String?
}

final class APIClient {
    static let defaultBaseURL = "http://localhost:3000"
    static let baseURLDefaultsKey = "savepoint_api_base_url"

    private let session: URLSession
    private let decoder: JSONDecoder
    private let encoder: JSONEncoder

    init(session: URLSession = .shared) {
        self.session = session
        self.decoder = SavepointJSON.makeDecoder()
        self.encoder = SavepointJSON.makeEncoder()
    }

    var currentBaseURLString: String {
        let saved = UserDefaults.standard.string(forKey: Self.baseURLDefaultsKey) ?? Self.defaultBaseURL
        let trimmed = saved.trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.isEmpty ? Self.defaultBaseURL : trimmed
    }

    func fetchHealth() async throws -> HealthResponse {
        try await request(path: "/api/health")
    }

    func fetchDashboard() async throws -> DashboardResponse {
        try await request(path: "/api/dashboard")
    }

    func fetchGames(
        platform: Platform? = nil,
        status: PlayStatus? = nil,
        query: String? = nil
    ) async throws -> GamesListResponse {
        var items: [URLQueryItem] = []
        if let platform {
            items.append(URLQueryItem(name: "platform", value: platform.rawValue))
        }
        if let status {
            items.append(URLQueryItem(name: "status", value: status.rawValue))
        }
        if let query, !query.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            items.append(URLQueryItem(name: "q", value: query))
        }
        return try await request(path: "/api/games", queryItems: items)
    }

    func fetchGameDetail(
        id: Int,
        lazyFetch: Bool = true,
        force: Bool = false
    ) async throws -> GameDetailResponse {
        var items: [URLQueryItem] = [
            URLQueryItem(name: "lazy_fetch", value: lazyFetch ? "true" : "false")
        ]
        if force {
            items.append(URLQueryItem(name: "force", value: "true"))
        }
        return try await request(path: "/api/games/\(id)", queryItems: items)
    }

    func patchGame(id: Int, payload: GamePatchRequest) async throws -> GamePatchResponse {
        let body = try encoder.encode(payload)
        return try await request(path: "/api/games/\(id)", method: "PATCH", body: body)
    }

    func triggerSync(platform: Platform? = nil) async throws -> SyncTriggerResponse {
        let target = platform?.rawValue ?? "all"
        return try await request(path: "/api/sync/\(target)", method: "POST")
    }

    func fetchSyncLogs(limit: Int = 30) async throws -> SyncLogsResponse {
        let items = [URLQueryItem(name: "limit", value: String(limit))]
        return try await request(path: "/api/sync/logs", queryItems: items)
    }

    func fetchExportBackupData() async throws -> Data {
        let url = try buildURL(path: "/api/export", queryItems: [])
        var urlRequest = URLRequest(url: url)
        urlRequest.httpMethod = "GET"
        urlRequest.timeoutInterval = 30

        let (data, response): (Data, URLResponse)
        do {
            (data, response) = try await session.data(for: urlRequest)
        } catch {
            throw APIError.networkError(error)
        }

        guard let http = response as? HTTPURLResponse else {
            throw APIError.invalidResponse
        }
        guard (200...299).contains(http.statusCode) else {
            let message = parseErrorMessage(from: data) ?? HTTPURLResponse.localizedString(forStatusCode: http.statusCode)
            throw APIError.serverError(statusCode: http.statusCode, message: message)
        }
        return data
    }

    private func buildURL(path: String, queryItems: [URLQueryItem]) throws -> URL {
        let normalizedBase = currentBaseURLString.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        guard var components = URLComponents(string: normalizedBase + path) else {
            throw APIError.invalidBaseURL(currentBaseURLString)
        }
        if !queryItems.isEmpty {
            components.queryItems = queryItems
        }
        guard let url = components.url, let scheme = url.scheme, ["http", "https"].contains(scheme.lowercased()) else {
            throw APIError.invalidBaseURL(currentBaseURLString)
        }
        return url
    }

    private func request<T: Decodable>(
        path: String,
        method: String = "GET",
        queryItems: [URLQueryItem] = [],
        body: Data? = nil
    ) async throws -> T {
        let url = try buildURL(path: path, queryItems: queryItems)
        var urlRequest = URLRequest(url: url)
        urlRequest.httpMethod = method
        urlRequest.timeoutInterval = 20
        urlRequest.setValue("application/json", forHTTPHeaderField: "Accept")
        if let body {
            urlRequest.httpBody = body
            urlRequest.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }

        let (data, response): (Data, URLResponse)
        do {
            (data, response) = try await session.data(for: urlRequest)
        } catch {
            throw APIError.networkError(error)
        }

        guard let http = response as? HTTPURLResponse else {
            throw APIError.invalidResponse
        }

        if http.statusCode == 409 {
            throw APIError.syncInProgress
        }

        guard (200...299).contains(http.statusCode) else {
            let message = parseErrorMessage(from: data) ?? HTTPURLResponse.localizedString(forStatusCode: http.statusCode)
            throw APIError.serverError(statusCode: http.statusCode, message: message)
        }

        do {
            return try decoder.decode(T.self, from: data)
        } catch {
            throw APIError.decodingError(error)
        }
    }

    private func parseErrorMessage(from data: Data) -> String? {
        guard let payload = try? decoder.decode(ServerErrorPayload.self, from: data) else {
            return nil
        }
        return payload.message ?? payload.error
    }
}
