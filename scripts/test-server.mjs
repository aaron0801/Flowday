import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, resolve, sep } from "node:path";

const root = resolve(process.env.FLOWDAY_TEST_ROOT || process.cwd());
const port = Number(process.env.FLOWDAY_TEST_PORT || 4173);
const host = "127.0.0.1";
const basePath = `/${String(process.env.FLOWDAY_TEST_BASE_PATH || "/")
  .replace(/^\/+|\/+$/g, "")}/`.replace("//", "/");
const mimeTypes = new Map([
  [".css", "text/css; charset=utf-8"],
  [".html", "text/html; charset=utf-8"],
  [".ico", "image/x-icon"],
  [".js", "text/javascript; charset=utf-8"],
  [".json", "application/json; charset=utf-8"],
  [".mjs", "text/javascript; charset=utf-8"],
  [".png", "image/png"],
  [".svg", "image/svg+xml"],
  [".webmanifest", "application/manifest+json; charset=utf-8"],
]);

function safePath(pathname) {
  const decoded = decodeURIComponent(pathname);
  if (basePath !== "/" && !decoded.startsWith(basePath)) return null;
  const scopedPath = basePath === "/" ? decoded : decoded.slice(basePath.length);
  const relative = scopedPath.replace(/^\/+/, "") || "index.html";
  const candidate = resolve(root, relative);
  if (candidate !== root && !candidate.startsWith(`${root}${sep}`)) return null;
  return candidate;
}

function sendError(response, status, message) {
  response.writeHead(status, {
    "Content-Type": "text/plain; charset=utf-8",
    "Cache-Control": "no-store",
  });
  response.end(message);
}

const server = createServer(async (request, response) => {
  try {
    const url = new URL(request.url || "/", `http://${host}:${port}`);
    let filePath = safePath(url.pathname);
    if (!filePath) {
      sendError(response, 403, "Forbidden");
      return;
    }
    let info = await stat(filePath);
    if (info.isDirectory()) {
      filePath = resolve(filePath, "index.html");
      info = await stat(filePath);
    }
    if (!info.isFile()) {
      sendError(response, 404, "Not Found");
      return;
    }
    response.writeHead(200, {
      "Content-Type": mimeTypes.get(extname(filePath)) || "application/octet-stream",
      "Content-Length": info.size,
      "Cache-Control": "no-store",
    });
    if (request.method === "HEAD") {
      response.end();
      return;
    }
    createReadStream(filePath)
      .on("error", () => {
        if (!response.headersSent) sendError(response, 500, "Read failed");
        else response.destroy();
      })
      .pipe(response);
  } catch (error) {
    if (error?.code === "ENOENT" || error instanceof URIError) {
      sendError(response, 404, "Not Found");
      return;
    }
    sendError(response, 500, "Internal Server Error");
  }
});

server.listen(port, host, () => {
  process.stdout.write(`Flowday test server listening on http://${host}:${port}\n`);
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => server.close(() => process.exit(0)));
}
