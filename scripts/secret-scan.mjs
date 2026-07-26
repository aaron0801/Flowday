import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const { stdout } = await execFileAsync("git", [
  "ls-files",
  "--cached",
  "--others",
  "--exclude-standard",
]);

const files = stdout.split("\n").filter(Boolean).filter((file) => (
  !file.startsWith("node_modules/")
  && !file.startsWith("dist/")
  && !file.startsWith("test-results/")
  && !file.startsWith("playwright-report/")
  && !/\.(?:png|jpe?g|gif|webp|ico|pdf)$/i.test(file)
));

const forbiddenFiles = files.filter((file) => (
  /(^|\/)\.env(?:\.|$)/.test(file)
  || /(?:service[_-]?account|credentials)\.json$/i.test(file)
  || /\.(?:pem|p12|pfx|key)$/i.test(file)
));

const patterns = [
  { label: "Supabase secret/service-role key", regex: /\b(?:sb_secret_[A-Za-z0-9_-]+|service[_-]?role\s*[:=]\s*["'][^"']+)/i },
  { label: "Google client secret", regex: /\bGOCSPX-[A-Za-z0-9_-]{20,}\b|google[_-]?client[_-]?secret\s*[:=]/i },
  { label: "Private key", regex: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
  { label: "Database password", regex: /\b(?:database|db)[_-]?password\s*[:=]\s*["'][^"']+["']/i },
  { label: "Supabase database URL with password", regex: /postgres(?:ql)?:\/\/[^:\s]+:[^@\s]+@[^/\s]+/i },
  { label: "Generic committed secret", regex: /\b(?:api[_-]?secret|client[_-]?secret|cron[_-]?secret|vapid[_-]?private[_-]?key)\s*[:=]\s*["'][^"']{8,}["']/i },
];

const findings = forbiddenFiles.map((file) => ({
  file,
  label: "Environment or credential file",
}));

for (const file of files) {
  let content;
  try {
    content = await readFile(file, "utf8");
  } catch {
    continue;
  }
  patterns.forEach(({ label, regex }) => {
    if (regex.test(content)) findings.push({ file, label });
  });
}

if (findings.length) {
  findings.forEach((finding) => {
    console.error(`${finding.label}: ${finding.file}`);
  });
  process.exitCode = 1;
} else {
  console.log(`Secret scan passed (${files.length} text files checked).`);
}
