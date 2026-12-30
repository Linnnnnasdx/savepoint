# Savepoint

整合 **PC (Steam)**、**PS5 (PSN)** 與 **Xbox Series S** 的跨平台遊戲清單與成就進度看板 iOS App MVP。

採用前後端分離 Monorepo 架構：所有第三方 API 呼叫、金鑰管理、節流快取與資料正規化皆由後端 SQLite 統一處理，iOS App 僅透過 `snake_case` REST API 與本機 JSON 離線快取呈現資料。

---

## 專案結構

```text
savepoint/
├── .devcontainer/devcontainer.json   # GitHub Codespaces 雲端開發環境
├── .github/workflows/ci.yml          # 雙端 CI (backend-check + ios-build)
├── backend/                          # Node.js + TypeScript + Express + SQLite
│   ├── .env.example
│   ├── src/
│   │   ├── connectors/               # Steam 真實 API / PS5 & Xbox Mock Connector
│   │   ├── db/                       # SQLite Schema、Repository (Upsert 保護)、Seed
│   │   ├── fixtures/                 # 三平台 Mock Fixture
│   │   ├── routes/                   # REST API 路由
│   │   └── services/                 # Sync Lock、並發節流 (=3)、Lazy Fetch
│   └── test/                         # 單元與整合測試
└── ios/                              # 原生 SwiftUI App (iOS 17+, @Observable)
    ├── project.yml                   # XcodeGen 專案設定 (Bundle ID: com.linnnnnasdx.savepoint)
    └── Savepoint/                    # App / Models / Services / Stores / Views / Resources
```

---

## 後端啟動與環境變數 (`backend/`)

### 1. 設定環境變數

```bash
cd backend
cp .env.example .env
```

| 變數名稱 | 預設值 | 說明 |
| :--- | :--- | :--- |
| `HOST` | `0.0.0.0` | 伺服器綁定位址，方便區網實機聯調與容器／雲端部署 |
| `PORT` | `3000` | HTTP 監聽埠號 |
| `DB_PATH` | `./data/savepoint.sqlite` | SQLite 資料庫路徑（雲端可改為掛載的持久磁碟路徑） |
| `STEAM_API_KEY` | *(空)* | Steam Web API Key（未填時自動降級使用 Steam Mock Fixture） |
| `STEAM_ID` | *(空)* | 64-bit Steam ID（未填時自動降級使用 Steam Mock Fixture） |
| `PSN_NPSSO` | *(空)* | 預留給未來 `psn-api` 串接使用 |
| `OPENXBL_API_KEY` | *(空)* | 預留給未來 OpenXBL 串接使用 |

> **安全規範**：請勿將 `.env`、真實 API Key 或 `.sqlite` 資料庫檔提交至 Git（已由根目錄 `.gitignore` 排除）。

### 2. 安裝依賴與啟動

```bash
cd backend
npm install
npm run dev
```

首次啟動且資料庫為空時，伺服器會自動寫入三平台 Mock Seed 資料；也可手動執行：

```bash
npm run seed       # 寫入或更新三平台 Mock Fixture（不會覆蓋使用者狀態與筆記）
npm run typecheck  # TypeScript 型別檢查 (tsc --noEmit)
npm run build      # 編譯至 backend/dist/
npm test           # 執行 Schema、Upsert 保護、Sync Lock、Fallback 與 API 測試
```

### 3. 未來雲端部署注意事項

- 後端預設綁定 `0.0.0.0` 並讀取環境變數 `PORT` 與 `DB_PATH`，可直接部署至 Fly.io、Railway、Render 或自架 Docker / VPS。
- 部署時務必將 `DB_PATH` 指向**持久磁碟（Persistent Volume）**，例如 `/data/savepoint.sqlite`，避免容器重啟遺失個人筆記、遊玩狀態與快取。
- 上雲後無需重編譯 iOS App，只需在 App 的「設定」分頁將後端 API 位址改為 `https://<your-domain>` 即可。

