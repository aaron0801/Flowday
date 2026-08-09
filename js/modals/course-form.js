import { showToast } from "../components/feedback.js";
import { reportFormValidation, validateCourseValues } from "../diagnostics/validation.js";
import { createCourse, updateCourse } from "../data/durable-actions.js";
import { runOperation, withPendingButton } from "../diagnostics/operations.js";
import { getCourse, getState } from "../state.js";
import { html, qs, qsa, raw } from "../utils/dom.js";
import { closeSheet, openSheet } from "./sheet.js";
import {
  normalizeCourseResourceLinks,
  normalizeCourseResourceUrl,
} from "../courses/course-resources.js";

function courseLinkRowMarkup(link = {}) {
  const kind = ["platform", "cloud", "meeting", "reference", "other"].includes(link.kind)
    ? link.kind
    : "other";
  return raw(html`
    <div class="course-link-editor-row" data-course-link-row data-link-id="${link.id ?? ""}">
      <select name="courseLinkKind" aria-label="連結類型">
        <option value="platform" ${kind === "platform" ? raw("selected") : ""}>課程平台</option>
        <option value="cloud" ${kind === "cloud" ? raw("selected") : ""}>共用雲端</option>
        <option value="meeting" ${kind === "meeting" ? raw("selected") : ""}>線上會議</option>
        <option value="reference" ${kind === "reference" ? raw("selected") : ""}>參考資料</option>
        <option value="other" ${kind === "other" ? raw("selected") : ""}>其他</option>
      </select>
      <input name="courseLinkLabel" value="${link.label ?? ""}" maxlength="80" placeholder="連結名稱" aria-label="連結名稱" />
      <input name="courseLinkUrl" value="${link.url ?? ""}" inputmode="url" autocapitalize="off" autocomplete="url" placeholder="https://…" aria-label="連結網址" />
      <button class="list-delete-button" type="button" data-course-link-remove aria-label="移除這個常用連結">移除</button>
    </div>
  `);
}

function collectCourseLinks(form) {
  return qsa("[data-course-link-row]", form).map((row) => ({
    id: row.dataset.linkId || undefined,
    kind: qs("[name='courseLinkKind']", row)?.value ?? "other",
    label: qs("[name='courseLinkLabel']", row)?.value ?? "",
    url: qs("[name='courseLinkUrl']", row)?.value ?? "",
  }));
}

