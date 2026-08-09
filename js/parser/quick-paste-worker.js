import { parseAssignmentText } from "./assignment-parser.js";
import { applyParserPersonalization } from "./personalization.js";

self.addEventListener("message", (event) => {
  const { id, sourceText, courses, assignments, preferences } = event.data ?? {};
  if (!id) return;
  try {
    const parsed = parseAssignmentText(String(sourceText ?? ""), {
      courses: Array.isArray(courses) ? courses : [],
      assignments: Array.isArray(assignments) ? assignments : [],
    });
    const result = applyParserPersonalization(parsed, String(sourceText ?? ""), {
      courses: Array.isArray(courses) ? courses : [],
      courseAliases: preferences?.courseAliases,
      parserPersonalRules: preferences?.parserPersonalRules,
    });
    self.postMessage({ id, status: "complete", result });
  } catch (error) {
    self.postMessage({
      id,
      status: "error",
      error: {
        name: String(error?.name ?? "Error"),
        message: String(error?.message ?? "本機整理程序無法完成"),
      },
    });
  }
});
