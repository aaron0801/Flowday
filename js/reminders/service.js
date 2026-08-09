import {
  buildReminderOccurrences,
  groupDueReminders,
  normalizeQuietHours,
  normalizeReminderRule,
  reminderCapability,
  reminderState,
} from "./domain.js";

function assertRepository(repository) {
  if (!repository?.accountId || !repository?.list || !repository?.get || !repository?.mutateBatch) {
    throw new TypeError("提醒服務需要已初始化的 Flowday repository");
  }
}

function asDate(value, label = "時間") {
  const date = value instanceof Date ? new Date(value.getTime()) : new Date(value);
  if (Number.isNaN(date.getTime())) throw new TypeError(`${label}無效`);
  return date;
}

function entityForOccurrence(occurrence, existing, { id, accountId }) {
  return {
    ...(existing ?? {}),
    id: existing?.id ?? id,
    user_id: accountId,
    fingerprint: occurrence.fingerprint,
    notification_type: occurrence.notificationType,
    title: occurrence.title,
    body: occurrence.body,
    scheduled_for: occurrence.scheduledFor,
    shown_at: null,
    read_at: null,
    acknowledged_at: null,
    snoozed_until: null,
    dismissed_at: null,
    entity_type: occurrence.entityType,
    entity_id: occurrence.entityId,
    deleted_at: null,
  };
}

function mutation(repository, entityType, entity, operation = "upsert") {
  const existing = repository.get(entityType, entity.id, { includeDeleted: true });
  return {
    entityType,
    entity,
    operation,
    baseRevision: Number(existing?.revision) || 0,
  };
}

function activeSchedule(row) {
  return row?.snoozed_until || row?.scheduled_for || null;
}