export function openCourseForm({ courseId = null, onSaved = null } = {}) {
  const course = courseId ? getCourse(courseId) : null;
  const colors = ["blue", "green", "purple", "orange", "pink", "cyan", "yellow", "gray"];
  const body = html`
    <form id="course-form" class="form-grid" novalidate>
      <div class="field" data-field="name">
        <label for="course-name">課程名稱</label>
        <input id="course-name" name="name" value="${course?.name ?? ""}" autocomplete="off" autofocus required />
        <span class="field-error" data-error="name"></span>
      </div>
      <div class="field" data-field="teacher">
        <label for="course-teacher">老師</label>
        <input id="course-teacher" name="teacher" value="${course?.teacher ?? ""}" autocomplete="off" placeholder="例如：林老師" />
        <span class="field-error" data-error="teacher"></span>
      </div>
      <div class="field" data-field="room">
        <label for="course-room">教室</label>
        <input id="course-room" name="room" value="${course?.room ?? ""}" autocomplete="off" placeholder="例如：T0101" maxlength="120" />
        <span class="field-error" data-error="room"></span>
      </div>
      <fieldset class="field color-field">
        <legend class="field-label">識別色</legend>
        <div class="color-options">
          ${colors.map((color) => raw(html`
            <label class="color-option" style="--course-color: var(--course-${color})">
              <input type="radio" name="color" value="${color}" ${color === (course?.color ?? "blue") ? raw("checked") : ""} />
              <span aria-hidden="true"></span>
              <span class="sr-only">${color}</span>
            </label>
          `))}
        </div>
      </fieldset>
      <details class="editor-section course-resource-editor">
        <summary>
          <span>課程連結與備註</span>
          <span class="editor-section-count">${(course?.commonLinks?.length ?? 0) + (course?.platformUrl ? 1 : 0)} 個連結</span>
          <span aria-hidden="true">›</span>
        </summary>
        <div class="editor-section-body">
          <div class="field" data-field="platformName">
            <label for="course-platform-name">主要課程平台</label>
            <input id="course-platform-name" name="platformName" value="${course?.platformName ?? ""}" maxlength="80" placeholder="例如：Moodle" autocomplete="off" />
          </div>
          <div class="field" data-field="platformUrl">
            <label for="course-platform-url">平台網址</label>
            <input id="course-platform-url" name="platformUrl" value="${course?.platformUrl ?? ""}" inputmode="url" autocapitalize="off" autocomplete="url" placeholder="https://…" />
            <span class="field-error" data-error="platformUrl"></span>
          </div>
          <div class="field">
            <span class="field-label">常用連結</span>
            <div class="course-link-editor-list" data-course-link-list>
              ${(course?.commonLinks ?? []).map((link) => courseLinkRowMarkup(link))}
            </div>
            <button class="button ghost list-add-button" type="button" data-course-link-add>＋ 新增常用連結</button>
            <span class="field-error" data-course-links-error></span>
          </div>
          <div class="field" data-field="notes">
            <label for="course-notes">課程備註</label>
            <textarea id="course-notes" name="notes" rows="4" maxlength="5000" placeholder="不需每堂提醒，但希望保留的課程資訊">${course?.notes ?? ""}</textarea>
          </div>
        </div>
      </details>
    </form>
  `;
  const footer = html`
    <button class="button secondary" type="button" data-course-cancel>取消</button>
    <button class="button primary" type="submit" form="course-form">${course ? "儲存" : "新增課程"}</button>
  `;
  const sheet = openSheet({ title: course ? "編輯課程" : "新增課程", body, footer });
  const form = qs("#course-form", sheet);
  const submit = qs("[type='submit']", sheet.parentElement);
  let submitting = false;

  const linkList = qs("[data-course-link-list]", form);
  const bindLinkRemove = (row) => {
    qs("[data-course-link-remove]", row)?.addEventListener("click", () => row.remove());
  };
  qsa("[data-course-link-row]", form).forEach(bindLinkRemove);
  qs("[data-course-link-add]", form)?.addEventListener("click", () => {
    if (qsa("[data-course-link-row]", form).length >= 12) {
      qs("[data-course-links-error]", form).textContent = "每門課最多 12 個常用連結";
      return;
    }
    const template = document.createElement("template");
    template.innerHTML = courseLinkRowMarkup().__safeHTML;
    const row = template.content.firstElementChild;
    linkList.append(row);
    bindLinkRemove(row);
    qs("[name='courseLinkLabel']", row)?.focus();
  });

  qs("[data-course-cancel]", sheet.parentElement).addEventListener("click", () => closeSheet());
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (submitting) return;
    qsa("[data-error]", form).forEach((element) => {
      element.textContent = "";
    });
    const values = Object.fromEntries(new FormData(form).entries());
    const rawLinks = collectCourseLinks(form);
    const invalidLink = rawLinks.find((link) => (
      (link.label.trim() || link.url.trim())
      && !normalizeCourseResourceUrl(link.url)
    ));
    const platformUrl = String(values.platformUrl ?? "").trim();
    const linksError = qs("[data-course-links-error]", form);
    linksError.textContent = "";
    if (invalidLink) {
      linksError.textContent = "每個常用連結都需要完整的 HTTPS 或 HTTP 網址";
      const invalidRow = qsa("[data-course-link-row]", form).find((row) => (
        qs("[name='courseLinkUrl']", row)?.value === invalidLink.url
      ));
      qs("[name='courseLinkUrl']", invalidRow)?.focus();
      return;
    }
    if (platformUrl && !normalizeCourseResourceUrl(platformUrl)) {
      qs("[data-error='platformUrl']", form).textContent = "請輸入完整的 HTTPS 或 HTTP 網址";
      qs("[name='platformUrl']", form).focus();
      return;
    }
    const validation = validateCourseValues(values, getState().courses, course?.id);
    if (!validation.valid) {
      Object.entries(validation.errors).forEach(([name, message]) => {
        qs(`[data-field='${name}']`, form)?.classList.add("has-error");
        const error = qs(`[data-error='${name}']`, form);
        if (error) error.textContent = message;
      });
      qs(`[name='${Object.keys(validation.errors)[0]}']`, form)?.focus();
      reportFormValidation({
        result: validation,
        title: course ? "課程編輯頁無法儲存" : "新增課程無法建立",
        location: course ? `課程 → ${course.name} → 編輯` : "課程 → 新增課程",
        blockedAction: course ? "儲存課程修改" : "建立課程",
      });
      return;
    }
    const normalized = {
      ...values,
      name: values.name.trim(),
      teacher: values.teacher.trim() || "尚未設定老師",
      room: String(values.room ?? "").trim(),
      platformName: String(values.platformName ?? "").trim(),
      platformUrl: normalizeCourseResourceUrl(platformUrl),
      commonLinks: normalizeCourseResourceLinks(rawLinks),
      notes: String(values.notes ?? "").trim(),
    };
    submitting = true;
    let id = course?.id ?? null;
    const result = await withPendingButton(
      submit,
      course ? "儲存中…" : "建立中…",
      () => runOperation({
        key: course ? `course:update:${course.id}` : "course:create",
        label: course ? "儲存課程" : "新增課程",
        location: course ? `課程 → ${course.name} → 編輯` : "課程 → 新增課程",
        blockedAction: course ? "儲存課程修改" : "建立課程",
        reason: "課程資料目前無法安全寫入本機資料庫",
        recommendation: "輸入內容仍保留在表單中；請稍後重試。",
        execute: async () => {
          if (course) return updateCourse(course.id, normalized);
          id = await createCourse(normalized);
          return Boolean(id);
        },
      }),
    );
    const saved = result.ok && Boolean(result.value);
    if (!saved) {
      submitting = false;
      showToast("課程無法儲存，輸入內容已保留");
      return;
    }
    closeSheet(() => {
      showToast(course ? "課程已更新" : "課程已新增");
      onSaved?.(id);
    });
  });
}
