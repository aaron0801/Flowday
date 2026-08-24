import { SCHOOL_CALENDAR_STORAGE_KEY } from "../school-calendar/constants.js";
import { preferencesStorageKey } from "../utils/preferences.js";
import { sha256, stableJson } from "./checksum.js";

export const LEGACY_DATA_VERSION = "flowday-v0.2.1";
export const LEGACY_FINGERPRINT_VERSION = 2;
export const LEGACY_KEYS = Object.freeze([
  preferencesStorageKey,
  SCHOOL_CALENDAR_STORAGE_KEY,
]);

function parseStored(storage, key) {
  const raw = storage?.getItem?.(key);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return { __invalid: true, rawLength: raw.length };
  }
}

function schoolStateSummary(value) {
  const overrides = value?.eventOverrides && typeof value.eventOverrides === "object"
    ? Object.keys(value.eventOverrides).length
    : 0;
  return {
    overrideCount: overrides,
    processedCount: Object.values(value?.eventOverrides ?? {})
      .filter((item) => item?.userStatus === "handled").length,
    hiddenCount: Object.values(value?.eventOverrides ?? {})
      .filter((item) => item?.isHidden === true).length,
  };
}

export async function inspectLegacyData({
  storage = globalThis.localStorage,
} = {}) {
  const preferences = parseStored(storage, preferencesStorageKey);
  const schoolCalendar = parseStored(storage, SCHOOL_CALENDAR_STORAGE_KEY);
  const payload = {
    sourceVersion: LEGACY_DATA_VERSION,
    preferences,
    schoolCalendar,
  };
  const hasData = Boolean(preferences || schoolCalendar);
  // lastImportAt 等執行期欄位會持續變動，但不是可遷移的使用者內容。
  // Fingerprint 只包含實際會寫入帳號的欄位，避免同一份 legacy 資料
  // 因背景更新時間改變而被誤判成全新資料集。
  const migrationPayload = {
    sourceVersion: LEGACY_DATA_VERSION,
    preferences,
    schoolEventOverrides: schoolCalendar?.eventOverrides ?? null,
  };
  return {
    hasData,
    payload,
    checksum: hasData ? await sha256(stableJson(migrationPayload)) : null,
    fingerprintVersion: LEGACY_FINGERPRINT_VERSION,
    summary: {
      courseCount: 0,
      assignmentCount: 0,
      completedCount: 0,
      schoolStateCount: schoolStateSummary(schoolCalendar).overrideCount,
      preferenceCount: preferences && !preferences.__invalid
        ? Object.keys(preferences).length
        : 0,
      ...schoolStateSummary(schoolCalendar),
      sourceVersion: LEGACY_DATA_VERSION,
      note: "v0.2.1 未將課程與作業保存到裝置，因此只能遷移仍存在的偏好與校務狀態。",
    },
  };
}

const FINAL_LEGACY_DECISIONS = new Set(["merged", "empty"]);

export function needsLegacyMigrationDecision(inspection, decision) {
  if (!inspection?.hasData) return false;
  // v1 decision 沒有穩定 fingerprint，為避免升級後再次打擾已完成使用者，
  // 先視為完成；bootstrap 會將它就地升級成目前資料集的 v2 marker。
  if (
    FINAL_LEGACY_DECISIONS.has(decision?.decision)
    && decision?.fingerprintVersion == null
  ) return false;
  // v0.4 仍會更新相容用 preference key；那不是一份新的 legacy 資料集。
  // 同一帳號已完成同一來源版本後，不因 App 自己的相容寫入重跑移轉。
  // 未來只有來源版本真的不同，才需要再次取得使用者決定。
  if (
    FINAL_LEGACY_DECISIONS.has(decision?.decision)
    && decision?.sourceVersion
    && decision.sourceVersion === inspection.summary?.sourceVersion
  ) return false;
  return decision?.checksum !== inspection.checksum;
}

function schoolRows(accountId, schoolCalendar) {
  return Object.entries(schoolCalendar?.eventOverrides ?? {}).map(([fingerprint, override]) => ({
    id: crypto.randomUUID(),
    user_id: accountId,
    source_fingerprint: fingerprint,
    processed_at: override.userStatus === "handled" ? override.updatedAt || new Date().toISOString() : null,
    hidden_at: override.isHidden ? override.updatedAt || new Date().toISOString() : null,
    snoozed_until: override.snoozedUntil || null,
    reminder_override: override.reminderPreset ?? null,
    source_changed_acknowledged_at: null,
  }));
}

export async function migrateLegacyData({
  repository,
  localDatabase,
  inspection,
}) {
  if (!inspection?.hasData || !inspection.checksum) {
    return { ok: true, imported: false, reason: "no-data" };
  }
  const existing = await localDatabase.findMigrationByChecksum(inspection.checksum);
  if (existing) return { ok: true, imported: false, reason: "duplicate", journal: existing };

  const snapshot = repository.snapshot();
  await localDatabase.putMetadata("lastKnownGood", {
    createdAt: new Date().toISOString(),
    reason: "before-legacy-migration",
    snapshot,
  });

  const preferences = inspection.payload.preferences;
  const mutations = [];
  if (preferences && !preferences.__invalid) {
    mutations.push({
      entityType: "user_preferences",
      entity: {
        id: crypto.randomUUID(),
        values: preferences,
      },
    });
  }
  for (const row of schoolRows(repository.accountId, inspection.payload.schoolCalendar)) {
    mutations.push({
      entityType: "school_event_states",
      entity: row,
    });
  }
  if (mutations.length) await repository.mutateBatch(mutations);

  const journal = await localDatabase.putMigrationJournal({
    checksum: inspection.checksum,
    sourceVersion: LEGACY_DATA_VERSION,
    status: "completed",
    counts: inspection.summary,
  });
  return { ok: true, imported: true, journal };
}
