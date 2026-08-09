# Codex（ChatGPT）OAuth Provider for SillyTavern

這個外掛讓 SillyTavern 以 **ChatGPT / Codex OAuth** 連線到 Codex 相容 backend，使用 ChatGPT 訂閱可用的 Codex 額度；設定頁沒有 OpenAI API key、Base URL、cookie 或 token 欄位。

> **相容性說明：** 此外掛依賴 Codex 的 ChatGPT authentication/backend compatibility flow，並追蹤 OpenCode 的實作來維持相容性。它不是公開 OpenAI API，也不是 OpenAI 官方支援的 SillyTavern 外掛；端點、模型、OAuth 參數或串流格式變動時，可能需要更新外掛。

## 支援範圍

- 已在 SillyTavern `1.18.0`（commit `8172dcd0ee672d3cd9a5e5f7af134f91a45cd2b8`）完成整合與測試。
- 上游相容性同步至 OpenCode `dev` commit `38e10eb1408feb700021b8e8766fb0ab41bf84e2`；完整檔案清單見 [`UPSTREAM.json`](./UPSTREAM.json)。
- 不執行 Codex CLI、Codex SDK Agent、OpenCode runtime/server、coding agent、tool、MCP、skills、shell 或 repository 掃描。

## 安裝

本目錄是 SillyTavern checkout 內的 server plugin；不需安裝 OpenCode。Windows 可使用隨附的資料夾選擇安裝器，將 provider 安裝到**另一份**相容的 SillyTavern checkout。

### Windows 安裝器

從此專案根目錄建立圖形介面 EXE：

```powershell
npm run codex-oauth:package:gui
```

產物是：

```text
release/Codex-OAuth-SillyTavern-Installer-0.1.0-GUI.exe
```

雙擊 EXE 後，繁體中文 GUI 會自動掃描使用者家目錄、Desktop、Documents、Downloads、常見安裝位置與本機磁碟第一層資料夾，並將符合 SillyTavern source shape 的資料夾填入「自動找到的路徑」。它也會辨識 Windows Launcher 的 `SillyTavern Launcher GUI\data\sillytavern\<version>` 版本資料夾。若有多個結果可直接下拉選擇；名稱正好為 `SillyTavern` 的資料夾會優先選取，因此 `D:\SillyTavern` 會排在同磁碟的開發 checkout 前面。按「重新搜尋」可重新掃描；沒有結果時才使用「瀏覽...」。選定後可先按「預覽變更」檢查，再按「安裝／更新」。GUI 提供建置前端、覆蓋既有 provider、還原、**刪除外掛**與即時紀錄。若目標位在 `Program Files`，GUI 會自動顯示 Windows UAC 提示並以系統管理員權限繼續，Node 日誌會以 UTF-8 顯示。EXE 已內嵌 provider payload，僅需要系統上可執行 `node.exe`（正常的 SillyTavern 安裝已具備）。

也可以建立 ZIP 版安裝包：

```powershell
npm run codex-oauth:package
```

產物是：

```text
release/Codex-OAuth-SillyTavern-Installer-0.1.0.zip
```

解壓縮後雙擊 `Install-CodexOAuth.cmd`；它會開啟資料夾選擇器，請選擇含有 `package.json` 的 SillyTavern 根目錄。也可以直接從本 checkout 執行：

```powershell
.\Install-CodexOAuth.ps1 -Target 'D:\SillyTavern'
# 或
npm run codex-oauth:install -- --target 'D:\SillyTavern'
```

安裝器會先驗證目標的受支援 source shape，備份 plugin、兩個 provider registry、兩個 bridge source、`config.yaml` 與已建置的 frontend，然後才寫入。它會：

- 複製 `plugins/codex-oauth` 與兩個 registry；
- 套用最小的 Chat Completion bridge；
- 在 `config.yaml` 設定 `enableServerPlugins: true`；
- 建置 frontend 到 target 的 third-party extension 目錄；
- 在建置或寫入失敗時自動還原；
- 不複製 OAuth credential、`data/` 或任何 token。

先查看將要改變的檔案：

```powershell
npm run codex-oauth:install -- --target 'D:\SillyTavern' --dry-run
```

目標已經有本 plugin 時，明確允許覆蓋並保留新備份：

```powershell
npm run codex-oauth:install -- --target 'D:\SillyTavern' --force
```

還原最近一次安裝：

