# Flowday

Flowday 是一個以「作業專案」為核心、iPhone-first 的大學生 Local-first Cloud PWA。版本 0.3.0 以 IndexedDB 作為本機正式資料來源，加入 Google OAuth、Supabase 同步 Outbox、明確衝突處理、舊資料遷移、備份、垃圾桶、通知中心及完整的 staging／production 隔離。正式 Flowday 站仍維持 0.2.1；0.3.0 只部署至 Staging。

## 啟動方式

先安裝 lockfile 固定的套件：

```bash
npm ci
```

本機 UI 開發仍可直接啟動靜態伺服器：

```bash
python3 -m http.server 4173
```

接著開啟：

```text
http://localhost:4173
```

請勿直接雙擊 `index.html`，因為瀏覽器會限制 ES Modules 與 Service Worker。

## iPhone、HTTP 與 HTTPS

- `http://localhost:4173`：localhost 視為可信任來源，可在同一台電腦測 Service Worker 與離線 App Shell。
- `http://192.168.x.x:4173`：可從區網 iPhone Safari 檢查 UI，但不是 secure context，不能作為完整加入主畫面與 Service Worker 驗收。
- iPhone standalone PWA：必須使用 iPhone 信任的 HTTPS 憑證；Flowday 在區網 HTTP 會明確顯示「加入主畫面完整測試需要 HTTPS。」

後續 HTTPS Preview 可使用已信任的本機開發憑證：

1. 以區網主機名稱或固定 IP 建立憑證，並讓 iPhone 信任簽發該憑證的開發 CA。
2. 以任何已核准、可提供該憑證的本機靜態伺服器指向本專案資料夾。
3. 用 `https://你的區網主機:連接埠` 開啟，確認鎖頭與憑證有效後再加入主畫面。
4. 分別在 Safari 與主畫面 standalone 啟動，驗證安全區、背景返回、離線與啟動路徑。

本專案不內建憑證、不修改系統信任設定，也不會自行部署或開啟外部 tunnel。

## 已完成

- 首頁 Focus Card、今日任務、逾期提醒與即將到期
- 今日／明日安排、完成與復原同步
- 作業搜尋、篩選、排序、列表與完整詳情
- 作業與課程的詳細列表／緊湊網格、裝置偏好與切換捲動錨點
- 搜尋、主狀態與進階篩選分離、可見條件列、單項移除與原因式空狀態
- 未開始／進行中／待確認完成的中央狀態規則，以及無截止日期的明確顯示與穩定排序
- 已完成作業獨立管理、重新開啟、完成時間與準時狀態
- 四欄快速新增、全螢幕完整編輯、表單驗證及未儲存離開確認
- 子任務完成、編輯、刪除、設為下一步與加入今天
- 交付清單、老師要求、評分重點、資源與備註
- 課程列表、課程詳情、新增／編輯課程與受保護的刪除流程
- 四階段快速貼上、本機繁中 Parser pipeline、來源追溯、信心、警告與多作業確認
- 稱呼、首頁問候、顯示主題、作業／課程排序、顯示模式、篩選保留與課程置頂的版本化裝置偏好
- 課程內快速貼上／手動新增，以及所有課程選擇器內直接建立課程
- 自訂底部抽屜、確認視窗、錯誤提示與空狀態
- 集中式安全操作層，涵蓋防重複提交、逾時、過期結果取消、交易回復與安全重試
- 原生 IndexedDB Local DB Schema 2，依 app id 與帳號 namespace 隔離 entity、Outbox、衝突、復原點、遷移紀錄與垃圾桶
- Google OAuth PKCE、Session restore／refresh、取消與錯誤復原，以及有完整本機快取時的離線進入
- Supabase Cloud DB Schema 1 migration、RLS、不可變 user_id／created_at、revision trigger、Tombstone 與原子 mutation RPC
- Local-first Outbox：本機先寫、立即更新畫面、背景同步、逾時重試、Realtime 輔助與 focus refresh
- 同步衝突不採無聲覆蓋；支援雲端、本機與安全三方合併，成功後重新載入中央狀態
- v0.2.1 舊資料盤點、checksum、migration journal、lastKnownGood、預覽與不重複遷移
- 完整 JSON 備份校驗、合併／覆蓋預覽、匯入前復原點，以及課程／作業／作業項目垃圾桶
- 通知中心、未讀、稍後提醒、勿擾時間與去重；背景 Web Push 明確維持停用
- 問題中心，以「發生位置、無法操作、原因、建議」呈現，並支援去重、發生次數、恢復與技術摘要
- 系統健康檢查，檢查 route、中央資料關聯、偏好、PWA App Shell、儲存空間、必要 DOM、水平溢位與安全區
- 安全模式與啟動恢復，不清除作業、課程、Parser 原始內容、稱呼或其他重要資料
- 診斷資訊與一鍵報告，僅輸出版本、裝置類別、數量與錯誤摘要，不包含完整作業、老師姓名或公告全文
- 南臺科技大學 115 學年度校務行事曆，提供列表、月曆、學期、分類、搜尋、事件詳情與身分篩選
- 首頁最多三筆校務提醒，支援已處理、稍後提醒、隱藏、恢復及事件個別提醒
- Apple Calendar `.ics` 單一事件、目前學期與全學年匯出，使用穩定 UID、全天區間與 VALARM
- 官方校務資料與使用者狀態分離；離線仍可查看、篩選、更新狀態與匯出已載入事件
- 集中式版本與建置資訊：App 0.3.0、Build 20260727-001、Parser 2.0.0、Staging Service Worker flowday-staging-shell-v18
- 淺色、深色、自動模式與減少動態效果
- iPhone 安全區、底部導覽與 375px／390px／430px 響應式版面
- 192px／512px／Apple Touch Icon、Manifest、Service Worker、App Shell 與離線頁

