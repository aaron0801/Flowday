# Flowday Phase 1.1／1.2 架構決策

## ADR-001：單一中央狀態

- 問題：首頁、作業與課程曾各自依假資料計算，安排、完成與進度無法立即同步。
- 候選：各 View 自行保存、引入 state 套件、單一 ES Module state。
- 最終選擇：單一 ES Module，所有正式修改經 action，衍生資料經 selector。
- 理由：符合原生架構、可測、無額外依賴。
- 缺點：重新整理後工作資料仍會重置。
- 風險：未來持久化時需要版本化 migration。
- 未來替換：保留 action/selector 介面，在 service 層接 IndexedDB；本階段不加入。

## ADR-002：History API 管理 Hash Route 與 Overlay

- 問題：Sheet、詳情與編輯共用返回時，容易一次退兩層或無法返回。
- 候選：只用 hashchange、引入 Router、集中 History API。
- 最終選擇：集中 `navigate()`、`back()`、`closeOverlay()`、`fallbackRoute()`。
- 理由：Overlay 可以先於 route 被瀏覽器返回關閉，且能保存 route 捲動位置。
- 缺點：需要謹慎維護 history depth 與 navigation guard。
- 風險：iOS 左側返回手勢需真機複驗。
- 未來替換：路由增加時，可在相同 navigation API 後方替換 router。

## ADR-003：長表單使用全螢幕 route

- 問題：iPhone Bottom Sheet 高度受限，鍵盤開啟後無法查看長表單。
- 候選：加高 Sheet、多層 Sheet、全螢幕編輯頁。
- 最終選擇：快速新增保留四欄 Sheet；完整編輯與快速貼上使用全螢幕 route。
- 理由：可正常垂直捲動、返回、未儲存攔截與安全區處理。
- 缺點：route 與表單生命週期較多。
- 風險：實體 iPhone 鍵盤／動態工具列仍需驗收。
- 未來替換：如採原生容器，可保留相同資料與 guard 邏輯。

## ADR-004：繁中規則 parser 採確認優先

- 問題：沒有 AI API 時仍需整理老師公告，但不能把猜測當事實。
- 候選：第三方 NLP、寬鬆正則直接建立、保守規則加確認頁。
- 最終選擇：純 parser module，所有欄位附 confidence、sourceText、needsConfirmation。
- 理由：離線、可測、無資料外傳；未知日期與課程保持空白。
- 缺點：錯字、隱喻與課表語意能力有限。
- 風險：第一個標題候選仍可能需要使用者修改。
- 未來替換：可在 parser 介面後加入可選 AI provider，但建立前確認流程不變。

## ADR-005：偏好與工作資料分開持久化

- 問題：名稱、問候與主題需要重整後保留，但本階段禁止 IndexedDB。
- 候選：全部 localStorage、全部記憶體、只持久化偏好。
- 最終選擇：`flowday.preferences.v1` 只保存 displayName、greetingEnabled、theme。
- 理由：範圍小、可版本化，不會讓正式工作資料形成脆弱的 localStorage 結構。
- 缺點：作業與課程重新整理仍重置。
- 風險：Safari 私密模式或容量／權限問題會使偏好退回預設值。
- 未來替換：新增 preferences migration；工作資料另行使用 IndexedDB。

## ADR-006：原生 Service Worker

- 問題：App Shell 要離線可開啟，又不能讓舊 JavaScript 長期卡在 cache-first。
- 候選：Workbox、全 cache-first、原生混合策略。
- 最終選擇：導覽與程式碼 network-first，離線 fallback；靜態圖示 cache-first。
- 理由：少量程式即可覆蓋原型需求，沒有 runtime 依賴。
- 缺點：不含 Workbox 的進階版本清理與 precache manifest。
- 風險：首次從舊版 Service Worker 升級仍可能需要再次開啟。
- 未來替換：資產量大或需要 background sync 時再評估 Workbox。

## ADR-007：iPhone-first Design Token

- 問題：純黑深色模式、過大的卡片與重複資訊降低一手操作效率。
- 候選：逐頁 override、桌面先行 responsive、共用 token 與緊湊元件。
- 最終選擇：共用色彩、圓角、間距、44px 觸控範圍；主要寬度以 390/393px 為基準。
- 理由：跨頁一致，能在不縮小文字的前提增加有效資訊。
- 缺點：桌面版只維持次要相容，不做專屬資訊架構。
- 風險：實體 iPhone Dynamic Island、Safari 工具列與 Home Indicator 仍需最後驗收。
- 未來替換：由真機測試結果調整 token，不在單頁堆疊例外。
