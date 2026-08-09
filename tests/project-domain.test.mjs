import test from "node:test";
import assert from "node:assert/strict";

import {
  analyzeProjectDependencies,
  normalizeProjectStructure,
  normalizeProjectTask,
  selectNextActionableProjectTask,
  selectProjectProgress,
  selectProjectTaskState,
} from "../js/projects/project-domain.js";
import {
  buildProjectStructurePlan,
  buildProjectTaskCompletionPlan,
} from "../js/projects/project-plans.js";
import {
  loadProjectStructure,
  saveProjectStructure,
  setProjectTaskCompleted,
} from "../js/projects/project-service.js";
import { executeTransactionPlan } from "../js/data/transaction-plans.js";

const ACCOUNT_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_ACCOUNT_ID = "99999999-9999-4999-8999-999999999999";
const PROJECT_ID = "10000000-0000-4000-8000-000000000001";
const STAGE_A_ID = "20000000-0000-4000-8000-000000000001";
const STAGE_B_ID = "20000000-0000-4000-8000-000000000002";
const TASK_A_ID = "30000000-0000-4000-8000-000000000001";
const TASK_B_ID = "30000000-0000-4000-8000-000000000002";
const TASK_C_ID = "30000000-0000-4000-8000-000000000003";
const MUTATION_ID = "40000000-0000-4000-8000-000000000001";
const NOW = "2026-08-01T08:00:00.000Z";

function projectThing(overrides = {}) {
  return {
    id: PROJECT_ID,
    user_id: ACCOUNT_ID,
    title: "期末品牌設計專案",
    type: "assignment",
    status: "in-progress",
    priority: "high",
    due_date: "2026-12-20",
    client_mutation_id: MUTATION_ID,
    ...overrides,
  };
}

function validInput(overrides = {}) {
  return {
    projectThing: projectThing(),
    stages: [
      {
        id: STAGE_A_ID,
        title: "研究與發想",
        sortOrder: 0,
        estimatedMinutes: 180,
      },
      {
        id: STAGE_B_ID,
        title: "完稿與交付",
        sortOrder: 1,
        dependencyIds: [STAGE_A_ID],
        estimatedMinutes: 300,
      },
    ],
    tasks: [
      {
        id: TASK_A_ID,
        title: "資料蒐集",
        stageId: STAGE_A_ID,
        assignee: "小海",
        estimatedMinutes: 60,
        sortOrder: 0,
      },
      {
        id: TASK_B_ID,
        title: "整理洞察",
        stageId: STAGE_A_ID,
        dependencyIds: [TASK_A_ID],
        estimatedMinutes: 120,
        sortOrder: 1,
      },
      {
        id: TASK_C_ID,
        title: "輸出完稿",
        stageId: STAGE_B_ID,
        estimatedMinutes: 240,
        sortOrder: 2,
      },
    ],
    ...overrides,
  };
}

function normalize(input = validInput()) {
  return normalizeProjectStructure(input, { accountId: ACCOUNT_ID, now: NOW });
}

function memoryRepository(initial = {}) {
  const stores = new Map([
    "things",
    "project_details",
    "item_blocks",
  ].map((type) => [type, new Map((initial[type] ?? []).map((row) => [row.id, row]))]));
  return {
    accountId: ACCOUNT_ID,
    get(entityType, id, { includeDeleted = false } = {}) {
      const row = stores.get(entityType)?.get(id) ?? null;
      return row && (includeDeleted || !row.deleted_at) ? structuredClone(row) : null;
    },
    list(entityType, { includeDeleted = false } = {}) {
      return [...(stores.get(entityType)?.values() ?? [])]
        .filter((row) => includeDeleted || !row.deleted_at)
        .map((row) => structuredClone(row));
    },
    async mutateBatch(mutations) {
      return mutations.map((mutation) => {
        const row = {
          ...structuredClone(mutation.entity),
          deleted_at: mutation.operation === "delete" ? NOW : mutation.entity.deleted_at ?? null,
        };
        stores.get(mutation.entityType).set(row.id, row);
        return row;
      });
    },
  };
}

test("專案階段使用 project-stage Thing 與 project_details 正規化", () => {
  const structure = normalize();
  assert.equal(structure.validation.valid, true);
  assert.equal(structure.stages[0].thing.type, "project-stage");
  assert.equal(structure.stages[0].detail.parent_thing_id, PROJECT_ID);
  assert.equal(structure.stages[1].detail.dependency_ids[0], STAGE_A_ID);
  assert.equal(structure.stages[1].detail.estimated_minutes, 300);
});

