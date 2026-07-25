import { PARSER_VERSION } from "./parser/parser-version.js";

export const APP_METADATA = Object.freeze({
  appVersion: "0.2.1",
  buildId: "20260725-002",
  gitCommit: "39485b5",
  serviceWorkerCache: "flowday-shell-v17",
  parserVersion: PARSER_VERSION,
  preferenceSchemaVersion: 1,
  diagnosticsSchemaVersion: 1,
  schoolCalendarSchemaVersion: 1,
  schoolCalendarDataVersion: "stust-115-v1",
});

export function shortGitCommit() {
  return APP_METADATA.gitCommit.slice(0, 8);
}
