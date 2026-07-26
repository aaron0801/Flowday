import { initialAssignments, initialCourses } from "../mock-data.js";
import {
  assignmentBlockToCloud,
  assignmentToCloud,
  courseToCloud,
} from "./mappers.js";
import { todayKey } from "../utils/date.js";

const DEMO_SEED_VERSION = "flowday-demo-v1";

function uuid() {
  return crypto.randomUUID();
}

function assignmentBlocks(assignment, assignmentId, accountId, taskIds) {
  const rows = [];
  const add = (blockType, content, index, source = {}) => {
    const id = source.id ? taskIds.get(source.id) ?? uuid() : uuid();
    rows.push({
      entityType: "assignment_blocks",
      entity: assignmentBlockToCloud({
        ...source,
        id,
        title: content,
        order: index,
        scheduledDate: blockType === "task" && source.today ? todayKey() : source.scheduledDate,
      }, {
        accountId,
        assignmentId,
        blockType,
      }),
    });
  };
  assignment.subtasks.forEach((item, index) => add("task", item.title, index, item));
  assignment.deliverables.forEach((item, index) => add("deliverable", item.title, index, item));
  assignment.teacherRequirements.forEach((item, index) => add("requirement", item, index));
  assignment.gradingCriteria.forEach((item, index) => add("grading-criterion", item, index));
  if (assignment.notes) add("note", assignment.notes, 0);
  return rows;
}

export async function installDemoData(repository) {
  if (!repository) throw new TypeError("Demo seed requires an initialized repository");
  const existingCount =
    repository.list("courses").length + repository.list("assignments").length;
  if (existingCount) {
    return { installed: false, reason: "account-not-empty", courseCount: 0, assignmentCount: 0 };
  }
  const previous = await repository.local.getMetadata("demoSeed");
  if (previous?.version === DEMO_SEED_VERSION && previous?.completedAt) {
    return { installed: false, reason: "already-installed", courseCount: 0, assignmentCount: 0 };
  }

  const courseIds = new Map(initialCourses.map((course) => [course.id, uuid()]));
  const assignmentIds = new Map(initialAssignments.map((assignment) => [assignment.id, uuid()]));
  const taskIds = new Map(
    initialAssignments.flatMap((assignment) =>
      assignment.subtasks.map((task) => [task.id, uuid()])),
  );
  const mutations = initialCourses.map((course) => ({
    entityType: "courses",
    entity: courseToCloud({
      ...course,
      id: courseIds.get(course.id),
    }, repository.accountId),
  }));

  initialAssignments.forEach((source) => {
    const id = assignmentIds.get(source.id);
    const assignment = {
      ...source,
      id,
      courseId: courseIds.get(source.courseId) ?? "",
      nextStepId: taskIds.get(source.nextStepId) ?? "",
    };
    mutations.push({
      entityType: "assignments",
      entity: assignmentToCloud(assignment, repository.accountId),
    });
    mutations.push(...assignmentBlocks(assignment, id, repository.accountId, taskIds));
  });

  await repository.mutateBatch(mutations);
  await repository.local.putMetadata("demoSeed", {
    version: DEMO_SEED_VERSION,
    completedAt: new Date().toISOString(),
    courseCount: initialCourses.length,
    assignmentCount: initialAssignments.length,
  });
  return {
    installed: true,
    version: DEMO_SEED_VERSION,
    courseCount: initialCourses.length,
    assignmentCount: initialAssignments.length,
  };
}

export { DEMO_SEED_VERSION };