test("子任務保留階段、負責人、依賴與估時，並清理空白", () => {
  const task = normalizeProjectTask({
    id: TASK_B_ID,
    title: "  整理洞察  ",
    stageId: STAGE_A_ID,
    responsible: "  小海  ",
    dependencyIds: [TASK_A_ID, TASK_A_ID],
    estimatedMinutes: "90",
    actualMinutes: 45.4,
    scheduledDate: "2026-08-02",
    dueDate: "2026-08-05",
    dueTime: "23:59",
  }, {
    accountId: ACCOUNT_ID,
    projectThingId: PROJECT_ID,
    now: NOW,
  });
  assert.equal(task.content, "整理洞察");
  assert.equal(task.assignee, "小海");
  assert.deepEqual(task.dependency_ids, [TASK_A_ID]);
  assert.equal(task.estimated_minutes, 90);
  assert.equal(task.actual_minutes, 45);
  assert.equal(task.scheduled_date, "2026-08-02");
  assert.equal(task.due_date, "2026-08-05");
  assert.equal(task.due_time, "23:59");
});

test("子任務截止時間不可脫離截止日期", () => {
  assert.throws(() => normalizeProjectTask({
    id: TASK_A_ID,
    title: "資料蒐集",
    dueTime: "23:59",
  }, {
    accountId: ACCOUNT_ID,
    projectThingId: PROJECT_ID,
    now: NOW,
  }), /due_time 需要 due_date/);
});

test("專案結構的自動 ID 在相同輸入重試時保持穩定", () => {
  const input = {
    projectThing: projectThing(),
    stages: [{ title: "資料蒐集" }, { title: "完稿" }],
    tasks: [{ title: "查找案例" }, { title: "整理版面" }],
  };
  const first = normalize(input);
  const second = normalize(input);
  assert.deepEqual(
    first.stages.map((stage) => stage.thing.id),
    second.stages.map((stage) => stage.thing.id),
  );
  assert.deepEqual(first.tasks.map((task) => task.id), second.tasks.map((task) => task.id));
});

test("既有 ID 在名稱不變的重新正規化中保留", () => {
  const existingTask = {
    id: TASK_A_ID,
    user_id: ACCOUNT_ID,
    thing_id: PROJECT_ID,
    block_type: "task",
    content: "資料蒐集",
    completed: false,
    sort_order: 0,
  };
  const structure = normalizeProjectStructure({
    projectThing: projectThing(),
    stages: [],
    tasks: [{ title: "資料蒐集", sortOrder: 0 }],
  }, {
    accountId: ACCOUNT_ID,
    existingItemBlocks: [existingTask],
    now: NOW,
  });
  assert.equal(structure.tasks[0].id, TASK_A_ID);
});

test("缺少的子任務依賴會阻止 transaction plan", () => {
  const plan = buildProjectStructurePlan({
    ...validInput({
      tasks: [{
        id: TASK_A_ID,
        title: "資料蒐集",
        dependencyIds: [TASK_C_ID],
      }],
    }),
    accountId: ACCOUNT_ID,
    now: NOW,
  });
  assert.equal(plan.status, "invalid");
  assert.equal(plan.operations.length, 0);
  assert.ok(plan.issues.some((issue) => issue.code === "missing-task-dependency"));
});

test("子任務循環依賴會被偵測且不產生部分寫入", () => {
  const plan = buildProjectStructurePlan({
    ...validInput({
      tasks: [
        { id: TASK_A_ID, title: "A", dependencyIds: [TASK_B_ID] },
        { id: TASK_B_ID, title: "B", dependencyIds: [TASK_A_ID] },
      ],
    }),
    accountId: ACCOUNT_ID,
    now: NOW,
  });
  assert.equal(plan.status, "invalid");
  assert.deepEqual(plan.structure.validation.taskOrder, []);
  assert.ok(plan.issues.some((issue) => issue.code === "task-dependency-cycle"));
});

test("階段循環依賴同樣會阻止儲存", () => {
  const plan = buildProjectStructurePlan({
    ...validInput({
      stages: [
        { id: STAGE_A_ID, title: "A", dependencyIds: [STAGE_B_ID] },
        { id: STAGE_B_ID, title: "B", dependencyIds: [STAGE_A_ID] },
      ],
      tasks: [],
    }),
    accountId: ACCOUNT_ID,
    now: NOW,
  });
  assert.equal(plan.status, "invalid");
  assert.ok(plan.issues.some((issue) => issue.code === "stage-dependency-cycle"));
});

test("子任務不可自我依賴", () => {
  assert.throws(() => normalizeProjectTask({
    id: TASK_A_ID,
    title: "資料蒐集",
    dependencyIds: [TASK_A_ID],
  }, {
    accountId: ACCOUNT_ID,
    projectThingId: PROJECT_ID,
    now: NOW,
  }), /不可參照自己/);
});

