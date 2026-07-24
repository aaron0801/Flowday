# Flowday Phase 1.1／1.2 開源研究

研究日期：2026-07-24。此文件只記錄架構與技術方法；本版本未直接納入任何第三方原始碼、UI、CSS、Logo、插圖或品牌資產。

## 評估準則

- 官方標準與瀏覽器文件優先，其次才是維護狀態、測試與授權清楚的專案。
- 可接受 SPDX：MIT、BSD-2-Clause、BSD-3-Clause、Apache-2.0、ISC。
- 未知授權、GPL、AGPL、LGPL、非商業或禁止修改／散布的內容不採用。
- Flowday 維持原生 HTML、CSS、JavaScript 與 ES Modules，不為單一功能引入大型框架。

## 固定版本的開源專案

| Repository | 固定 commit | License / SPDX | 維護與測試判斷 | 結論 |
| --- | --- | --- | --- | --- |
| [KittyGiraudel/a11y-dialog](https://github.com/KittyGiraudel/a11y-dialog) | `9bb0bec07042ecc32c47fc49906e391887dd96fe` | MIT | 專注 Dialog 可存取性，有文件與測試，無 UI 品牌依賴 | 只參考焦點圈、關閉後回焦與背景隔離方法 |
| [GoogleChrome/workbox](https://github.com/GoogleChrome/workbox) | `62b9d8ba8eb3c1a2ab8aac9d84c90cda7865d6a3` | MIT | Google 維護、測試完整，但套件規模超出本階段需要 | 拒絕引入；只比較快取策略 |
| [nanostores/nanostores](https://github.com/nanostores/nanostores) | `36eeb8116e6e70fc69ccdbae6fe3b3c2f4623298` | MIT | 小型、測試完整、框架中立，但仍是額外依賴 | 拒絕引入；參考單一來源與 selector 思路 |
| [krasimir/navigo](https://github.com/krasimir/navigo) | `863eef742be008150f5561ec04ee0ed43c771869` | MIT | API 清楚但最後維護活動較少，Flowday 只需少量 Hash route | 拒絕引入；原生 History API 足夠 |
| [wanasit/chrono](https://github.com/wanasit/chrono) | `82c0e5bc0e4db19eb402423baf1b558850947b2b` | MIT | 測試成熟，但繁中口語、民國年與課堂語彙仍需自訂規則，依賴也超出需求 | 拒絕引入；自行實作保守的繁中 parser |

以上 commit 以研究當日 repository HEAD 固定。未複製或改寫上述 repository 的具體程式碼。

## 問題比較與採用決策

### 1. Dialog／Bottom Sheet

比較：

1. 原生 [`<dialog>`](https://developer.mozilla.org/en-US/docs/Web/HTML/Element/dialog)：語意與模態行為完整，但 Bottom Sheet 視覺、iOS 鍵盤與多層 Overlay 仍需大量整合。
2. [WAI-ARIA Modal Dialog Pattern](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/)：定義焦點進入、Tab 圈限、Escape、背景不可互動與回焦。
3. `a11y-dialog`：成熟的小型實作，但引入套件仍會增加維護面。

選擇：依 WAI-ARIA 行為自行實作共用 Sheet。採用焦點圈限、背景 `inert`、取消預設焦點與關閉後回焦；未複製第三方程式碼。測試：20 次連續開關、瀏覽器返回關閉最上層、焦點回復通過。

### 2. iOS Visual Viewport 與鍵盤

比較：

1. [MDN VisualViewport](https://developer.mozilla.org/en-US/docs/Web/API/VisualViewport)：提供可視區高度與 offset。
2. [WebKit Safari 13 Visual Viewport](https://webkit.org/blog/9674/new-webkit-features-in-safari-13/)：說明 Safari 支援與鍵盤下可視區。
3. 只使用固定 `100vh`：Safari 工具列與鍵盤會造成高度錯誤。

選擇：CSS 以 `100dvh` 為主，VisualViewport 只做 90ms 延遲更新與目前焦點欄位校正，不在每幀大型重排。測試：模擬尺寸與焦點流程通過；實體 iPhone 鍵盤仍需複驗。

### 3. Hash Router 與 Overlay 返回

比較：

1. [History API](https://developer.mozilla.org/en-US/docs/Web/API/History_API/Working_with_the_History_API) + `popstate`。
2. Navigo：功能完整，但本階段路由數量少且需要自訂 Overlay history。
3. 只監聽 `hashchange`：無法可靠區分 Overlay 與頁面返回。

選擇：集中 `navigate()`、`back()`、`closeOverlay()`、`fallbackRoute()`，每個 Overlay 建立 history entry，並保存主要 route 捲動位置。未複製第三方程式碼。

### 4. 中文日期解析

比較：

1. Chrono：一般自然語言日期成熟，但 Flowday 所需民國年、全形符號與「下週上課前」仍需產品規則。
2. `Date.parse()`：跨瀏覽器與非標準中文格式不可靠。
3. 保守規則 parser：可針對台灣繁中明確測試，未知資訊留空。

選擇：獨立純函式 parser，正式日期只輸出本地 `YYYY-MM-DD`；多日期或課表缺失標示「需要確認」。測試：34 組繁中案例全數通過。

### 5. Service Worker 更新

比較：

1. [MDN Service Worker](https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API/Using_Service_Workers) 原生生命週期與 Cache API。
2. Workbox：策略齊全、測試成熟，但對本階段 App Shell 過重。
3. 全部 cache-first：更新後可能先讀到舊 JavaScript。

選擇：原生 Service Worker；導覽與程式碼 network-first、離線回退 App Shell，圖示等靜態資產 cache-first。未引入 Workbox。

### 6. 原生 JavaScript State

比較：

1. Nanostores：小型且框架中立。
2. Redux 類型方案：功能與依賴規模超出原型。
3. 單一 ES Module state + action + selector。

選擇：單一 module 保存 courses、assignments、tasks、deliverables、requirements、gradingCriteria、resources、preferences、ui；View 不保存正式資料副本。測試涵蓋同步、刪除 cascade 與防重複提交。

### 7. iPhone PWA 與安全限制

比較：

1. [MDN Secure Contexts](https://developer.mozilla.org/en-US/docs/Web/Security/Secure_Contexts)：Service Worker 等能力要求 secure context。
2. [Apple Web App 設定](https://developer.apple.com/library/archive/documentation/AppleApplications/Reference/SafariHTMLRef/Articles/MetaTags.html)：standalone 與狀態列 meta。
3. 把區網 HTTP 視為完整 PWA：會誤判安全限制。

選擇：localhost 測 Service Worker、區網 HTTP 只測 Safari UI、iPhone 加入主畫面以受信任 HTTPS 驗收。非 secure context 直接提示限制。

### 8. 中文 IME composition

比較：

1. [MDN composition events](https://developer.mozilla.org/en-US/docs/Web/API/Element/compositionend_event)。
2. `InputEvent.isComposing` / `KeyboardEvent.isComposing`。
3. 每次 input 重繪整個工具列：會替換 input，造成焦點與組字中斷。

選擇：搜尋 input 保持同一 DOM 節點；`compositionstart/update/end` 期間只更新暫存值，組字完成才更新結果區。未使用第三方程式碼。

### 9. Safari 動態 viewport 與安全區

比較：

1. `dvh` 動態 viewport。
2. [WebKit iPhone X safe-area](https://webkit.org/blog/7929/designing-websites-for-iphone-x/) 的 `env(safe-area-inset-*)`。
3. 固定導覽加硬編碼 padding：不同 iPhone 與 standalone 容易遮住內容。

選擇：`100dvh`、四向 safe-area、實際導覽高度加內容 padding；Standalone 額外辨識 `display-mode` 與 `navigator.standalone`。

### 10. 未儲存表單保護

比較：

1. [`beforeunload`](https://developer.mozilla.org/en-US/docs/Web/API/Window/beforeunload_event)：適用重新整理／離站，但瀏覽器 UI 不可自訂。
2. Router navigation guard：可顯示 Flowday 自訂確認視窗。
3. 永久掛載 beforeunload：可能影響返回與快取。

選擇：只有 dirty 時掛載 `beforeunload`，內部 route 與畫面返回使用集中 guard；儲存或確認放棄後立即移除。

## Phase 1.3 延伸研究結論

Phase 1.3 沿用上述固定版本與 License 判斷，沒有直接加入第三方原始碼。針對結構化 Parser 另外比較：

1. 直接擴充 Chrono：日期能力成熟，但無法涵蓋 Flowday 的作業名稱、交付物、老師要求與台灣課堂語境；維持拒絕引入。
2. 自行建立單一大型正則：檔案較少，但來源位置、衝突、去重與 regression 難以獨立驗證；拒絕。
3. 小型純函式 pipeline：每個階段只處理一種責任，所有輸出保留來源與信心；採用。

本次仍只參考公開架構與官方 API 方法，未複製 Chrono、a11y-dialog、Navigo、Nanostores 或 Workbox 的原始碼。固定 commit、License 與 SPDX Identifier 沿用本文件前段紀錄。

## 實際納入範圍

- 第三方原始碼：無。
- 第三方 CSS／UI／圖片／Logo：無。
- 改寫第三方具體演算法：無。
- 參考方法：WAI-ARIA Dialog 行為、History/VisualViewport/Service Worker 官方 API 用法、單一 state 與保守 parser 的架構原則。
