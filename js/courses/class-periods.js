// Flowday 的課表只在這裡定義節次時間，避免 View 與表單各自硬編碼。
// 時間依使用者提供的南臺科技大學課表節次欄核對；參考圖中的課程資料未匯入。
export const CLASS_PERIOD_SOURCE = Object.freeze({
  school: "南臺科技大學",
  source: "使用者提供的課表節次欄",
  verifiedAt: "2026-08-10",
});

export const CLASS_PERIODS = Object.freeze([
  Object.freeze({ number: 1, startTime: "08:10", endTime: "09:00" }),
  Object.freeze({ number: 2, startTime: "09:10", endTime: "10:00" }),
  Object.freeze({ number: 3, startTime: "10:10", endTime: "11:00" }),
  Object.freeze({ number: 4, startTime: "11:10", endTime: "12:00" }),
  Object.freeze({ number: 5, startTime: "12:50", endTime: "13:40" }),
  Object.freeze({ number: 6, startTime: "13:50", endTime: "14:40" }),
  Object.freeze({ number: 7, startTime: "14:50", endTime: "15:40" }),
  Object.freeze({ number: 8, startTime: "15:50", endTime: "16:40" }),
  Object.freeze({ number: 9, startTime: "16:50", endTime: "17:40" }),
]);

export function classPeriodsForRange(startTime, endTime) {
  const start = String(startTime ?? "").slice(0, 5);
  const end = String(endTime ?? "").slice(0, 5);
  if (!start || !end || end <= start) return Object.freeze([]);
  return Object.freeze(CLASS_PERIODS.filter((period) => (
    start < period.endTime && end > period.startTime
  )));
}

export function classPeriodLabel(period) {
  return `第 ${period.number} 節`;
}