test("任務指向不存在的階段時會被 guard 擋下", () => {
  const structure = normalize(validInput({
    tasks: [{ id: TASK_A_ID, title: "資料蒐集", stageId: STAGE_B_ID }],
    stages: [{ id: STAGE_A_ID, title: "研究" }],
  }));
  assert.equal(structure.validation.valid, false);
  assert.ok(structure.validation.issues.some((issue) => issue.code === "missing-task-stage"));
});

test("依賴圖輸出可安全使用的拓撲順序", () => {
  const graph = analyzeProjectDependencies([
    { id: TASK_C_ID, dependency_ids: [TASK_B_ID], sort_order: 2 },
    { id: TASK_A_ID, dependency_ids: [], sort_order: 0 },
    { id: TASK_B_ID, dependency_ids: [TASK_A_ID], sort_order: 1 },
  ]);
  assert.equal(graph.ok, true);
  assert.deepEqual(graph.orderedIds, [TASK_A_ID, TASK_B_ID, TASK_C_ID]);
});

test("下一可做任務同時遵守階段與任務依賴", () => {
  const structure = normalize();
  assert.equal(selectNextActionableProjectTask(structure).id, TASK_A_ID);
  assert.deepEqual(selectProjectTaskState(structure, TASK_B_ID), {
    state: "blocked",
    blockers: [TASK_A_ID],
  });

  const progressed = normalize(validInput({
    tasks: validInput().tasks.map((task) => (
      task.id === TASK_A_ID || task.id === TASK_B_ID
        ? { ...task, completed: true }
        : task
    )),
  }));
  assert.equal(selectNextActionableProjectTask(progressed).id, TASK_C_ID);
});

test("整體與階段進度只由正式 item_blocks 推導", () => {
  const structure = normalize(validInput({
    tasks: validInput().tasks.map((task) => (
      task.id === TASK_A_ID ? { ...task, completed: true, actualMinutes: 55 } : task
    )),
  }));
  const progress = selectProjectProgress(structure);
  assert.deepEqual(
    { total: progress.total, completed: progress.completed, percent: progress.percent },
    { total: 3, completed: 1, percent: 33 },
  );
  assert.equal(progress.estimatedMinutes, 420);
  assert.equal(progress.actualMinutes, 55);
  assert.deepEqual(progress.stages.map((stage) => stage.percent), [50, 0]);
});

test("大量階段的進度分組不會重複或遺漏任務", () => {
  const stages = Array.from({ length: 120 }, (_, index) => ({
    thing: { id: `stage-${index}` },
  }));
  const tasks = Array.from({ length: 1_200 }, (_, index) => ({
    id: `task-${index}`,
    stage_id: `stage-${index % stages.length}`,
    completed: index % 4 === 0,
    estimated_minutes: 10,
    actual_minutes: index % 4 === 0 ? 5 : 0,
  }));
  const progress = selectProjectProgress({ stages, tasks });

  assert.equal(progress.total, 1_200);
  assert.equal(progress.completed, 300);
  assert.equal(progress.stages.length, 120);
  assert.ok(progress.stages.every((stage) => stage.total === 10));
  assert.equal(progress.stages.reduce((total, stage) => total + stage.total, 0), 1_200);
});

test("安全 plan 先建立父 Thing，再依拓撲順序寫入 details 與 tasks", () => {
  const plan = buildProjectStructurePlan({
    ...validInput(),
    accountId: ACCOUNT_ID,
    now: NOW,
  });
  assert.equal(plan.status, "ready");
  assert.deepEqual(plan.operations.map((operation) => operation.entityType), [
    "things",
    "things",
    "things",
    "project_details",
    "project_details",
    "item_blocks",
    "item_blocks",
    "item_blocks",
  ]);
  assert.deepEqual(
    plan.operations.filter((operation) => operation.entityType === "item_blocks")
      .map((operation) => operation.id),
    [TASK_A_ID, TASK_B_ID, TASK_C_ID],
  );
  assert.equal(
    new Set(plan.operations.map((operation) => operation.value.client_mutation_id)).size,
    plan.operations.length,
  );
});

test("plan 可直接交給共用 transaction executor 原子執行", async () => {
  const plan = buildProjectStructurePlan({
    ...validInput(),
    accountId: ACCOUNT_ID,
    now: NOW,
  });
  let received = [];
  const repository = {
    get: () => null,
    mutateBatch: async (mutations) => {
      received = mutations;
      return mutations.map((mutation) => mutation.entity);
    },
  };
  const result = await executeTransactionPlan(repository, plan);
  assert.equal(result.ok, true);
  assert.equal(received.length, plan.operations.length);
  assert.ok(received.every((mutation) => mutation.baseRevision === 0));
});

