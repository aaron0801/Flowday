import { icon } from "../components/icons.js";
import { backHeader } from "../components/ui.js";
import { flowdayRuntime } from "../platform/runtime.js";
import { navigate } from "../router.js";
import { formatLocalDate, getDayDistance } from "../utils/date.js";
import { html, raw, setHTML } from "../utils/dom.js";

const STATUS_LABELS = Object.freeze({
  inbox: "待整理",
  "not-started": "未開始",
  planned: "已規劃",
  "in-progress": "準備中",
  waiting: "等待中",
  completed: "已完成",
  cancelled: "已取消",
});

let listMode = "upcoming";

function examDate(exam) {
  return String(exam?.start_date ?? "").slice(0, 10);
}

function dateLabel(exam, reference = new Date()) {
  const date = examDate(exam);
  if (!date) return "未設定日期";
  const distance = getDayDistance(date, reference);
  const prefix = distance === 0
    ? "今天"
    : distance === 1
      ? "明天"
      : distance < 0
        ? `已過 ${Math.abs(distance)} 天`
        : `${distance} 天後`;
  return `${prefix}・${formatLocalDate(date)}${exam.start_time ? ` ${String(exam.start_time).slice(0, 5)}` : ""}`;
}

export function examsViewModel(snapshot = {}, {
  mode = "upcoming",
  reference = new Date(),
} = {}) {
  const courses = new Map((snapshot.courses ?? [])
    .filter((course) => !course.deleted_at)
    .map((course) => [course.id, course]));
  const all = (snapshot.things ?? [])
    .filter((thing) => thing?.type === "exam" && !thing.deleted_at);
  const upcoming = all
    .filter((exam) => !["completed", "cancelled", "archived"].includes(exam.status))
    .sort((left, right) => (examDate(left) || "9999-12-31").localeCompare(
      examDate(right) || "9999-12-31",
    ) || String(left.start_time ?? "").localeCompare(String(right.start_time ?? ""))
      || String(left.title).localeCompare(String(right.title), "zh-Hant"));
  const completed = all
    .filter((exam) => exam.status === "completed")
    .sort((left, right) => String(right.completed_at ?? "").localeCompare(
      String(left.completed_at ?? ""),
    ) || String(left.title).localeCompare(String(right.title), "zh-Hant"));
  const items = mode === "completed" ? completed : upcoming;
  return Object.freeze({
    mode,
    reference,
    items: Object.freeze(items),
    upcomingCount: upcoming.length,
    completedCount: completed.length,
    courses,
  });
}

export function examsViewMarkup(model) {
  return html`
    <div class="page exams-page">
      ${backHeader(
        "考試",
        "/more",
        raw(html`
          <a class="icon-button" href="#/exams/new" aria-label="新增考試">
            ${raw(icon("plus"))}
          </a>
        `),
      )}
      <p class="page-context-count">${model.upcomingCount} 場待準備</p>
      <div class="segmented exam-mode-control" role="group" aria-label="考試顯示範圍">
        <label>
          <input type="radio" name="exam-mode" value="upcoming" ${model.mode === "upcoming" ? raw("checked") : ""} />
          即將到來 ${model.upcomingCount}
        </label>
        <label>
          <input type="radio" name="exam-mode" value="completed" ${model.mode === "completed" ? raw("checked") : ""} />
          已完成 ${model.completedCount}
        </label>
      </div>
      ${model.items.length
        ? raw(html`
            <div class="exam-list">
              ${model.items.map((exam) => {
                const course = model.courses.get(exam.course_id);
                return raw(html`
                  <a
                    class="exam-card"
                    href="#/exams/${exam.id}"
                    aria-label="${course?.name ?? "未分類課程"}，${exam.title}，${dateLabel(exam, model.reference)}，${STATUS_LABELS[exam.status] ?? exam.status}"
                  >
                    <span class="exam-card-main">
                      <small>${course?.name ?? "未分類課程"}</small>
                      <strong>${exam.title}</strong>
                      <span>${dateLabel(exam, model.reference)}</span>
                    </span>
                    <span class="exam-card-status">${STATUS_LABELS[exam.status] ?? exam.status}</span>
                  </a>
                `);
              })}
            </div>
          `)
        : raw(html`
            <div class="agenda-inline-empty exam-inline-empty">
              <span class="agenda-inline-empty-icon" aria-hidden="true">${raw(icon("calendar"))}</span>
              <span>
                <strong>${model.mode === "completed" ? "還沒有已完成的考試" : "尚未安排考試"}</strong>
                <small>${model.mode === "completed" ? "完成的考試會保留在這裡。" : "有考試時，可從右上角新增或由收件匣整理。"}</small>
              </span>
            </div>
          `)}
    </div>
  `;
}

export function renderExams(root) {
  const paint = () => {
    const snapshot = flowdayRuntime()?.repository?.snapshot?.() ?? {};
    const model = examsViewModel(snapshot, { mode: listMode });
    setHTML(root, examsViewMarkup(model));
    root.querySelectorAll('input[name="exam-mode"]').forEach((control) => {
      control.addEventListener("change", () => {
        listMode = control.value === "completed" ? "completed" : "upcoming";
        paint();
      });
    });
    root.querySelectorAll("[href^='#/exams/']").forEach((link) => {
      link.addEventListener("click", (event) => {
        event.preventDefault();
        navigate(link.getAttribute("href").slice(1));
      });
    });
  };
  paint();
}
