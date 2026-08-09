import { showToast } from "../components/feedback.js";
import { backHeader } from "../components/ui.js";
import { runOperation, withPendingButton } from "../diagnostics/operations.js";
import {
  createBackup,
  importBackup,
  inspectBackup,
  restoreBeforeImport,
} from "../data/backup.js";
import {
  buildFlowdayCsv,
  buildFlowdayIcs,
  buildReadableSemesterSummary,
  flowdayIcsEventCount,
} from "../data/export-formats.js";
import { flowdayRuntime, hydrateLegacyStateFromRuntime } from "../platform/runtime.js";
import { navigate } from "../router.js";
import { closeSheet, openConfirm, openSheet } from "../modals/sheet.js";
import { html, qs, raw, setHTML } from "../utils/dom.js";

function downloadJson(value, filename) {
  const blob = new Blob([JSON.stringify(value, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function downloadText(value, filename, type = "text/plain;charset=utf-8") {
  const blob = new Blob([value], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function formatTimestamp(value) {
  if (!value) return "尚未完成";
  return new Date(value).toLocaleString("zh-TW");
}

async function exportBackup() {
  const runtime = flowdayRuntime();
  const backup = await createBackup(runtime.repository);
  await runtime.local.putMetadata("lastBackup", {
    at: backup.exportedAt,
    checksum: backup.checksum,
  });
  downloadJson(backup, `flowday-backup-${backup.exportedAt.slice(0, 10)}.json`);
  showToast("完整性校驗碼已寫入備份；OAuth Session 不在檔案中");
}

function openImportPreview(root, inspection) {
  const summary = inspection.summary;
  const sheet = openSheet({
    title: "匯入備份預覽",
    body: html`
      <div class="stack">
        <div class="settings-group">
          <div class="settings-row"><span>備份版本</span><strong>${summary.version}</strong></div>
          <div class="settings-row"><span>備份日期</span><span>${formatTimestamp(summary.exportedAt)}</span></div>
          <div class="settings-row"><span>課程</span><span>${summary.courses} 門</span></div>
          <div class="settings-row"><span>作業</span><span>${summary.assignments} 份</span></div>
          <div class="settings-row"><span>作業項目</span><span>${summary.assignmentBlocks} 項</span></div>
          <div class="settings-row"><span>校驗</span><strong>${inspection.valid ? "通過" : "失敗"}</strong></div>
        </div>
        ${inspection.incompatibleFields.length
          ? raw(html`<p class="field-error">不相容欄位：${inspection.incompatibleFields.join("、")}</p>`)
          : ""}
        <p class="prototype-note">合併會保留較新的本機資料；覆蓋會把備份以外的目前資料移到垃圾桶，並先建立復原點。</p>
      </div>
    `,
    footer: html`
      <button class="button secondary" type="button" data-import-cancel>取消</button>
      <button class="button secondary" type="button" data-import-merge ${inspection.valid ? "" : raw("disabled")}>合併匯入</button>
      <button class="button primary" type="button" data-import-replace ${inspection.valid ? "" : raw("disabled")}>覆蓋匯入</button>
    `,
  });
  qs("[data-import-cancel]", sheet.parentElement).addEventListener("click", () => closeSheet());
  const run = async (mode, button) => {
    const result = await withPendingButton(button, "匯入中…", () => runOperation({
      key: `backup:import:${mode}`,
      label: mode === "merge" ? "合併匯入備份" : "覆蓋匯入備份",
      location: "設定 → 資料與備份 → 匯入預覽",
      blockedAction: mode === "merge" ? "合併備份資料" : "覆蓋匯入備份",
      reason: "備份匯入期間發生中斷或資料不相容",
      recommendation: "匯入前的復原點與原本資料仍保留；請檢查備份後重試。",
      severity: mode === "replace" ? "嚴重" : "錯誤",
      routeSensitive: false,
      timeoutMs: 30_000,
      execute: async () => {
        await importBackup(flowdayRuntime().repository, inspection, { mode });
        await hydrateLegacyStateFromRuntime();
        return true;
      },
    }));
    if (result.ok) {
      closeSheet(() => {
        showToast("備份已匯入；需要時可從資料頁復原");
        renderDataManagement(root);
      });
    } else {
      showToast("匯入未完成，原本資料仍保留");
    }
  };
  qs("[data-import-merge]", sheet.parentElement).addEventListener("click", (event) =>
    run("merge", event.currentTarget));
  qs("[data-import-replace]", sheet.parentElement).addEventListener("click", (event) =>
    run("replace", event.currentTarget));
}

async function inspectImportFile(input, root) {
  const file = input.files?.[0];
  if (!file) return;
  try {
    openImportPreview(root, await inspectBackup(await file.text()));
  } catch {
    showToast("無法讀取備份：檔案格式或校驗不正確");
  } finally {
    input.value = "";
  }
}

export async function renderDataManagement(root, { signal = null } = {}) {
  const runtime = flowdayRuntime();
  const [lastBackup, lastSync, restorePoint, trash, outbox] = await Promise.all([
    runtime.local.getMetadata("lastBackup"),
    runtime.local.getMetadata("lastSuccessfulSync"),
    runtime.local.getMetadata("lastKnownGood"),
    runtime.local.listTrash(),
    runtime.local.listOutbox(),
  ]);
  if (signal?.aborted) return;
  setHTML(root, html`
    <div class="page settings-subpage data-management-page">
      ${backHeader("資料、備份與垃圾桶", "/settings")}
      <section class="page-section">
        <div class="section-heading"><h2>備份</h2></div>
        <div class="settings-group">
          <button class="settings-action" type="button" data-export-backup>
            <span>匯出完整 JSON 備份</span><span>›</span>
          </button>
          <button class="settings-action" type="button" data-import-backup>
            <span>匯入備份</span><span>›</span>
          </button>
          <button class="settings-action" type="button" data-export-csv>
            <span>匯出 CSV</span><span>›</span>
          </button>
          <button class="settings-action" type="button" data-export-summary>
            <span>匯出可讀學期摘要</span><span>›</span>
          </button>
          <button class="settings-action" type="button" data-export-ics>
            <span>匯出有日期項目（ICS）</span><span>›</span>
          </button>
          <input class="sr-only" type="file" accept="application/json,.json" data-import-file />
          <div class="settings-row"><span>最近備份</span><span>${formatTimestamp(lastBackup?.at)}</span></div>
          <div class="settings-row"><span>最近成功同步</span><span>${formatTimestamp(lastSync?.at)}</span></div>
          <div class="settings-row"><span>本機待同步</span><strong>${outbox.filter((item) => item.status !== "conflict").length} 項</strong></div>
        </div>
      </section>
      <section class="page-section">
        <div class="section-heading"><h2>資料管理</h2></div>
        <div class="settings-group">
          <a class="settings-action" href="#/settings/trash">
            <span>垃圾桶</span><span>${trash.length} 項&nbsp;›</span>
          </a>
          <button class="settings-action" type="button" data-restore-import ${restorePoint ? "" : raw("disabled")}>
            <span>復原最近匯入</span><span>${restorePoint ? "可用" : "沒有復原點"}</span>
          </button>
          <a class="settings-action" href="#/settings/account">
            <span>刪除雲端或本機帳號資料</span><span>›</span>
          </a>
        </div>
      </section>
      <p class="diagnostics-privacy-note">備份不包含 Google Token、Supabase Session、Publishable Key、密碼或裝置憑證。</p>
    </div>
  `);
  qs("[data-export-backup]", root).addEventListener("click", (event) =>
    withPendingButton(event.currentTarget, "準備備份…", async () => {
      const result = await runOperation({
        key: "backup:export",
        label: "匯出備份",
        location: "設定 → 資料、備份與垃圾桶",
        blockedAction: "建立完整 JSON 備份",
        reason: "備份檔案目前無法建立或下載",
        recommendation: "資料仍保存在這台裝置；請確認瀏覽器允許下載後重試。",
        routeSensitive: false,
        execute: exportBackup,
      });
      if (!result.ok) showToast("備份尚未匯出，本機資料未受影響");
    }));
  qs("[data-export-csv]", root).addEventListener("click", () => {
    const date = new Date().toISOString().slice(0, 10);
    downloadText(
      buildFlowdayCsv(runtime.repository.snapshot()),
      `flowday-data-${date}.csv`,
      "text/csv;charset=utf-8",
    );
    showToast("CSV 已匯出；不包含 OAuth Session 或登入憑證");
  });
  qs("[data-export-summary]", root).addEventListener("click", () => {
    const date = new Date().toISOString().slice(0, 10);
    downloadText(
      buildReadableSemesterSummary(runtime.repository.snapshot()),
      `flowday-semester-summary-${date}.txt`,
    );
    showToast("可讀學期摘要已匯出");
  });
  qs("[data-export-ics]", root).addEventListener("click", () => {
    const snapshot = runtime.repository.snapshot();
    const count = flowdayIcsEventCount(snapshot);
    if (!count) {
      showToast("目前沒有可匯出的日期項目");
      return;
    }
    const date = new Date().toISOString().slice(0, 10);
    downloadText(
      buildFlowdayIcs(snapshot),
      `flowday-calendar-${date}.ics`,
      "text/calendar;charset=utf-8",
    );
    showToast(`已匯出 ${count} 項；再次匯入行事曆前請先確認是否重複`);
  });
  const file = qs("[data-import-file]", root);
  qs("[data-import-backup]", root).addEventListener("click", () => file.click());
  file.addEventListener("change", () => inspectImportFile(file, root));
  qs("[data-restore-import]", root)?.addEventListener("click", () => openConfirm({
    title: "復原最近一次匯入前的資料？",
    message: "Flowday 會建立同步操作，不會直接清除雲端歷史。",
    confirmLabel: "復原",
    onConfirm: async () => {
      const result = await runOperation({
        key: "backup:restore-before-import",
        label: "復原匯入前資料",
        location: "設定 → 資料、備份與垃圾桶",
        blockedAction: "復原最近匯入前的資料",
        reason: "復原點目前無法完整套用",
        recommendation: "目前資料與復原點都仍保留；請稍後再試，勿重複匯入。",
        severity: "嚴重",
        routeSensitive: false,
        timeoutMs: 30_000,
        execute: async () => {
          await restoreBeforeImport(runtime.repository);
          await hydrateLegacyStateFromRuntime();
          return true;
        },
      });
      if (result.ok) showToast("已復原匯入前資料");
      await renderDataManagement(root);
    },
  }));
}
