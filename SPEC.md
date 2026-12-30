/plan

請幫我規劃並建置一個整合 PC (Steam)、PS5 與 Xbox Series S 的「跨平台遊戲清單與成就進度看板」iOS App MVP，並將專案完整整合至我的 GitHub 倉庫 `Linnnnnasdx/savepoint`（`main` 分支）。

### 1. 技術架構與專案結構
- 採「前後端分離」的 Monorepo 結構，避免在 iOS App 內直接呼叫第三方 API 或硬編碼 API Key：
  - `backend/`：輕量 REST API（Node.js + TypeScript + SQLite），負責各平台 Connector、增量同步、快取與資料正規化。
  - `ios/`：原生 **SwiftUI** App（支援 iOS 17+，使用 `@Observable`），負責介面呈現、篩選與離線瀏覽。
- **iOS 專案管理**：統一使用 **XcodeGen（`ios/project.yml`）** 定義專案結構與 Target 設定，避免直接手寫或修改 `.xcodeproj/project.pbxproj`，並在 README 提供 `xcodegen generate` 指令。
- 請在計畫中明確列出完整目錄結構、後端套件與技術選型理由，以及 macOS + Xcode 模擬器／實機的聯調流程。

### 2. 三平台差異化串接策略與節流容錯（後端 Connector）
所有外部 API 呼叫都必須經過後端寫入 SQLite，再由 iOS App 透過 JSON API 讀取：
1. **PC (Steam)**：實作真實 Steam Web API Connector（透過 `.env` 讀取 `STEAM_API_KEY` 與 `STEAM_ID`），抓取遊戲庫、遊玩時數、最後遊玩時間與成就進度；未設定金鑰或上游異常時自動降級回 Mock Fixture。
   - **API 節流與 Lazy Fetch**：批次同步時僅抓取「近期遊玩前 20 款」遊戲的成就進度（對外請求並發上限設為 3）；其餘遊戲在開啟 `GameDetailView` 時採 Lazy Fetch 按需抓取並寫入 SQLite 快取，避免 N+1 請求導致逾時或限流。
2. **PS5 (PSN)**：定義統一 Connector 介面與 Mock Fixture（預留日後串接 `psn-api` / `npsso` Cookie 的實作位置），模擬獎盃進度（白金／金／銀／銅與完成百分比）。
3. **Xbox Series S**：定義統一 Connector 介面與 Mock Fixture（預留日後串接 OpenXBL 等代理 API 的實作位置），模擬 Gamerscore 與成就進度。
4. **同步容錯與保護**：
   - `last_played_at` 與 `playtime_minutes` 允許為 Nullable，避免上游未回報時寫入假資料。
   - 後端實作 in-memory Sync Lock，防止同一平台因連續下拉更新或重複點擊而被並發觸發同步。
   - 在 `sync_logs` 記錄每次同步狀態：`ok` / `auth_expired` / `rate_limited` / `mock` / `error`。

### 3. 核心資料模型（Canonical Schema 與完整性約束）
- `games`：
  - 欄位：`id`, `source_platform` (`steam` | `psn` | `xbox`), `external_id`, `title`, `cover_url` (nullable), `play_status` (`backlog` | `playing` | `completed` | `mastered` | `dropped`), `playtime_minutes` (nullable), `last_played_at` (nullable), `last_seen_at`, `notes`, `canonical_game_id` (nullable)
  - 約束：建立 `UNIQUE(source_platform, external_id)`。
- `achievements`：
  - 欄位：`id`, `game_id`, `external_id`, `title`, `description`, `icon_url` (nullable), `is_unlocked`, `unlocked_at` (nullable), `tier_or_points` (nullable)
  - 約束：建立 `UNIQUE(game_id, external_id)` 與對應外鍵索引。
- `sync_logs`：
  - 欄位：`id`, `platform`, `status`, `last_synced_at`, `message`
- **Upsert 資料保護規則**：各平台同步寫入（Upsert）時，**絕對不可覆蓋**使用者手動修改過的 `play_status`、`notes` 與 `canonical_game_id`，僅更新平台來源欄位與 `last_seen_at`。

### 4. 前後端 API 契約與離線快取策略
- **命名慣例**：後端 REST API 統一輸出 `snake_case` JSON；iOS 端 `JSONDecoder` 統一設定 `.convertFromSnakeCase`，時間格式統一採 ISO-8601 UTC 字串。
- **列表聚合效能**：遊戲列表 API 需於後端以 SQL 聚合直接回傳每款遊戲的 `unlocked_achievements_count` 與 `total_achievements_count`，避免 iOS 端產生 N+1 查詢。
- **iOS 離線快取**：以後端 SQLite 作為單一事實來源（Single Source of Truth），iOS 端採 `Codable` DTO 搭配本機 JSON 檔案快取實現離線瀏覽（MVP 階段不引入 SwiftData 以降低雙向同步複雜度）；使用者編輯狀態與筆記時以 `PATCH` 送回後端並同步更新本機快取。

### 5. iOS App (SwiftUI) MVP 畫面與功能
- **整體風格**：極簡暗黑風格（Dark Mode 為主），原生 SwiftUI 質感，支援下拉更新（Pull-to-Refresh 觸發重新抓取或後端同步）。
- **Tab 1 — 總覽 Dashboard**：
  - 頂部橫向顯示三平台「同步狀態膠囊／燈號與最後同步時間」。
  - 統計摘要卡：總遊戲數、進行中數量、已通關數量、平均成就／獎盃完成率。
  - 「近期遊玩」卡片輪播。
- **Tab 2 — 遊戲庫 Library**：
  - 支援依平台、遊玩狀態篩選與關鍵字搜尋。
  - 支援切換「網格封面 / 列表」檢視。