---

## REST API 端點一覽

所有 JSON 欄位皆為 `snake_case`，時間皆為 ISO-8601 UTC 字串：

| Method | Endpoint | 說明 |
| :--- | :--- | :--- |
| `GET` | `/api/health` | 健康檢查與 SQLite 連線狀態 |
| `GET` | `/api/dashboard` | 總覽統計摘要、三平台同步狀態與近期遊玩清單 |
| `GET` | `/api/games` | 遊戲庫列表（SQL 直接聚合 `unlocked_achievements_count` / `total_achievements_count`），支援 `platform`、`status`、`q`、`sort` |
| `GET` | `/api/games/:id` | 單款遊戲詳情與成就清單；尚未快取時自動觸發 Lazy Fetch；傳入 `?force=true` 可強制刷新成就 |
| `POST` | `/api/games/:id/achievements/refresh` | 強制重新向平台抓取單款遊戲成就 |
| `PATCH` | `/api/games/:id` | 更新使用者欄位（`play_status`、`notes`、`canonical_game_id`），跨平台同步 Upsert 絕不覆蓋 |
| `POST` | `/api/sync/:platform` | 觸發同步（`steam` \| `psn` \| `xbox` \| `all`），具 In-Memory Sync Lock 併發保護 |
| `GET` | `/api/sync/logs` | 查詢各平台最新狀態與歷史同步紀錄 |
| `GET` | `/api/export` | 匯出完整 JSON 備份快照 |

---

## iOS App 建置與聯調 (`ios/`)

本專案使用 **XcodeGen**（`ios/project.yml`）管理 Xcode 專案，`.xcodeproj` 與 `Info.plist` 不納入 Git 版本控制。

### 1. 產生 Xcode 專案

```bash
brew install xcodegen
cd ios
xcodegen generate
open Savepoint.xcodeproj
```

### 2. Xcode Simulator 聯調

1. 確認本機後端已執行於 `http://localhost:3000`。
2. 在 Xcode 選擇任一 iOS 17+ Simulator 並按 `Cmd + R`。
3. App 預設後端網址即為 `http://localhost:3000`（`Info.plist` 已透過 `project.yml` 啟用 `NSAllowsLocalNetworking = YES`），啟動後會自動載入總覽與遊戲庫。

### 3. 實體 iPhone（同區網）聯調

1. 查詢 Mac 區網 IP：
   ```bash
   ipconfig getifaddr en0
   ```
2. 在 Xcode 專案 **Signing & Capabilities** 選擇您的 Apple Developer Team（Bundle ID 預設為 `com.linnnnnasdx.savepoint`；因 `.xcodeproj` 已排除於 Git，本機簽章設定不會污染倉庫）。
3. 確認 Mac 與 iPhone 位於同一 Wi-Fi 網路，啟動後允許系統跳出的「區域網路」權限。
4. 切換至 App **Tab 3「設定」**，將後端 API 位址修改為 `http://<Mac_IP>:3000` 並點擊 **「測試後端連線」**。

---

## 遠端開發（GitHub Codespaces）與 CI

- **GitHub Codespaces**：透過 `.devcontainer/devcontainer.json` 預裝 Node.js 22 LTS、TypeScript 與 `gh` CLI，出門在外可直接在瀏覽器啟動後端並編輯 `backend/` 與 `ios/` 程式碼。
- **GitHub Actions CI**（`.github/workflows/ci.yml`）：
  - `backend-check`（`ubuntu-latest`）：自動執行 `npm ci`、`npm run typecheck`、`npm run build` 與 `npm test`。
  - `ios-build`（`macos-latest`）：自動安裝 `xcodegen`、執行 `xcodegen generate` 並以 `iphonesimulator`（`CODE_SIGNING_ALLOWED=NO`）編譯驗證所有 SwiftUI 程式碼無編譯錯誤。