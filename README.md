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
| `PSN_NPSSO` | *(空)* | 後端服務帳號的 64 碼 PSN NPSSO Token（透過 `psn-api` 換發並快取 Access/Refresh Token） |
| `PSN_ONLINE_ID` | *(空)* | 要查詢的公開 PSN Online ID（與 `PSN_NPSSO` 任一為空時降級為 Mock） |
| `OPENXBL_API_KEY` | *(空)* | OpenXBL Personal API Key（https://xbl.io/dashboard ，免費方案 150 req/hr） |
| `XBOX_GAMERTAG` | *(空)* | 要查詢的公開 Xbox Gamertag（與 `OPENXBL_API_KEY` 任一為空時降級為 Mock） |

> **安全規範**：請勿將 `.env`、真實 API Key、NPSSO Token 或 `.sqlite` 資料庫檔提交至 Git（已由根目錄 `.gitignore` 排除）。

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
npm test           # 執行 Schema、Upsert 保護、Sync Lock、PSN/Xbox/Steam Connector 與 API 測試
```

### 3. 未來雲端部署注意事項

- 後端預設綁定 `0.0.0.0` 並讀取環境變數 `PORT` 與 `DB_PATH`，可直接部署至 Fly.io、Railway、Render 或自架 Docker / VPS。
- 部署時務必將 `DB_PATH` 指向**持久磁碟（Persistent Volume）**，例如 `/data/savepoint.sqlite`，避免容器重啟遺失個人筆記、遊玩狀態與快取。
- 上雲後無需重編譯 iOS App，只需在 App 的「設定」分頁將後端 API 位址改為 `https://<your-domain>` 即可。

---

## PSN / Xbox / Steam 隱私開啟指引與公開 ID 實測（V1.5）

SavePoint V1.5 採用「後端服務憑證 + 公開 ID 查詢」模式；若目標帳號的遊戲／獎盃紀錄設為私密，平台會回傳空清單或拒絕存取。請先確認目標帳號隱私設定：

1. **PlayStation (PS5 / PS4)**：
   - 登入 [PlayStation 帳號管理](https://www.playstation.com/) 或於主機前往 **設定 → 使用者和帳戶 → 隱私 → 檢視和自訂您的隱私設定**。
   - 將 **「誰可以看到您的遊戲記錄」** 與 **「獎盃」** 設為 **「任何人」**。
   - 取得 `PSN_NPSSO`：登入 playstation.com 後於同一瀏覽器開啟 `https://ca.account.sony.com/api/v1/ssocookie`，複製 64 碼 `npsso` 值填入 `backend/.env`。
2. **Xbox Series S / Xbox Live**：
   - 登入 [Xbox 隱私權與線上安全](https://account.xbox.com/settings)。
   - 在 **隱私權** 分頁中，將 **「其他人可以看到您的 Xbox 個人檔案詳細資料」** 與 **「其他人可以看到您的遊戲和應用程式歷程記錄」** 設為 **「所有人」**。
   - 取得 `OPENXBL_API_KEY`：登入 [xbl.io/dashboard](https://xbl.io/dashboard) 建立 Personal API Key 並填入 `backend/.env`。
3. **Steam**：
   - 前往 Steam 個人檔案 **編輯個人檔案 → 隱私設定**，將 **「我的個人檔案」** 與 **「遊戲詳細資料」** 設為 **「公開」**。

### 使用 `POST /api/platforms/:platform/resolve` 實測（不寫入資料庫）

啟動後端後，可在不動到 SQLite 的情況下直接測試自己或朋友的公開 ID：

```bash
# 實測 PSN Online ID
curl -X POST http://localhost:3000/api/platforms/psn/resolve \
  -H 'Content-Type: application/json' \
  -d '{"handle":"YourPsnOnlineId"}'

# 實測 Xbox Gamertag
curl -X POST http://localhost:3000/api/platforms/xbox/resolve \
  -H 'Content-Type: application/json' \
  -d '{"handle":"YourXboxGamertag"}'

# 實測 Steam（支援 SteamID64、Vanity 名稱或完整個人檔案網址）
curl -X POST http://localhost:3000/api/platforms/steam/resolve \
  -H 'Content-Type: application/json' \
  -d '{"handle":"https://steamcommunity.com/id/your_vanity_name"}'
```

回傳範例：

```json
{
  "platform": "psn",
  "handle": "YourPsnOnlineId",
  "external_account_id": "1234567890123456789",
  "privacy_status": "ok",
  "message": "已成功解析 PSN 帳號並讀取公開獎盃清單（共 42 款遊戲）。"
}
```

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
| `POST` | `/api/platforms/:platform/resolve` | 公開 ID 即時解析與隱私狀態檢查（`steam` \| `psn` \| `xbox`），不寫入資料庫 |
| `POST` | `/api/sync/:platform` | 觸發同步（`steam` \| `psn` \| `xbox` \| `all`），具 In-Memory Sync Lock 與分平台節流保護（Steam 20/3、PSN 10/2、Xbox 5/2） |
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