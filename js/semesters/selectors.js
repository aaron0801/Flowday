import { semesterContainsDate, semesterStatus } from "./domain.js";

function text(value) {
  return String(value ?? "").trim();
}

function live(rows = []) {
  return rows.filter((row) => row && !row.deleted_at);
}

function semesterOrder(left, right) {
  return String(right.start_date ?? "").localeCompare(String(left.start_date ?? ""))
    || String(right.updated_at ?? "").localeCompare(String(left.updated_at ?? ""))
    || String(left.name ?? "").localeCompare(String(right.name ?? ""), "zh-Hant");
}

export function selectCurrentSemester(snapshot = {}, {
  date = "",
} = {}) {
  const active = live(snapshot.semesters)
    .filter((semester) => semesterStatus(semester) === "current");
  if (!active.length) return null;
  const matchingDate = date
    ? active.filter((semester) => semesterContainsDate(semester, date))
    : [];
  return structuredClone([...(matchingDate.length ? matchingDate : active)].sort(semesterOrder)[0]);
}

export function selectSemesterSummaries(snapshot = {}, {
  includeDraft = false,
  includeArchived = false,
  query = "",
} = {}) {
  const normalizedQuery = text(query).normalize("NFKC").toLocaleLowerCase("zh-Hant");
  const courses = live(snapshot.courses);
  const rules = live(snapshot.course_schedule_rules);
  const things = live(snapshot.things);
  return live(snapshot.semesters)
    .filter((semester) => {
      const status = semesterStatus(semester);
      return status === "current"
        || (includeDraft && status === "draft")
        || (includeArchived && status === "archived");
    })
    .filter((semester) => {
      if (!normalizedQuery) return true;
      const courseText = courses
        .filter((course) => course.semester_id === semester.id)
        .map((course) => `${course.name ?? ""} ${course.teacher ?? ""} ${course.room ?? ""}`)
        .join(" ");
      return [semester.name, semester.academic_year, semester.term, courseText]
        .join(" ")
        .normalize("NFKC")
        .toLocaleLowerCase("zh-Hant")
        .includes(normalizedQuery);
    })
    .map((semester) => {
      const semesterCourses = courses.filter((course) => course.semester_id === semester.id);
      const courseIds = new Set(semesterCourses.map((course) => course.id));
      return Object.freeze({
        ...structuredClone(semester),
        status: semesterStatus(semester),
        courseCount: semesterCourses.length,
        scheduleRuleCount: rules.filter((rule) => rule.semester_id === semester.id).length,
        thingCount: things.filter((thing) => (
          thing.semester_id === semester.id || courseIds.has(thing.course_id)
        )).length,
      });
    })
    .sort(semesterOrder);
}

export function selectSemesterData(snapshot = {}, semesterId, {
  includeDraft = false,
  includeArchived = false,
  includeCompleted = true,
} = {}) {
  const semester = live(snapshot.semesters).find((row) => row.id === semesterId) ?? null;
  const status = semesterStatus(semester);
  const readable = status === "current"
    || (includeDraft && status === "draft")
    || (includeArchived && status === "archived");
  if (!semester || !readable) {
    return Object.freeze({ semester: null, courses: [], rules: [], things: [] });
  }
  const courses = live(snapshot.courses).filter((course) => course.semester_id === semester.id);
  const courseIds = new Set(courses.map((course) => course.id));
  const things = live(snapshot.things).filter((thing) => (
    (thing.semester_id === semester.id || courseIds.has(thing.course_id))
    && (includeCompleted || thing.status !== "completed")
  ));
  return Object.freeze({
    semester: structuredClone(semester),
    courses: Object.freeze(courses.map((row) => structuredClone(row))),
    rules: Object.freeze(live(snapshot.course_schedule_rules)
      .filter((rule) => rule.semester_id === semester.id)
      .map((row) => structuredClone(row))),
    things: Object.freeze(things.map((row) => structuredClone(row))),
  });
}

/**
 * 首頁、今日與目前學期頁只應讀取這個 selector；草稿與封存學期不會外漏。
 */
export function selectCurrentSemesterData(snapshot = {}, options = {}) {
  const semester = selectCurrentSemester(snapshot, options);
  return semester
    ? selectSemesterData(snapshot, semester.id, {
      includeArchived: false,
      includeDraft: false,
      includeCompleted: options.includeCompleted ?? false,
    })
    : Object.freeze({ semester: null, courses: [], rules: [], things: [] });
}

/**
 * 歷史搜尋刻意包含草稿與封存學期，但不包含目前學期或 Tombstone。
 */
export function searchSemesterHistory(snapshot = {}, query = "") {
  return selectSemesterSummaries(snapshot, {
    includeDraft: true,
    includeArchived: true,
    query,
  }).filter((semester) => semester.status !== "current");
}
