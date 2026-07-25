# Flowday

Flowday 是一個以「作業專案」為核心、iPhone-first 的大學生工作管理 PWA。版本 0.2.1 加入南臺科技大學 115 學年度校務行事曆、App 內提醒與 Apple Calendar 匯出，並沿用可理解的問題中心、集中式操作保護、系統健康檢查與安全模式。不包含登入、Firebase、AI API、Web Push、IndexedDB 或後端。

## 啟動方式

專案不需要安裝任何套件。請在專案根目錄啟動本機靜態伺服器：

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
- 問題中心，以「發生位置、無法操作、原因、建議」呈現，並支援去重、發生次數、恢復與技術摘要
- 系統健康檢查，檢查 route、中央資料關聯、偏好、PWA App Shell、儲存空間、必要 DOM、水平溢位與安全區
- 安全模式與啟動恢復，不清除作業、課程、Parser 原始內容、稱呼或其他重要資料
- 診斷資訊與一鍵報告，僅輸出版本、裝置類別、數量與錯誤摘要，不包含完整作業、老師姓名或公告全文
- 南臺科技大學 115 學年度校務行事曆，提供列表、月曆、學期、分類、搜尋、事件詳情與身分篩選
- 首頁最多三筆校務提醒，支援已處理、稍後提醒、隱藏、恢復及事件個別提醒
- Apple Calendar `.ics` 單一事件、目前學期與全學年匯出，使用穩定 UID、全天區間與 VALARM
- 官方校務資料與使用者狀態分離；離線仍可查看、篩選、更新狀態與匯出已載入事件
- 集中式版本與建置資訊：App 0.2.1、Build 20260725-002、Service Worker flowday-shell-v17
- 淺色、深色、自動模式與減少動態效果
- iPhone 安全區、底部導覽與 375px／390px／430px 響應式版面
- 192px／512px／Apple Touch Icon、Manifest、Service Worker、App Shell 與離線頁

## 原型範圍

課程與作業目前保存在記憶體中，重新整理頁面後會回到預設示範資料。`displayName`、`greetingEnabled`、`theme`、`assignmentSort`、`assignmentViewMode`、`courseSort`、`courseViewMode`、`preserveAssignmentFilters` 與 `pinnedCourseIds` 儲存在版本化 `flowday.preferences.v1`。校務官方事件來自版本化靜態 JSON；`flowday.school-calendar.v1` 只保存已處理、隱藏、自訂提醒、稍後提醒與去重紀錄，不保存公告全文。設定頁的備份功能可以匯出與匯入作業示範 JSON，但尚未建立正式的工作資料持久化與版本遷移。

以下功能明確屬於第一階段原型：

- 截止時間與一週開始日不會跨重新整理保存
- 匯入／匯出只處理目前的示範資料格式
- 清除資料只影響目前瀏覽器分頁的記憶體狀態
- 資源連結使用公開服務首頁作為示範
- 規則式 parser 無法可靠理解錯字、隱喻或未提供課表的「上課前」，會要求人工確認
- 校務提醒只在 Flowday 啟動、回到前景或跨日檢查時顯示；App 完全關閉時需使用匯出的 Apple Calendar 提醒
- 實體 iPhone Safari／standalone 最終驗收仍需由真機完成

## 專案結構

```text
index.html                 應用程式外殼與底部導覽
offline.html               無法取得應用程式外殼時的離線提示
manifest.webmanifest       PWA 名稱、顯示模式、圖示與捷徑
service-worker.js          App Shell 快取與離線載入
css/                       設計變數、元件、版面、主題與響應式樣式
icons/                     Flowday PWA 圖示
js/app.js                  啟動、頁面切換與 Service Worker 註冊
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
docs/                      開源研究與架構決策
tests/                     日期、中央 state 與 parser 測試
```

## 下一階段建議

1. 以受信任 HTTPS 在實體 iPhone Safari 與 standalone 完成校務月曆、ICS 匯入、VoiceOver、返回手勢與安全區驗收。
2. 每次官方行事曆更新時先比對來源差異、人工核對，再建立新的靜態資料版本。
3. 設計版本化的裝置端工作資料結構，再評估 IndexedDB；不要把全部作業放入 localStorage。

## 自動化測試

不需安裝套件，可直接執行：

```bash
node --test tests/*.test.mjs
```

版本 0.2.1 保留全部 Parser regression，並涵蓋日期、偏好遷移、中央狀態、操作逾時與回復、健康檢查、安全模式、診斷隱私、版本一致性、校務 JSON schema、audience、提醒去重、來源差異、ICS 全天日期、離線 App Shell、safe-area 與 100／300／1000 筆事件效能測試。自動化與瀏覽器尺寸模擬不取代實體 iPhone Safari／standalone 驗收。

## 校務行事曆資料來源

- 學校：南臺科技大學
- 學年度：115
- 涵蓋：2026-08-01 至 2027-07-31
- 官方更新：2026-06-10
- 資料版本：`stust-115-v1`
- 官方頁面：<https://academic.stust.edu.tw/tc/node/calendar>
- 稽核紀錄：[docs/school-calendar-audit.md](docs/school-calendar-audit.md)

Flowday 不會在執行階段爬取校方網站。重新載入只會重新讀取 App 內已核對的靜態資料；若官方來源日後變更，必須先人工核對並更新資料版本。
