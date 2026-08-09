import { legacyAssignmentRowToThing } from "../domain/thing-contract.js";
import { sha256, stableJson } from "./checksum.js";

export const SCHEMA3_MIGRATION_ID = "flowday-local-schema2-to-schema3-v1";

function recoveryMetadataId(checksum) {
  return `schema3-migration:last-known-good:${checksum}`;
}

function cloneWithoutLocalFields(row) {
  return Object.fromEntries(
    Object.entries(row ?? {})
      .filter(([key]) => !key.startsWith("_"))
      .map(([key, value]) => [key, structuredClone(value)]),
  );
}

function canonicalBlockType(blockType) {
  return blockType === "grading-criterion" ? "grading-criterion" : blockType;
}

function migrationMutation(entityType, entity, operation = "upsert") {
  return {
    entityType,
    entity,
    operation,
    baseRevision: 0,
  };
}

function assignmentDetailFromLegacy(row, thing) {
  const parserMetadata = row.parser_metadata && typeof row.parser_metadata === "object"
    ? row.parser_metadata
    : {};
  return {
    id: row.id,
    user_id: row.user_id,
    thing_id: row.id,
    assignment_type: parserMetadata.assignmentType ?? null,
    suggested_start_date: null,
    actual_start_date: null,
    estimated_minutes: null,
    actual_minutes: null,
    submission_platform: parserMetadata.submissionPlatform ?? null,
    submission_url: parserMetadata.submissionUrl ?? null,
    delivery_specification: null,
    filename_rule: null,
    penalty_rule: null,
    is_group_assignment: false,
    internal_due_date: null,
    internal_due_time: null,
    group_details: {},
    created_at: row.created_at ?? thing.created_at,
    updated_at: row.updated_at ?? thing.updated_at,
    revision: Math.max(0, Number(row.revision) || 0),
    deleted_at: row.deleted_at ?? null,
    client_mutation_id: crypto.randomUUID(),
    last_modified_device_id: row.last_modified_device_id ?? null,
  };
}

function itemBlockFromLegacy(row) {
  return {
    id: row.id,
    user_id: row.user_id,
    thing_id: row.assignment_id,
    block_type: canonicalBlockType(row.block_type),
    content: String(row.content ?? ""),
    completed: Boolean(row.completed),
    scheduled_date: row.scheduled_date ?? null,
    estimated_minutes: null,
    actual_minutes: null,
    sort_order: Number(row.sort_order) || 0,
    confidence: row.confidence ?? null,
    source_text: row.source_text ?? null,
    legacy_source_type: "assignment_blocks",
    legacy_source_id: row.id,
    created_at: row.created_at,
    updated_at: row.updated_at,
    revision: Math.max(0, Number(row.revision) || 0),
    deleted_at: row.deleted_at ?? null,
    client_mutation_id: crypto.randomUUID(),
    last_modified_device_id: row.last_modified_device_id ?? null,
  };
}

async function sourceRows(localDatabase) {
  const [
    assignments,
    assignmentBlocks,
    things,
    assignmentDetails,
    itemBlocks,
  ] = await Promise.all([
    localDatabase.listEntities("assignments", { includeDeleted: true }),
    localDatabase.listEntities("assignment_blocks", { includeDeleted: true }),
    localDatabase.listEntities("things", { includeDeleted: true }),
    localDatabase.listEntities("assignment_details", { includeDeleted: true }),
    localDatabase.listEntities("item_blocks", { includeDeleted: true }),
  ]);
  return {
    assignments,
    assignmentBlocks,
    things,
    assignmentDetails,
    itemBlocks,
  };
}