test("project service 直接讀寫 Repository，不建立第二套正式 state", async () => {
  const repository = memoryRepository({ things: [projectThing()] });
  const saved = await saveProjectStructure(repository, validInput(), { now: NOW });
  assert.equal(saved.ok, true);
  const loaded = loadProjectStructure(repository, PROJECT_ID, { now: NOW });
  assert.equal(loaded.tasks.length, 3);
  assert.equal(loaded.stages.length, 2);
  assert.equal(selectNextActionableProjectTask(loaded).id, TASK_A_ID);

  const completed = await setProjectTaskCompleted(repository, {
    projectThingId: PROJECT_ID,
    taskId: TASK_A_ID,
    now: NOW,
  });
  assert.equal(completed.ok, true);
  assert.equal(repository.get("item_blocks", TASK_A_ID).completed, true);
});

test("預設不刪既有資料，replaceMissing 才建立 tombstone operation", () => {
  const existingThings = [
    { ...projectThing(), id: STAGE_A_ID, type: "project-stage", title: "研究" },
  ];
  const existingProjectDetails = [{
    id: STAGE_A_ID,
    user_id: ACCOUNT_ID,
    thing_id: STAGE_A_ID,
    parent_thing_id: PROJECT_ID,
    dependency_ids: [],
  }];
  const existingItemBlocks = [
    {
      id: TASK_A_ID,
      user_id: ACCOUNT_ID,
      thing_id: PROJECT_ID,
      block_type: "task",
      content: "A",
      completed: false,
      dependency_ids: [],
    },
    {
      id: TASK_B_ID,
      user_id: ACCOUNT_ID,
      thing_id: PROJECT_ID,
      block_type: "task",
      content: "B",
      completed: false,
      dependency_ids: [TASK_A_ID],
    },
  ];
  const base = {
    projectThing: projectThing(),
    stages: [],
    tasks: [],
    accountId: ACCOUNT_ID,
    existingThings,
    existingProjectDetails,
    existingItemBlocks,
    now: NOW,
  };
  const safe = buildProjectStructurePlan(base);
  assert.equal(safe.operations.some((operation) => operation.action === "delete"), false);

  const replace = buildProjectStructurePlan({ ...base, replaceMissing: true });
  const taskDeletes = replace.operations.filter((operation) => (
    operation.action === "delete" && operation.entityType === "item_blocks"
  ));
  assert.deepEqual(taskDeletes.map((operation) => operation.id), [TASK_B_ID, TASK_A_ID]);
});

test("完成階段最後一項時原子更新子任務與階段", () => {
  const structure = normalize(validInput({
    stages: [{ id: STAGE_A_ID, title: "研究" }],
    tasks: [
      { id: TASK_A_ID, title: "A", stageId: STAGE_A_ID, completed: true },
      { id: TASK_B_ID, title: "B", stageId: STAGE_A_ID },
    ],
  }));
  const plan = buildProjectTaskCompletionPlan({
    structure,
    taskId: TASK_B_ID,
    completed: true,
    now: NOW,
  });
  assert.equal(plan.status, "ready");
  assert.deepEqual(plan.operations.map((operation) => operation.entityType), [
    "item_blocks",
    "things",
  ]);
  assert.equal(plan.operations[1].value.status, "completed");
  assert.equal(plan.operations[1].value.completed_at, NOW);
});

test("前置任務未完成時不可把被阻擋任務直接標為完成", () => {
  const plan = buildProjectTaskCompletionPlan({
    structure: normalize(),
    taskId: TASK_B_ID,
    completed: true,
    now: NOW,
  });
  assert.equal(plan.status, "invalid");
  assert.equal(plan.reason, "task-blocked");
  assert.deepEqual(plan.blockers, [TASK_A_ID]);
  assert.equal(plan.operations.length, 0);
});

test("找不到子任務時不產生任何 completion operation", () => {
  const plan = buildProjectTaskCompletionPlan({
    structure: normalize(),
    taskId: "80000000-0000-4000-8000-000000000001",
    now: NOW,
  });
  assert.equal(plan.status, "invalid");
  assert.equal(plan.reason, "task-missing");
  assert.equal(plan.operations.length, 0);
});

test("專案正式資料拒絕跨帳號負責資料", () => {
  assert.throws(() => normalizeProjectTask({
    id: TASK_A_ID,
    user_id: OTHER_ACCOUNT_ID,
    title: "資料蒐集",
  }, {
    accountId: ACCOUNT_ID,
    projectThingId: PROJECT_ID,
    now: NOW,
  }), /不可跨帳號/);
});