export function createReminderService(repository, {
  now = () => new Date(),
  generateId = () => crypto.randomUUID(),
} = {}) {
  assertRepository(repository);

  function listInbox(options = {}) {
    return repository.list("notification_inbox", options);
  }

  function listRules() {
    return repository.list("notification_rules");
  }

  function ruleFor(kind) {
    const stored = listRules().find((row) => row.rule_type === kind);
    return normalizeReminderRule({
      kind,
      enabled: stored?.enabled,
      offsetsMinutes: stored?.offsets,
      quietHours: stored?.quiet_hours,
    });
  }

  async function saveRule(input) {
    const normalized = normalizeReminderRule(input);
    const existing = listRules().find((row) => row.rule_type === normalized.kind);
    const entity = {
      ...(existing ?? {}),
      id: existing?.id ?? generateId(),
      user_id: repository.accountId,
      rule_type: normalized.kind,
      enabled: normalized.enabled,
      offsets: [...normalized.offsetsMinutes],
      quiet_hours: { ...normalized.quietHours },
      deleted_at: null,
    };
    const same = existing
      && existing.enabled === entity.enabled
      && JSON.stringify(existing.offsets ?? []) === JSON.stringify(entity.offsets)
      && JSON.stringify(normalizeQuietHours(existing.quiet_hours))
        === JSON.stringify(normalizeQuietHours(entity.quiet_hours));
    if (same) return Object.freeze({ ok: true, duplicate: true, entity: existing });
    const [saved] = await repository.mutateBatch([
      mutation(repository, "notification_rules", entity),
    ]);
    return Object.freeze({ ok: true, duplicate: false, entity: saved });
  }

  async function schedule(input, {
    replaceFuture = true,
    reference = now(),
  } = {}) {
    const clock = asDate(reference, "排程參考時間");
    const rule = ruleFor(input.kind);
    const occurrences = buildReminderOccurrences({
      ...input,
      enabled: input.enabled ?? rule.enabled,
      offsetsMinutes: input.offsetsMinutes ?? input.offsets ?? rule.offsetsMinutes,
    }, {
      quietHours: input.quietHours ?? rule.quietHours,
    });
    const desired = new Set(occurrences.map((item) => item.fingerprint));
    const allRows = listInbox({ includeDeleted: true });
    const related = allRows.filter((row) => (
      row.entity_type === input.entityType
      && row.entity_id === input.entityId
      && row.notification_type === `${input.kind}-reminder`
    ));
    const operations = [];

    if (replaceFuture) {
      related.forEach((row) => {
        const scheduled = activeSchedule(row);
        if (row.deleted_at || row.dismissed_at || desired.has(row.fingerprint)) return;
        if (!scheduled || Date.parse(scheduled) <= clock.getTime()) return;
        operations.push(mutation(repository, "notification_inbox", {
          ...row,
          dismissed_at: clock.toISOString(),
          read_at: row.read_at ?? clock.toISOString(),
        }));
      });
    }

    occurrences.forEach((item) => {
      const existing = allRows.find((row) => row.fingerprint === item.fingerprint);
      // 同一 fingerprint 曾經顯示、確認或關閉時都不可在背景被悄悄復活。
      // 延期會產生新的目標時間與 fingerprint，因此仍能建立新排程。
      if (existing && !existing.deleted_at) return;
      operations.push(mutation(repository, "notification_inbox", entityForOccurrence(item, existing, {
        id: generateId(),
        accountId: repository.accountId,
      })));
    });

    const entities = operations.length ? await repository.mutateBatch(operations) : [];
    return Object.freeze({
      ok: true,
      duplicate: operations.length === 0,
      occurrences,
      entities: Object.freeze(entities),
    });
  }

  async function completeEntity(entityType, entityId, {
    reference = now(),
  } = {}) {
    const clock = asDate(reference);
    const operations = listInbox().filter((row) => {
      if (row.entity_type !== entityType || row.entity_id !== entityId || row.dismissed_at) return false;
      const scheduled = activeSchedule(row);
      return scheduled && Date.parse(scheduled) > clock.getTime();
    }).map((row) => mutation(repository, "notification_inbox", {
      ...row,
      dismissed_at: clock.toISOString(),
      read_at: row.read_at ?? clock.toISOString(),
    }));
    const entities = operations.length ? await repository.mutateBatch(operations) : [];
    return Object.freeze({ ok: true, cancelledCount: entities.length, entities: Object.freeze(entities) });
  }

  function dueGroups({ reference = now() } = {}) {
    return groupDueReminders(listInbox(), { reference });
  }

  async function markShown(groupOrIds, { reference = now() } = {}) {
    const clock = asDate(reference);
    const ids = Array.isArray(groupOrIds)
      ? groupOrIds
      : (groupOrIds?.items ?? []).map((row) => row.id);
    const operations = [...new Set(ids)].map((id) => repository.get("notification_inbox", id))
      .filter((row) => row && !row.dismissed_at && !row.acknowledged_at)
      .map((row) => mutation(repository, "notification_inbox", {
        ...row,
        shown_at: clock.toISOString(),
        snoozed_until: null,
      }));
    const entities = operations.length ? await repository.mutateBatch(operations) : [];
    return Object.freeze({ ok: true, shownCount: entities.length, entities: Object.freeze(entities) });
  }

  async function acknowledge(id, { reference = now() } = {}) {
    const row = repository.get("notification_inbox", id);
    if (!row) return Object.freeze({ ok: false, reason: "not-found" });
    const clock = asDate(reference);
    const [entity] = await repository.mutateBatch([
      mutation(repository, "notification_inbox", {
        ...row,
        acknowledged_at: clock.toISOString(),
        read_at: clock.toISOString(),
        snoozed_until: null,
      }),
    ]);
    return Object.freeze({ ok: true, entity });
  }

  async function snooze(id, until) {
    const row = repository.get("notification_inbox", id);
    if (!row) return Object.freeze({ ok: false, reason: "not-found" });
    const target = asDate(until, "稍後提醒時間");
    const clock = asDate(now());
    if (target.getTime() <= clock.getTime()) throw new RangeError("稍後提醒時間必須晚於目前時間");
    const [entity] = await repository.mutateBatch([
      mutation(repository, "notification_inbox", {
        ...row,
        shown_at: null,
        acknowledged_at: null,
        snoozed_until: target.toISOString(),
        dismissed_at: null,
      }),
    ]);
    return Object.freeze({ ok: true, state: reminderState(entity, clock), entity });
  }

  async function dismiss(id, { reference = now() } = {}) {
    const row = repository.get("notification_inbox", id);
    if (!row) return Object.freeze({ ok: false, reason: "not-found" });
    const clock = asDate(reference);
    const [entity] = await repository.mutateBatch([
      mutation(repository, "notification_inbox", {
        ...row,
        dismissed_at: clock.toISOString(),
        read_at: row.read_at ?? clock.toISOString(),
        snoozed_until: null,
      }),
    ]);
    return Object.freeze({ ok: true, entity });
  }

  return Object.freeze({
    capability: reminderCapability,
    listInbox,
    listRules,
    ruleFor,
    saveRule,
    schedule,
    postpone: schedule,
    completeEntity,
    dueGroups,
    markShown,
    acknowledge,
    snooze,
    dismiss,
  });
}