export async function inspectSchema3Migration({
  localDatabase,
  accountId,
  now = new Date().toISOString(),
} = {}) {
  if (!localDatabase) throw new TypeError("Local database is required");
  if (!accountId) throw new TypeError("Account id is required");
  const rows = await sourceRows(localDatabase);
  const existingThingIds = new Set(rows.things.map((row) => row.id));
  const existingDetailThingIds = new Set(
    rows.assignmentDetails.map((row) => row.thing_id),
  );
  const existingBlockIds = new Set(rows.itemBlocks.map((row) => row.id));
  const migratableAssignmentIds = new Set();
  const mutations = [];
  const issues = [];

  for (const row of rows.assignments) {
    if (row.user_id !== accountId) {
      issues.push({
        code: "account-mismatch",
        entityType: "assignments",
        entityId: row.id,
      });
      continue;
    }
    let thing;
    try {
      thing = legacyAssignmentRowToThing(row, { accountId, now });
    } catch (error) {
      issues.push({
        code: "invalid-assignment",
        entityType: "assignments",
        entityId: row.id,
        reason: error instanceof Error ? error.message : String(error),
      });
      continue;
    }
    thing.legacy_source_type = "assignments";
    thing.legacy_source_id = row.id;
    thing.legacy_payload = {
      next_action: row.next_action ?? "",
      progress: row.progress ?? null,
      parser_version: row.parser_version ?? null,
      parser_metadata: structuredClone(row.parser_metadata ?? {}),
    };
    thing.client_mutation_id = crypto.randomUUID();
    migratableAssignmentIds.add(row.id);

    if (!existingThingIds.has(row.id)) {
      mutations.push(migrationMutation(
        "things",
        thing,
        thing.deleted_at ? "delete" : "upsert",
      ));
    }
    if (!existingDetailThingIds.has(row.id)) {
      const detail = assignmentDetailFromLegacy(row, thing);
      mutations.push(migrationMutation(
        "assignment_details",
        detail,
        detail.deleted_at ? "delete" : "upsert",
      ));
    }
  }

  for (const row of rows.assignmentBlocks) {
    if (row.user_id !== accountId) {
      issues.push({
        code: "account-mismatch",
        entityType: "assignment_blocks",
        entityId: row.id,
      });
      continue;
    }
    if (!migratableAssignmentIds.has(row.assignment_id)) {
      issues.push({
        code: "missing-assignment",
        entityType: "assignment_blocks",
        entityId: row.id,
        assignmentId: row.assignment_id,
      });
      continue;
    }
    if (!existingBlockIds.has(row.id)) {
      const block = itemBlockFromLegacy(row);
      mutations.push(migrationMutation(
        "item_blocks",
        block,
        block.deleted_at ? "delete" : "upsert",
      ));
    }
  }

  const checksumPayload = {
    migrationId: SCHEMA3_MIGRATION_ID,
    accountId,
    assignments: rows.assignments.map(cloneWithoutLocalFields),
    assignmentBlocks: rows.assignmentBlocks.map(cloneWithoutLocalFields),
  };
  const checksum = await sha256(stableJson(checksumPayload));
  return {
    migrationId: SCHEMA3_MIGRATION_ID,
    accountId,
    checksum,
    mutations,
    issues,
    sourceCounts: {
      assignments: rows.assignments.length,
      assignmentBlocks: rows.assignmentBlocks.length,
    },
    existingCounts: {
      things: rows.things.length,
      assignmentDetails: rows.assignmentDetails.length,
      itemBlocks: rows.itemBlocks.length,
    },
    plannedCounts: mutations.reduce((counts, mutation) => ({
      ...counts,
      [mutation.entityType]: (counts[mutation.entityType] ?? 0) + 1,
    }), {}),
  };
}