- **遊戲詳情頁 GameDetailView**：
  - 頂部顯示封面、平台標籤、遊玩時數（若有）與成就進度條。
  - 進入頁面時若尚未快取成就，自動觸發後端 Lazy Fetch 載入。
  - 成就／獎盃清單（支援切換全部／已解鎖／未解鎖，並顯示 `icon_url` 或預設圖示）。
  - 遊玩狀態選擇器與個人破關／收集筆記區（可編輯並 `PATCH` 同步存回後端）。
- **Tab 3 — 設定與同步 Settings**：
  - 設定後端 API Base URL（儲存於 `UserDefaults` / `@AppStorage`，方便切換 Simulator `localhost`、區域網路 Mac IP 或雲端網址）。
  - 顯示各平台最近同步紀錄與手動「立即同步」按鈕（支援單平台與全平台）。
  - 支援匯出完整 JSON 備份（透過系統 Share Sheet）。

### 6. 本機聯調、雲端相容與安全規範
- **後端網路與資料庫設定**：伺服器監聽位址需綁定 `0.0.0.0` 並支援由 `.env` 設定 `PORT`（預設 `3000`）與 `DB_PATH`（預設 `./data/savepoint.sqlite`），方便本機開發與未來雲端持久磁碟掛載。
- **iOS 網路權限**：在 `Info.plist`（透過 `project.yml` 產生）設定 `NSAppTransportSecurity`（`NSAllowsLocalNetworking = YES`）與 `NSLocalNetworkUsageDescription`，允許 Simulator 與實機連線至本機 HTTP API 或雲端 HTTPS API。
- **金鑰安全**：所有 API Key / Token 一律透過後端 `.env` 管理，絕對不可寫入 Swift 程式碼、設定檔範本或提交至 Git repo。

### 7. Git、GitHub 與遠端開發整合規範
- **目標倉庫**：整合進既有 GitHub Private Repo `Linnnnnasdx/savepoint`，預設主分支為 `main`。
- **雲端開發環境（GitHub Codespaces）**：新增 `.devcontainer/devcontainer.json`，預裝 Node.js LTS、TypeScript 與 GitHub CLI（`gh`），支援我在外離線家裡 Mac mini 時透過瀏覽器開發 `backend/` 與編輯 `ios/` 程式碼。
- **完整 `.gitignore`**：於首次 Commit 前即須建立 Monorepo `.gitignore`，明確排除：
  - 機密與環境檔：`.env`、`.env.local`、`*.pem`
  - 後端與資料庫：`backend/node_modules/`、`backend/dist/`、`data/`、`*.sqlite`、`*.sqlite-*`、`*.db`
  - macOS 與 Xcode 產物：`.DS_Store`、`DerivedData/`、`*.xcuserstate`、`xcuserdata/`、`ios/*.xcodeproj`（統一由 `project.yml` 透過 XcodeGen 產生）
- **分階段 Commit 規範**：採 Conventional Commits（`chore:`、`feat(backend):`、`feat(ios):`、`docs:`、`ci:`），每個 Phase 驗證通過後各自建立乾淨的 Commit，禁止將所有階段混成單一巨型 Commit。
- **雙端 GitHub Actions CI**：新增 `.github/workflows/ci.yml`，在 `push` 與 `pull_request` 時執行兩個 Job：
  1. `backend-check`（`ubuntu-latest`）：執行 `backend/` 依賴安裝、`tsc --noEmit` 與建置／基本測試。
  2. `ios-build`（`macos-latest`）：安裝 `xcodegen`，執行 `xcodegen generate` 與 `xcodebuild build`（指定 `iphonesimulator`、免簽章 `CODE_SIGNING_ALLOWED=NO`），確保我在外面寫的 SwiftUI 程式碼沒有編譯錯誤。
- **推送前安全檢查與授權**：
  - 執行推送前，必須檢查 `git status` 與歷史紀錄，確認無任何 `.env`、真實金鑰或 SQLite 資料庫檔被追蹤。
  - 執行首次 `git push -u origin main` 前先向我確認；**全程禁止 `--force` 推送**。

### 8. 執行步驟
請在 `/plan` 中將實作拆解為五個階段：
1. **Phase 1 — 倉庫初始化與後端骨架**：建立 `.gitignore`、`.env.example`、`backend/` 骨架、SQLite Schema（含唯一鍵與索引）與三平台 Seed Mock 資料，驗證後提交第一筆 Commit。
2. **Phase 2 — Connector 與 REST API**：實作統一 Connector 介面、Sync Lock、Steam 真實 API（含節流、Lazy Fetch 與自動 Fallback）與完整 REST API 端點，通過編譯與基本測試後 Commit。
3. **Phase 3 — iOS SwiftUI App**：透過 XcodeGen 建立 `ios/` SwiftUI 專案結構、API Client、本機 JSON 快取、三大 Tab 畫面與 `GameDetailView`，確認專案結構與設定完整後 Commit。
4. **Phase 4 — 文件、Codespaces 與雙端 CI**：完成 `README.md`（包含環境變數說明、後端啟動與未來雲端部署注意事項、XcodeGen 與模擬器／實機聯調步驟）、`.devcontainer/devcontainer.json` 與 `.github/workflows/ci.yml` 後 Commit。
5. **Phase 5 — GitHub 同步與驗證**：檢查無敏感檔案追蹤後，經我確認推送至 `Linnnnnasdx/savepoint` 的 `main` 分支，並回報 GitHub Actions CI（`backend-check` 與 `ios-build`）執行狀態。

請先產出詳細實作計畫（包含目錄樹、API 端點清單與各階段交付物）供我確認，確認後再開始寫程式。
