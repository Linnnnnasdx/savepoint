# SavePoint V1.5 — PSN & Xbox 真實「公開 ID 查詢」實測規格

## 目標
在維持現有 `backend/` SQLite Schema 與 `ios/` SwiftUI App 介面相容的前提下，將 `PsnConnector` 與 `XboxConnector` 從純 Mock 升級為真實「服務憑證 + 公開 ID 查詢」實作，以便在進入 V2.0 多使用者重構前，先實測兩大主機平台的真實欄位、隱私權限與限流表現。

## 1. 新增環境變數（更新 `backend/.env.example`）
- **PSN**：
  - `PSN_NPSSO=`（後端服務帳號的 64 碼 NPSSO Token）
  - `PSN_ONLINE_ID=`（要查詢的公開 PSN Online ID，未填時降級為 Mock）
- **Xbox**：
  - `OPENXBL_API_KEY=`（OpenXBL Personal API Key）
  - `XBOX_GAMERTAG=`（要查詢的公開 Xbox Gamertag，未填時降級為 Mock）

## 2. `PsnConnector` 真實實作（使用 `psn-api`）
- 於 `backend/` 安裝 `psn-api`。
- **憑證與 Token 快取**：
  - 使用 `exchangeNpssoForAccessCode` → `exchangeAccessCodeForAuthTokens` 取得 `accessToken` 與 `refreshToken`，在記憶體中快取直到快過期，過期時優先以 `exchangeRefreshTokenForAuthTokens` 換發，避免每次同步都重複用 NPSSO 登入。
- **公開 ID 解析與快取**：
  - 呼叫 `makeUniversalSearch(auth, onlineId, "SocialAllAccounts")`，對結果進行不區分大小寫的精準比對（exact match 優先），取出不可變的 `accountId` 並在記憶體快取 `onlineId -> accountId` 對照。
  - 若查無此人，回傳明確錯誤（`PSN_USER_NOT_FOUND`）。
- **遊戲與獎盃同步**：
  - 呼叫 `getUserTitles(auth, accountId)` 取得獎盃遊戲清單、封面圖、平台與 `lastUpdatedDateTime`（寫入 `last_played_at`）。
  - 選配嘗試呼叫 `getUserPlayedGames(auth, accountId)` 補齊 `playtime_minutes`；若因隱私設定失敗或無資料，靜默略過並維持 `playtime_minutes = null`。
  - **節流與 Lazy Fetch**：批次同步僅抓取最近更新前 10 款遊戲的詳細獎盃（並發上限 2）；其餘遊戲於開啟 `GameDetailView` 或帶 `force=true` 時採 Lazy Fetch。
  - 抓取單一遊戲獎盃時，呼叫 `getTitleTrophies` 與 `getUserTrophiesEarnedForTitle` 合併清單，且必須正確處理 `npServiceName`：PS5 遊戲不傳（`undefined`），PS4／PS3／PSVita 遊戲傳 `"trophy"`。
  - `tier_or_points` 統一對應為 `platinum` / `gold` / `silver` / `bronze`。

## 3. `XboxConnector` 真實實作（使用 OpenXBL REST API）
- 使用 Node 內建 `fetch` 呼叫 `https://api.xbl.io`，固定帶入 Header：
  - `X-Authorization: <OPENXBL_API_KEY>`
  - `Accept: application/json`
  - `Accept-Language: zh-TW`
- **公開 Gamertag 解析與快取**：
  - 呼叫 `GET /v2/search/{encodeURIComponent(gamertag)}`，從回傳清單中以不區分大小寫精準比對 Gamertag，取出不可變的 `xuid` 並於記憶體快取 `gamertag -> xuid` 對照，節省免費請求額度。
  - 若查無此人，回傳明確錯誤（`XBOX_USER_NOT_FOUND`）。
- **遊戲與成就同步（嚴格控管 150 req/hr 免費額度）**：
  - 呼叫 `GET /v2/player/titleHistory/{xuid}`（或搭配 `GET /v2/achievements/player/{xuid}`）取得遊戲清單、封面、最後遊玩時間與成就摘要；若上游未提供遊玩分鐘數，維持 `playtime_minutes = null` 不得造假。
  - **節流與 Lazy Fetch**：批次同步僅抓遊戲清單與最多前 5 款近期遊戲的詳細成就（並發上限 2），其餘全面依賴進入 `GameDetailView` 時以 `GET /v2/achievements/player/{xuid}/title/{titleId}` 進行 Lazy Fetch 並寫入 SQLite 快取。
  - `tier_or_points` 統一記錄該成就的 Gamerscore（如 `"25G"`）。

## 4. 容錯、降級與資料保護（沿用 V1 原則）
- **未填憑證或目標 ID**：任一必要變數為空時，自動降級回現有 Mock Fixture，並在 `sync_logs` 記錄 `mock`。
- **上游錯誤對應**：
  - `401` / `403` / NPSSO 無效 → `sync_logs.status = 'auth_expired'`
  - `429` → `sync_logs.status = 'rate_limited'`
  - 查無公開帳號或檔案設為私密（回傳空清單／拒絕存取）→ `sync_logs.status = 'error'`，並在 `message` 明確提示開啟平台隱私設定。
- **既有真實資料保護**：發生 `auth_expired` / `rate_limited` / `error` 時，若 SQLite 已有該平台的真實遊戲資料，**絕不以 Mock 覆蓋**；Upsert 時一樣不得覆蓋使用者修改過的 `play_status`、`notes` 與 `canonical_game_id`。

## 5. 新增公開 ID 驗證端點（供實測使用）
- 新增 `POST /api/platforms/:platform/resolve`（`platform` 為 `steam` | `psn` | `xbox`），Request Body：`{ "handle": "玩家公開ID" }`。
- 功能：不寫入遊戲資料表，僅即時驗證並回傳：
  `{ "platform": "psn", "handle": "...", "external_account_id": "...", "privacy_status": "ok" | "private" | "not_found" | "mock", "message": "..." }`
- 用途：讓我在不改動資料庫的情況下，實測查詢自己或朋友的公開 ID 能否順利解析與讀取。

## 6. 測試與交付規範
- 以 `node:test` 補齊 `PsnConnector`、`XboxConnector` 與 `/api/platforms/:platform/resolve` 的單元測試（使用 Mock HTTP / Stub，不可在 CI 呼叫真實外部 API），涵蓋：
  1. 精準比對公開 ID 並快取 `accountId` / `xuid`
  2. PS5 vs PS4 的 `npServiceName` 切換邏輯
  3. `401` / `429` / 檔案私密狀態碼映射與不覆蓋既有真實資料保護
- 更新 `README.md` 補上 PSN／Xbox 隱私開啟指引與實測 `curl` 範例。
- 確認不破壞既有 `ios/` API 契約；完成後提交乾淨 Commit，推上 `main` 並確認雙端 GitHub Actions（`backend-check` 與 `ios-build`）全數通過。