```powershell
npm run codex-oauth:install -- --target 'D:\SillyTavern' --rollback
# archive users can also run .\Rollback-CodexOAuth.ps1 -Target 'D:\SillyTavern'
```

要完整刪除 Codex OAuth 外掛（並自動建立一份可用「還原」復原的備份）：

```powershell
npm run codex-oauth:install -- --target 'D:\SillyTavern' --uninstall
# 或
.\Install-CodexOAuth.ps1 -Target 'D:\SillyTavern' -Uninstall
```

刪除外掛會移除 `plugins/codex-oauth`、兩個 provider registry、前端輸出，以及由安裝器加入的兩個 bridge。它會保留 `enableServerPlugins`，避免影響其他 server plugin。

備份位於 target 的 `.codex-oauth-installer/backups/`。安裝器不會猜測不相容的 SillyTavern source；遇到不符合目前 bridge anchor 的版本會在寫入前停止。安裝完成後重啟 SillyTavern，再於瀏覽器按 Ctrl+F5。

新安裝在帳號可用時會優先選擇 **`gpt-5.6-luna`**；已儲存的有效模型選擇不會被安裝器覆蓋。

### 在同一份 checkout 開發／使用

1. 從 SillyTavern 根目錄安裝相依套件：

   ```powershell
   npm install
   ```

2. 將外掛前端檔案安裝到 SillyTavern 的 third-party extension 目錄：

   ```powershell
   npm run build
   ```

3. 在 `config.yaml` 啟用 server plugins：

   ```yaml
   enableServerPlugins: true
   ```

   若此 checkout 不希望由 SillyTavern 在開機時更新其他 git plugins，也可設定：

   ```yaml
   enableServerPluginsAutoUpdate: false
   ```

4. 重新啟動 SillyTavern。伺服器日誌應顯示正在初始化 `plugins/codex-oauth/server/index.js`。
5. 開啟 **API Connections**，在 Chat Completion source 選擇 **Codex（ChatGPT）**。
6. 點擊 **登入 ChatGPT**。系統瀏覽器會開啟 OAuth 登入，成功後回到 `http://localhost:1455/auth/callback`，設定頁會自動更新為「已登入」。
7. 重新整理模型、選擇模型、實際支援的 Reasoning Effort、速度模式與日誌等級，然後使用一般的 SillyTavern Connect / Chat 流程。

`localhost:1455` 必須可由本機瀏覽器使用。callback server 只綁定 `127.0.0.1` 與可用時的 `::1`，不會監聽外部網路介面。

## 介面與使用體驗

設定面板提供：

- ChatGPT 登入、登出、狀態與手動 refresh；
- 動態模型清單、fallback 清單與手動模型 ID；
- 根據上游 metadata 產生的 Reasoning Effort；
- 依模型 metadata 啟用的 **標準／Fast** 速度模式；Fast 保持原模型並送出 `service_tier: priority`；
- **簡略／標準／詳細** 三級安全日誌；
- 連線測試（僅在使用者點擊時發出 `Reply exactly: OK`）；
- `Show outgoing prompt structure` 開發者選項。

開發者選項只顯示角色序列、訊息數、粗略 token estimate、metadata 欄位與本外掛加入的可見 prompt token 數；預設不保存或顯示完整 prompt。

模型、手動模型 ID、Reasoning Effort、速度模式、日誌等級與開發者選項保存在 SillyTavern 每位使用者的 `extension_settings.codex_oauth`；重新啟動或重新開啟設定面板時會自動還原。舊版曾寫入 `oai_settings.codex_oauth` 的值會在第一次載入時遷移。OAuth credential 仍只存在 server-side encrypted store，不會進入前端設定。

## 架構

```text
SillyTavern final messages
        │
        ▼
frontend extension ── provider registry ──> SillyTavern Chat Completion route
                                                   │
                                                   ▼
                                      server/index.js + routes.js
                                                   │
              encrypted credentials ──> adapter.js ──> server/upstream/*
                                                   │
                                                   ▼
                                  Codex Responses-compatible backend
```

- `server/index.js` 註冊 `codex-oauth` source 和專屬管理 routes。
- `server/adapter.js` 是 SillyTavern 與上游 request/response 的主要邊界。
- `server/upstream/` 集中 OAuth、refresh、headers、backend routing、Responses schema、SSE 與 model compatibility 等易變動事項。
- 對既有 providers 的核心變更僅是 registry dispatch；只有 `chat_completion_source === "codex-oauth"` 才會走本外掛。

