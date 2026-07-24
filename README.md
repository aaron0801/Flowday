# Flowday

Flowday 是一個以「作業專案」為核心的大學生工作管理 PWA。第一階段專注於手機操作、資訊層級、真實假資料與前端互動，不包含登入、Firebase、AI、推播或後端。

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

## 已完成

- 首頁 Focus Card、今日任務、逾期提醒與即將到期
- 今日任務完成動畫及三秒復原
- 作業搜尋、篩選、排序、列表與完整詳情
- 作業新增、編輯、表單驗證及未儲存離開確認
- 子任務完成、編輯、刪除、設為下一步與加入今天
- 交付清單、老師要求、評分重點、資源與備註
- 課程列表、課程詳情與新增課程
- 顯示模式、偏好、示範資料匯入／匯出／清除
- 自訂底部抽屜、確認視窗、錯誤提示與空狀態
- 淺色、深色、自動模式與減少動態效果
- iPhone 安全區、底部導覽與 375px／390px／430px 響應式版面
- Manifest、Service Worker、App Shell 快取與離線頁

## 原型範圍

資料目前保存在記憶體中，重新整理頁面後會回到預設示範資料。設定頁的備份功能可以匯出與匯入 JSON，但尚未建立正式的版本遷移與持久化資料架構。

以下功能明確屬於第一階段原型：

- 顯示與偏好設定不會跨重新整理保存
- 匯入／匯出只處理目前的示範資料格式
- 清除資料只影響目前瀏覽器分頁的記憶體狀態
- 資源連結使用公開服務首頁作為示範
- PWA 圖示目前使用 SVG；正式發布前應補齊 192px、512px 與 Apple Touch Icon PNG

## 專案結構

```text
index.html                 應用程式外殼與底部導覽
offline.html               無法取得應用程式外殼時的離線提示
manifest.webmanifest       PWA 名稱、顯示模式、圖示與捷徑
service-worker.js          App Shell 快取與離線載入
css/                       設計變數、元件、版面、主題與響應式樣式
icons/                     Flowday PWA 圖示
js/app.js                  啟動、頁面切換與 Service Worker 註冊
js/router.js               Hash 路由
js/state.js                記憶體狀態與資料操作
js/mock-data.js            中文課程與作業假資料
js/components/             共用視覺與提示元件
js/views/                  各主要頁面
js/modals/                 表單、確認與底部抽屜
js/utils/                  安全 HTML、日期與主題工具
```

## 下一階段建議

1. 設計版本化的裝置端資料結構，再加入 IndexedDB 或受控的 localStorage 持久化。
2. 加入正式資料匯入驗證、備份版本遷移與錯誤復原。
3. 在確認單機資料模型穩定後，再評估登入、跨裝置同步與 Firebase 路徑。