export async function verifySchema3Migration({
  localDatabase,
  inspection,
} = {}) {
  if (!localDatabase || !inspection) {
    throw new TypeError("Local database and inspection are required");
  }
  const rows = await sourceRows(localDatabase);
  const thingIds = new Set(rows.things.map((row) => row.id));
  const detailThingIds = new Set(rows.assignmentDetails.map((row) => row.thing_id));
  const blockIds = new Set(rows.itemBlocks.map((row) => row.id));
  const invalidAssignmentIds = inspection.issues
    .filter((issue) => issue.entityType === "assignments")
    .reduce((ids, issue) => ids.add(issue.entityId), new Set());
  const invalidBlockIds = inspection.issues
    .filter((issue) => issue.entityType === "assignment_blocks")
    .reduce((ids, issue) => ids.add(issue.entityId), new Set());
  const thingsById = new Map(rows.things.map((row) => [row.id, row]));
  const detailsByThingId = new Map(rows.assignmentDetails.map((row) => [row.thing_id, row]));
  const blocksById = new Map(rows.itemBlocks.map((row) => [row.id, row]));

  const missingThings = rows.assignments
    .filter((row) => !invalidAssignmentIds.has(row.id) && !thingIds.has(row.id))
    .map((row) => row.id);
  const missingDetails = rows.assignments
    .filter((row) => !invalidAssignmentIds.has(row.id) && !detailThingIds.has(row.id))
    .map((row) => row.id);
  const missingBlocks = rows.assignmentBlocks
    .filter((row) => !invalidBlockIds.has(row.id) && !blockIds.has(row.id))
    .map((row) => row.id);

  const assignmentMismatches = [];
  for (const source of rows.assignments) {
    if (invalidAssignmentIds.has(source.id)) continue;
    const target = thingsById.get(source.id);
    const detail = detailsByThingId.get(source.id);
    if (!target || !detail) continue;
    let expected;
    try {
      expected = legacyAssignmentRowToThing(source, {
        accountId: inspection.accountId,
        now: target.updated_at ?? new Date().toISOString(),
      });
    } catch {
      continue;
    }
    const mismatchedFields = [
      ["user_id", target.user_id, source.user_id],
      ["type", target.type, "assignment"],
      ["title", target.title, expected.title],
      ["course_id", target.course_id ?? null, expected.course_id ?? null],
      ["status", target.status, expected.status],
      ["due_date", target.due_date ?? null, expected.due_date ?? null],
      ["due_time", target.due_time ?? null, expected.due_time ?? null],
      ["deleted_at", Boolean(target.deleted_at), Boolean(source.deleted_at)],
      ["legacy_source_id", target.legacy_source_id, source.id],
      ["detail.user_id", detail.user_id, source.user_id],
      ["detail.thing_id", detail.thing_id, source.id],
      ["detail.deleted_at", Boolean(detail.deleted_at), Boolean(source.deleted_at)],
    ].filter(([, actual, wanted]) => actual !== wanted).map(([field]) => field);
    if (mismatchedFields.length) {
      assignmentMismatches.push({ entityId: source.id, fields: mismatchedFields });
    }
  }

  const blockMismatches = [];
  for (const source of rows.assignmentBlocks) {
    if (invalidBlockIds.has(source.id)) continue;
    const target = blocksById.get(source.id);
    if (!target) continue;
    const mismatchedFields = [
      ["user_id", target.user_id, source.user_id],
      ["thing_id", target.thing_id, source.assignment_id],
      ["block_type", target.block_type, canonicalBlockType(source.block_type)],
      ["content", target.content, String(source.content ?? "")],
      ["completed", Boolean(target.completed), Boolean(source.completed)],
      ["scheduled_date", target.scheduled_date ?? null, source.scheduled_date ?? null],
      ["deleted_at", Boolean(target.deleted_at), Boolean(source.deleted_at)],
      ["legacy_source_id", target.legacy_source_id, source.id],
    ].filter(([, actual, wanted]) => actual !== wanted).map(([field]) => field);
    if (mismatchedFields.length) {
      blockMismatches.push({ entityId: source.id, fields: mismatchedFields });
    }
  }

  const orphanDetails = rows.assignmentDetails
    .filter((detail) => !thingIds.has(detail.thing_id))
    .map((detail) => detail.id);
  const orphanBlocks = rows.itemBlocks
    .filter((block) => !thingIds.has(block.thing_id))
    .map((block) => block.id);
  const sourceIssues = inspection.issues.map((issue) => ({ ...issue }));

  return {
    ok: !sourceIssues.length
      && !missingThings.length
      && !missingDetails.length
      && !missingBlocks.length
      && !assignmentMismatches.length
      && !blockMismatches.length
      && !orphanDetails.length
      && !orphanBlocks.length,
    sourceIssues,
    missingThings,
    missingDetails,
    missingBlocks,
    assignmentMismatches,
    blockMismatches,
    orphanDetails,
    orphanBlocks,
    targetCounts: {
      things: rows.things.length,
      assignmentDetails: rows.assignmentDetails.length,
      itemBlocks: rows.itemBlocks.length,
    },
  };
}