## 資料、安全與已知限制

- 作業、課程、作業項目、偏好、校務個人狀態與通知規則先寫入 IndexedDB，再由 Outbox 同步；`localStorage` 不再是正式作業資料來源。
- Supabase migration 位於 `supabase/migrations/`。Cloud Schema 1 與兩個安全修正已套用至 `flowday-dev`；靜態測試、可回滾遠端交易測試及 anonymous Publishable Key 測試已通過。兩個真實 Google 帳號的 OAuth／PostgREST 交叉存取仍須在 Staging 驗收。
- Staging 使用公開 Publishable Key；Repository 不包含 service role、資料庫密碼、Google Client Secret、OAuth Token 或 Supabase Session。
- 規則式 Parser 2.0 能區分新增、更新、延期、取消、課程／校務公告與否定句，但不能保證理解所有老師公告；不確定內容仍需人工確認。
- AI provider 介面已建立但 `aiParserEnabled=false`，沒有 Gemini Key，也不會從前端呼叫 AI。
- Web Push adapter 已建立但 `webPushEnabled=false`。App 完全關閉時不宣稱能準時背景推播；校務與作業可用 App 內提醒及 Apple Calendar。
- 正式 GitHub Pages `/Flowday/` 不接 staging Supabase、也不在本次部署；Staging scope、Cache、Manifest 與 IndexedDB app id 均限制在 `/Flowday-Staging/`。
- 自動化 WebKit 與尺寸模擬不能取代實體 iPhone Safari、standalone、Google OAuth 與兩個真實帳號驗收。

## 專案結構

```text
index.html                 應用程式外殼與底部導覽
offline.html               無法取得應用程式外殼時的離線提示
manifest.webmanifest       PWA 名稱、顯示模式、圖示與捷徑
service-worker.js          App Shell 快取與離線載入
css/                       設計變數、元件、版面、主題與響應式樣式
icons/                     Flowday PWA 圖示
js/app.js                  中央狀態接線、頁面切換與主要事件協調
js/bootstrap.js            Auth gate、Service Worker、離線帳號、首次使用與啟動資料恢復
js/config/                 local／staging／production 明確環境與隔離規則
js/auth/                   Google OAuth PKCE、Session 與 Supabase client
js/data/                   IndexedDB、Repository、遷移、備份、垃圾桶與 durable actions
js/sync/                   Outbox、RPC、pull、Realtime、重試與衝突
js/notifications/          App 內通知、規則、勿擾與停用的 Web Push adapter
js/ai/                     停用的 AI provider、回應 schema 與個資移除
js/metadata.js             App、Build、提交、Service Worker 與 schema 版本單一來源
js/route-definitions.js    路由登錄與必要路由清單
js/router.js               Hash 路由、Overlay history 與過期操作取消
js/state.js                記憶體狀態與資料操作
js/mock-data.js            中文課程與作業假資料
js/components/             共用視覺與提示元件
js/diagnostics/            操作保護、問題中心、健康檢查、安全模式與診斷報告
js/school-calendar/         校務資料驗證、狀態、提醒、selector、fingerprint 與 ICS
js/views/                  各主要頁面
js/modals/                 表單、確認與底部抽屜
js/utils/                  安全 HTML、日期與主題工具
js/parser/                 不操作 UI 或 state 的本機繁中解析器
data/school-calendars/     經人工核對的版本化官方校務事件
scripts/                   校務靜態資料建置腳本
supabase/migrations/       Cloud DB Schema 1、RLS、trigger、index 與 RPC
.github/workflows/         Flowday-Staging 官方 GitHub Pages Actions
docs/                      開源研究與架構決策
tests/                     日期、中央 state 與 parser 測試
```

## 上線前必要驗收

1. 以兩個真實 Google 測試帳號驗證 OAuth、PostgREST RLS、衝突、刪除個人雲端資料、離線修改與重新連線。
2. 以兩台裝置驗證 Realtime 與回到前景後的完整同步。
3. 在實體 iPhone Safari 與 standalone 驗證 OAuth callback、中文鍵盤、Sheet footer、VoiceOver、Dynamic Type、安全區、背景返回與 PWA 更新。
4. 完成上述驗收前，只能把 0.3.0 視為 Staging 候選，不得更新正式 `/Flowday/`。

## 自動化測試

```bash
npm test
npm run test:browser
npm run test:secrets
npm run build:staging
```

版本 0.3.0 保留全部 Parser regression，並涵蓋環境隔離、Auth callback、Session restore、IndexedDB 帳號隔離、原子本機交易、Outbox、衝突、Tombstone、備份校驗、遷移去重、通知勿擾、RLS SQL 靜態規則、校務資料、ICS、離線 App Shell、safe-area、320–430px WebKit 與 100／300／1000 筆資料效能測試。測試種類與無法自動證明的項目記錄於 [docs/v0.3.0-operations.md](docs/v0.3.0-operations.md)。

## 校務行事曆資料來源

- 學校：南臺科技大學
- 學年度：115
- 涵蓋：2026-08-01 至 2027-07-31
- 官方更新：2026-06-10
- 資料版本：`stust-115-v1`
- 官方頁面：<https://academic.stust.edu.tw/tc/node/calendar>
- 稽核紀錄：[docs/school-calendar-audit.md](docs/school-calendar-audit.md)

Flowday 不會在執行階段爬取校方網站。重新載入只會重新讀取 App 內已核對的靜態資料；若官方來源日後變更，必須先人工核對並更新資料版本。
