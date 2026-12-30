import SwiftUI

struct SettingsView: View {
    @Environment(AppStore.self) private var appStore

    @AppStorage(APIClient.baseURLDefaultsKey) private var apiBaseURL = APIClient.defaultBaseURL

    @State private var connectionStatusText: String?
    @State private var connectionSucceeded: Bool?
    @State private var isTestingConnection = false
    @State private var isExporting = false
    @State private var exportFileURL: URL?
    @State private var isShowingShareSheet = false

    var body: some View {
        NavigationStack {
            Form {
                backendSection
                manualSyncSection
                syncHistorySection
                backupSection
            }
            .navigationTitle("設定與同步")
            .refreshable {
                await appStore.refreshSyncLogs()
            }
            .sheet(isPresented: $isShowingShareSheet) {
                if let url = exportFileURL {
                    ShareSheet(items: [url])
                }
            }
        }
    }

    private var backendSection: some View {
        Section {
            TextField("http://localhost:3000", text: $apiBaseURL)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .keyboardType(.URL)
                .font(.callout.monospaced())

            HStack {
                Button {
                    Task { await runConnectionTest() }
                } label: {
                    if isTestingConnection {
                        HStack(spacing: 8) {
                            ProgressView()
                                .controlSize(.small)
                            Text("測試連線中...")
                        }
                    } else {
                        Label("測試後端連線", systemImage: "antenna.radiowaves.left.and.right")
                    }
                }
                .disabled(isTestingConnection)

                Spacer()

                Button("重設為 localhost") {
                    apiBaseURL = APIClient.defaultBaseURL
                    connectionStatusText = nil
                    connectionSucceeded = nil
                }
                .font(.caption)
                .foregroundStyle(.secondary)
            }

            if let statusText = connectionStatusText {
                HStack(spacing: 6) {
                    Image(systemName: connectionSucceeded == true ? "checkmark.circle.fill" : "exclamationmark.triangle.fill")
                        .foregroundStyle(connectionSucceeded == true ? .green : .orange)
                    Text(statusText)
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
            }
        } header: {
            Text("後端 API 位址")
        } footer: {
            Text("Simulator 可使用 http://localhost:3000；實機請輸入同區網 Mac IP（例如 http://192.168.1.50:3000）或雲端 HTTPS 網址。")
        }
    }

    private var manualSyncSection: some View {
        Section("平台同步控制") {
            Button {
                Task { await appStore.triggerSync(platform: nil) }
            } label: {
                HStack {
                    Label("立即同步全部平台", systemImage: "arrow.triangle.2.circlepath")
                        .fontWeight(.semibold)
                    Spacer()
                    if appStore.isSyncingAll {
                        ProgressView()
                            .controlSize(.small)
                    }
                }
            }
            .disabled(appStore.isSyncingAll)

            ForEach(Platform.allCases) { platform in
                let latest = appStore.latestSyncByPlatform.first(where: { $0.platform == platform })
                let isBusy = appStore.syncingPlatforms.contains(platform) || appStore.isSyncingAll

                HStack(spacing: 10) {
                    Image(systemName: platform.systemImage)
                        .foregroundStyle(platform.tintColor)
                        .frame(width: 24)

                    VStack(alignment: .leading, spacing: 2) {
                        Text(platform.fullName)
                            .font(.subheadline.weight(.medium))
                        if let latest {
                            HStack(spacing: 6) {
                                Circle()
                                    .fill(latest.status.indicatorColor)
                                    .frame(width: 6, height: 6)
                                Text(latest.status.displayName)
                                Text("·")
                                Text(latest.lastSyncedAt, style: .relative)
                            }
                            .font(.caption2)
                            .foregroundStyle(.secondary)
                        } else {
                            Text("尚未同步")
                                .font(.caption2)
                                .foregroundStyle(.tertiary)
                        }
                    }

                    Spacer()

                    Button {
                        Task { await appStore.triggerSync(platform: platform) }
                    } label: {
                        if isBusy {
                            ProgressView()
                                .controlSize(.small)
                        } else {
                            Text("立即同步")
                                .font(.caption.weight(.semibold))
                        }
                    }
                    .buttonStyle(.bordered)
                    .controlSize(.small)
                    .disabled(isBusy)
                }
            }
        }
    }

    private var syncHistorySection: some View {
        Section("最近同步紀錄") {
            if appStore.syncLogs.isEmpty {
                Text("尚無同步紀錄")
                    .font(.caption)
                    .foregroundStyle(.secondary)
            } else {
                ForEach(appStore.syncLogs.prefix(12)) { log in
                    VStack(alignment: .leading, spacing: 4) {
                        HStack {
                            PlatformBadge(platform: log.platform)
                            Text(log.status.displayName)
                                .font(.caption2.weight(.semibold))
                                .foregroundStyle(log.status.indicatorColor)
                            Spacer()
                            Text(log.lastSyncedAt, style: .relative)
                                .font(.caption2)
                                .foregroundStyle(.tertiary)
                        }
                        if !log.message.isEmpty {
                            Text(log.message)
                                .font(.caption)
                                .foregroundStyle(.secondary)
                                .lineLimit(2)
                        }
                    }
                    .padding(.vertical, 2)
                }
            }
        }
    }

    private var backupSection: some View {
        Section {
            Button {
                Task { await exportBackup() }
            } label: {
                HStack {
                    Label("匯出完整 JSON 備份", systemImage: "square.and.arrow.up")
                    Spacer()
                    if isExporting {
                        ProgressView()
                            .controlSize(.small)
                    }
                }
            }
            .disabled(isExporting)
        } header: {
            Text("資料備份")
        } footer: {
            Text("將後端 SQLite 內所有遊戲、成就進度、個人筆記與同步紀錄匯出為標準 JSON 檔案。")
        }
    }

    private func runConnectionTest() async {
        isTestingConnection = true
        defer { isTestingConnection = false }

        let result = await appStore.testConnection()
        switch result {
        case .success(let health):
            connectionSucceeded = true
            connectionStatusText = "連線成功（狀態：\(health.status)，SQLite：\(health.dbConnected ? "正常" : "異常")）"
            await appStore.loadInitialData()
        case .failure(let error):
            connectionSucceeded = false
            connectionStatusText = error.localizedDescription
        }
    }

    private func exportBackup() async {
        isExporting = true
        defer { isExporting = false }

        do {
            let fileURL = try await appStore.prepareBackupExportURL()
            exportFileURL = fileURL
            isShowingShareSheet = true
        } catch {
            appStore.errorMessage = error.localizedDescription
        }
    }
}
