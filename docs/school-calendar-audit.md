# 南臺科技大學 115 學年度行事曆匯入稽核

## 來源與版本

- 官方頁面：<https://academic.stust.edu.tw/tc/node/calendar>
- 官方 PDF：<https://academic.stust.edu.tw/Sysid/academic/data/calendar/01.%E5%8D%97%E8%87%BA%E7%A7%91%E6%8A%80%E5%A4%A7%E5%AD%B8115%E5%AD%B8%E5%B9%B4%E5%BA%A6%E8%A1%8C%E4%BA%8B%E6%9B%86.pdf>
- 官方更新日期：2026-06-10
- PDF 頁數：2
- 涵蓋期間：2026-08-01 至 2027-07-31
- Flowday schema：1
- Flowday 資料版本：`stust-115-v1`
- 匯入日期：2026-07-25

PDF 可直接擷取文字，本次沒有使用 OCR。兩頁均以文字擷取與頁面渲染交叉核對。

## 數量對照

| 項目 | 數量 | 說明 |
|---|---:|---|
| PDF 有日期的印刷項目 | 75 | 逐月表格內出現的日期項目 |
| 跨月重複印刷 | 6 | 同一區間在相鄰月份重複出現 |
| 去重後來源項目 | 69 | 依日期、原文與來源位置核對 |
| 正式 JSON 事件 | 72 | 3 個來源項目各拆成 2 個獨立事件 |
| 無日期待確認註記 | 2 | 同一原住民族祭儀註記在兩頁各出現一次 |
| 非事件來源說明 | 1 | 政府辦公日曆更新說明 |

75 個印刷項目減去 6 個跨月重複後為 69 個來源項目；其中 3 個來源項目包含兩個不連續日期或不同操作，拆分後得到 72 個正式事件。

## 跨月重複項目

以下 6 筆重複印刷只匯入一次：

1. 2026-08-27 至 2026-09-01 第一學期第一階段選課。
2. 2026-10-30 至 2026-11-01 在職專班期中考試。
3. 2026-10-30 至 2026-11-16 期中預警作業。
4. 2026-12-18、2027-01-02 至 2027-01-03 在職專班期末考試原文。
5. 2027-02-26 至 2027-03-01 第二學期加退選。
6. 2027-04-16 至 2027-05-03 期中預警作業。

## 拆分來源項目

| PDF | 來源位置 | 原文 | 正式事件 |
|---|---|---|---|
| 第 1 頁 | `p1-2026-12-r3` | `12/18, 1/2~3 期末考試(在職專班)` | 兩個不連續日期事件 |
| 第 2 頁 | `p2-2027-02-r6` | `26 就學貸款資料繳交、學雜費減免申請截止日` | 兩個獨立申請截止事件 |
| 第 2 頁 | `p2-2027-04-r7` | `24~25 四技二專統測、EMBA 及在職專班停課(6/26~27 補課)` | 統測停課與 6 月補課事件 |

每個正式事件均保留 `sourcePage`、`sourcePosition`、`sourceText`、`sourceFingerprint`、`sourceRevision`、`sourceUrl` 與 `sourceUpdatedAt`。

## 暫未匯入

PDF 第 1、2 頁均有以下註記：

> 原住民族歲時祭儀放假日，請至原住民族委員會網站公告之日期查詢。

官方 PDF 沒有提供固定日期，因此保留在 `sourceAudit.unresolvedSourceItems`，標記 `needsConfirmation: true`，不猜測日期、不建立正式事件。

以下來源維護說明不是日期事件，保留在 `sourceAudit.nonEventSourceNotes`：

> 本行事曆依教育部正式來函之「政府行政機關辦公日曆表」及有關放假之規定隨即更新於教務處網頁。

## Audience 稽核

正式事件可以同時屬於多個 audience，因此下列合計會大於 72：

| Audience | 事件數 |
|---|---:|
| `all` | 50 |
| `daytime-undergraduate` | 9 |
| `continuing-education` | 17 |
| `graduate` | 9 |
| `emba` | 4 |
| `graduating-student` | 2 |

所有來源事件都保留；App 預設只顯示 `all` 與 `daytime-undergraduate`，使用者可在設定開啟其他學制。

## Category 稽核

| Category | 事件數 |
|---|---:|
| `course-selection` | 6 |
| `registration` | 2 |
| `class-start` | 4 |
| `add-drop` | 2 |
| `application-deadline` | 17 |
| `examination` | 11 |
| `holiday` | 19 |
| `school-event` | 6 |
| `graduation` | 1 |
| `semester` | 4 |
| `other` | 0 |

## ICS 日期稽核

- 單日：2026-08-01 第一學期開始，輸出 `DTSTART;VALUE=DATE:20260801`、`DTEND;VALUE=DATE:20260802`。
- 跨月：2026-08-27 至 2026-09-01 第一階段選課，輸出 `DTSTART;VALUE=DATE:20260827`、`DTEND;VALUE=DATE:20260902`。
- 跨年：2026-12-31 至 2027-01-02 的測試事件，輸出 `DTSTART;VALUE=DATE:20261231`、`DTEND;VALUE=DATE:20270103`。

全天事件的 `DTEND` 依 iCalendar 規範使用結束日次日；測試同時檢查單日、跨月與跨年不多一天也不少一天。

## 資料安全

官方事件保存在 `data/school-calendars/stust-115.json`。`flowday.school-calendar.v1` 只保存使用者狀態、提醒覆寫、snooze、提醒去重與最小來源差異欄位，不保存事件說明或 PDF 原文。標記已處理、隱藏與關閉提醒不會修改或刪除官方事件。