## Context purity

SillyTavern 仍負責角色卡、世界書、作者註記、prompt manager、context trimming、chat history 與最後訊息排序。外掛只接收其已組裝好的 `messages`，逐筆保留 `role`、順序及文字內容，轉成 Responses `input`。

外掛不加入本機 agent 指令、coding prompt、tool schema、MCP、skills、repository/working-directory 資訊或額外 system prompt；Codex request 也不包含 `tools`。這只描述本機外掛的行為，並不宣稱服務端沒有隱藏指令。

## OAuth 與 credential security

- OAuth 2.0 Authorization Code + PKCE（S256）、cryptographic state、五分鐘 timeout、單一 active login、取消與 callback cleanup。
- OAuth token、authorization code、Authorization header、cookie 與 account ID 均不會傳到前端設定頁或外掛 API response。
- 每位 SillyTavern user 的 token 存於其 user root 下的 `.codex-oauth.credentials.enc`。
- 檔案採 AES-256-GCM，加密 key 由 SillyTavern persistent cookie secret 衍生，並使用 user identity 作為 authenticated associated data；寫入採 temporary file + rename，並盡可能限制為 `0600`。
- access token 接近到期時 refresh；refresh 採每 user/store single-flight。一次 401 會 refresh 後重送一次；refresh 失敗會清除 credential，要求重新登入。

如果 SillyTavern 的 cookie secret 或 user storage 被重置，舊 credential 無法解密，請從設定頁重新登入。

## Models、reasoning、streaming 與 Stop

模型優先順序為 OpenCode metadata、追蹤的相容性規則、fallback models，最後是使用者手動模型 ID。Reasoning Effort 只接受該模型 metadata 宣告的值；未知或不支援的值會回傳明確錯誤。當 metadata 宣告 Fast mode 的 provider body 為 `service_tier: priority` 時，設定面板才會開放 Fast；它切換同一個模型的快速服務層，而不是偷偷換成較小模型。不支援 Fast 的模型會維持標準模式。

Codex compatibility endpoint 要求 upstream SSE。外掛將其逐個解析成 SillyTavern 原生 Chat Completion SSE delta；思考期間每 100 ms 會送出一個合法的空 delta 保持連線，而第一個真實文字 delta 會在收到的同一個 event-loop turn 直接送到 SillyTavern，不等待 heartbeat 週期。當 SillyTavern 要求普通 JSON reply（例如連線測試）時，外掛只在 server-side 聚合該必要 SSE，再回傳一般 Chat Completion response。每個 generation 都有獨立 request ID 和 `AbortController`；Stop 會 abort 該 request 並清理 active-request map。requests 可並行，token refresh 只在同一 user/store 的過期 token 上合併。

## OpenCode compatibility tracking

參考檔案與 commit 僅作為相容性來源，不會在執行期 import、spawn 或要求安裝 OpenCode。容易變動的內容均隔離於 `server/upstream/`，使一般更新集中在該目錄、fixtures 與 `UPSTREAM.json`。