export async function migrateSchema2EntitiesToSchema3({
  repository,
  localDatabase = repository?.local,
} = {}) {
  if (!repository || !localDatabase) {
    throw new TypeError("Repository and local database are required");
  }
  const inspection = await inspectSchema3Migration({
    localDatabase,
    accountId: repository.accountId,
  });
  const previous = await localDatabase.findMigrationByChecksum(inspection.checksum);
  if (previous?.status === "completed") {
    const verification = await verifySchema3Migration({
      localDatabase,
      inspection,
    });
    if (!verification.ok) {
      await localDatabase.putMigrationJournal({
        ...previous,
        checksum: inspection.checksum,
        migrationId: SCHEMA3_MIGRATION_ID,
        sourceVersion: 2,
        targetVersion: 3,
        status: "failed",
        issues: verification,
        lastCheckedAt: new Date().toISOString(),
      });
      return {
        ok: false,
        migrated: false,
        reason: "verification-failed",
        inspection,
        verification,
      };
    }
    return {
      ok: true,
      migrated: false,
      reason: "duplicate",
      inspection,
      verification,
      journal: previous,
    };
  }

  const recoveryId = recoveryMetadataId(inspection.checksum);
  const existingRecovery = await localDatabase.getMetadata(recoveryId);
  if (!existingRecovery) {
    const recoveryPoint = {
      createdAt: new Date().toISOString(),
      reason: "before-local-schema3-entity-migration",
      migrationId: SCHEMA3_MIGRATION_ID,
      checksum: inspection.checksum,
      snapshot: repository.snapshot(),
    };
    await localDatabase.putMetadata(recoveryId, recoveryPoint);
    const existingLastKnownGood = await localDatabase.getMetadata("lastKnownGood");
    if (!existingLastKnownGood) {
      await localDatabase.putMetadata("lastKnownGood", recoveryPoint);
    }
  }
  await localDatabase.putMigrationJournal({
    checksum: inspection.checksum,
    migrationId: SCHEMA3_MIGRATION_ID,
    sourceVersion: 2,
    targetVersion: 3,
    status: "running",
    recoveryMetadataId: recoveryId,
    sourceCounts: inspection.sourceCounts,
    issueCount: inspection.issues.length,
    startedAt: previous?.startedAt ?? new Date().toISOString(),
    resumedAt: previous ? new Date().toISOString() : null,
  });

  if (inspection.mutations.length) {
    await repository.mutateBatch(inspection.mutations);
  }
  const verification = await verifySchema3Migration({
    localDatabase,
    inspection,
  });
  if (!verification.ok) {
    const hasSourceIssues = verification.sourceIssues.length > 0;
    await localDatabase.putMigrationJournal({
      checksum: inspection.checksum,
      migrationId: SCHEMA3_MIGRATION_ID,
      sourceVersion: 2,
      targetVersion: 3,
      status: hasSourceIssues ? "completed-with-issues" : "failed",
      recoveryMetadataId: recoveryId,
      issues: verification,
    });
    return {
      ok: false,
      migrated: inspection.mutations.length > 0,
      reason: hasSourceIssues ? "source-issues" : "verification-failed",
      inspection,
      verification,
    };
  }
  const journal = await localDatabase.putMigrationJournal({
    checksum: inspection.checksum,
    migrationId: SCHEMA3_MIGRATION_ID,
    sourceVersion: 2,
    targetVersion: 3,
    status: "completed",
    recoveryMetadataId: recoveryId,
    sourceCounts: inspection.sourceCounts,
    targetCounts: verification.targetCounts,
    issueCount: inspection.issues.length,
  });
  return {
    ok: true,
    migrated: inspection.mutations.length > 0,
    inspection,
    verification,
    journal,
  };
}