同步來源為 OpenCode 的 [`codex.ts`](https://github.com/anomalyco/opencode/blob/38e10eb1408feb700021b8e8766fb0ab41bf84e2/packages/opencode/src/plugin/openai/codex.ts)、[`models-dev.ts`](https://github.com/anomalyco/opencode/blob/38e10eb1408feb700021b8e8766fb0ab41bf84e2/packages/core/src/models-dev.ts) 與 [`transform.ts`](https://github.com/anomalyco/opencode/blob/38e10eb1408feb700021b8e8766fb0ab41bf84e2/packages/opencode/src/provider/transform.ts)。

從 SillyTavern 根目錄執行：

```powershell
npm run upstream:check
npm run upstream:diff
```

- `upstream:check` 讀取 `UPSTREAM.json`，比較 OpenCode `dev` 與已記錄 commit，僅在 tracked files 有差異時以 exit code `1` 失敗。
- `upstream:diff` 只下載和分析 `UPSTREAM.json.files` 中的已變更檔案，輸出 OAuth、refresh、account ID、routing/headers、models/reasoning、streaming 的 focused review 線索與比較連結。
- 二者都不會覆蓋本機程式碼、發布外掛或自動合併更新。

建議更新流程：

```text
npm run upstream:check
        ↓
npm run upstream:diff
        ↓
review OpenCode changes
        ↓
update server/upstream/* + fixtures + UPSTREAM.json
        ↓
npm test
        ↓
manual OAuth smoke test
        ↓
release
```

GitHub Actions 的 [`check-opencode-upstream.yml`](../../.github/workflows/check-opencode-upstream.yml) 每週執行 check；變動時只讓 workflow 失敗，不會自動修改或合併程式碼。

## Tests

```powershell
npm test
npm run build
```

`npm test` 完全使用 mocks/fixtures，沒有 OAuth browser login，也不會呼叫 ChatGPT/Codex backend 或消耗訂閱額度。覆蓋項目包括 OAuth URL/PKCE/state、token/refresh/account ID、encrypted storage、single-flight/401 retry、headers、adapter context purity、SSE、Fast service tier、model metadata、error mapping、plugin registration、`extension_settings` restart round-trip、三級安全日誌、installer dry-run/install/backup/rollback、unauthenticated/login/generation/stream/stop/logout integration。

有已登入帳號時，才可由使用者明確選擇執行最短的 live smoke test：

```powershell
npm run test:live
```

它只讀取 server-side encrypted credential，送出 `Reply exactly: OK`，預設不會執行。

## Troubleshooting

| 狀況 | 處理方式 |
| --- | --- |
| 顯示 `Server plugin inactive` | 確認 `enableServerPlugins: true`、重新啟動、並先執行 `npm run build`。 |
| OAuth callback 起不來 | 釋放本機 `localhost:1455`、確認瀏覽器可開啟 loopback URL，然後重新點登入。 |
| 顯示已失效 / refresh failed | 由設定頁登出後重新登入；不需貼 token 或 cookie。 |
| 模型或 reasoning 被拒絕 | 重新整理模型；必要時輸入模型 ID，並將 Reasoning Effort 設為 Auto。 |
| backend compatibility error | 執行 `npm run upstream:check` 與 `npm run upstream:diff`，依上游變動更新 `server/upstream/`。 |
| provider 沒有 streaming | 確認不是舊的 frontend build；重新執行 `npm run build` 再 hard reload 瀏覽器。 |
| Launcher 找不到或手動選取後出現 `EPERM` / `Program Files` | 使用 GUI-r6 或更新版本；它會掃描 Launcher 的版本資料夾，並在寫入受保護目錄前自動要求 UAC 系統管理員權限。 |
| 設定重開後消失 | 使用 GUI-r7 或更新版本，重啟 SillyTavern 後按 Ctrl+F5；設定會保存在 `extension_settings.codex_oauth`。 |
| Fast 選項不可用 | 先重新整理模型；只有 metadata 宣告 `service_tier: priority` 的模型會啟用 Fast。 |
| 回覆感覺很短 | Provider 不會注入「簡短回答」提示，也不會把 SillyTavern 的 response-length 欄位偽裝成 Codex 後端支援的 max-output 參數；目前追蹤的 OpenCode flow 會保持該參數未設定。請先確認模型、角色卡／system prompt 和 SillyTavern 的 Response Length；若 response 顯示 `length` 或 `incomplete`，再附上不含 prompt、token 的 request lifecycle log。 |

## Known limitations

- 此 flow 是相容性實作，不是公開穩定 API；上游服務可能隨時改變。
- 目前 capability 明確關閉 tools、image input、temperature/top-p/penalties 與 max output tokens，不會偽裝支援它們。
- OAuth callback 使用固定的 loopback redirect，電腦上同一時間只能有一個 login flow。
- 上游模型 availability 和 subscription allowance 均由帳號與 backend 決定；手動模型 ID 不保證帳號可用。
- logging 只記錄事件、model、status、latency 和 error code；不記錄 token、authorization code、cookies 或完整 prompt。簡略只保留開始／完成／錯誤，標準加入主要請求階段，詳細再加入 stream heartbeat 與 upstream transport lifecycle。

## Attribution

本外掛的 SillyTavern integration、credential store、adapter 與 UI 為原始實作。OAuth/backend compatibility 的設計參考並改寫自 OpenCode 的追蹤來源；詳見 [`UPSTREAM.json`](./UPSTREAM.json) 和 [`THIRD_PARTY_NOTICES.md`](./THIRD_PARTY_NOTICES.md)。OpenCode 的衍生部分依其 MIT notice 處理；本外掛其餘檔案遵循本 plugin package 的授權設定。
