// Starts Leafly in the background: builds if needed, picks the first free port from 3000 up,
// writes the URL to data/url.txt, and logs to data/leafly.log. Used by the Windows startup
// task (scripts/startup.ps1) and by `pnpm start:local`.
import { spawn, spawnSync } from "node:child_process";
import { createWriteStream, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const data = process.env.LEAFLY_DATA_DIR ?? path.join(repo, "data");
const next = path.join(repo, "node_modules", "next", "dist", "bin", "next");
mkdirSync(data, { recursive: true });
const log = createWriteStream(path.join(data, "leafly.log"), { flags: "a" });
const say = (msg) => log.write(`${new Date().toISOString()} [launcher] ${msg}\n`);

/** True if something already accepts connections on the port, or it can't be bound. */
function inUse(port) {
  return new Promise((resolve) => {
    const probe = net.connect({ host: "127.0.0.1", port });
    probe.once("connect", () => (probe.destroy(), resolve(true)));
    probe.once("error", () => {
      const server = net.createServer();
      server.once("error", () => resolve(true));
      server.listen(port, "127.0.0.1", () => server.close(() => resolve(false)));
    });
  });
}

async function freePort(from = Number(process.env.LEAFLY_PORT ?? 3000)) {
  for (let p = from; p < from + 50; p++) if (!(await inUse(p))) return p;
  throw new Error(`no free port between ${from} and ${from + 49}`);
}

// Rebuild when there's no build yet, or the code has changed since the last one (say, after a
// git pull), so the background service never runs stale code.
const head = spawnSync("git", ["rev-parse", "HEAD"], { cwd: repo, encoding: "utf8" }).stdout?.trim() ?? "";
const dirty = spawnSync("git", ["status", "--porcelain", "--", "src", "drizzle", "package.json", "pnpm-lock.yaml", "next.config.ts"], { cwd: repo, encoding: "utf8" }).stdout?.trim() ?? "";
const stamp = path.join(data, "build-commit.txt");
const built = existsSync(stamp) ? readFileSync(stamp, "utf8").trim() : "";
const wanted = dirty ? `${head}+local-changes-${Date.now()}` : head;
if (!existsSync(path.join(repo, ".next", "BUILD_ID")) || built !== wanted || dirty) {
  say(built ? `code changed since the last build (${built.slice(0, 12)} → ${wanted.slice(0, 12)}); rebuilding` : "no production build yet; running next build");
  const build = spawnSync(process.execPath, [next, "build"], { cwd: repo, stdio: ["ignore", "pipe", "pipe"], encoding: "utf8" });
  log.write(build.stdout ?? "");
  log.write(build.stderr ?? "");
  if (build.status !== 0) {
    say(`build failed (exit ${build.status})`);
    process.exit(1);
  }
  writeFileSync(stamp, `${wanted}\n`);
}

const port = await freePort();
const url = `http://127.0.0.1:${port}`;
writeFileSync(path.join(data, "url.txt"), `${url}\n`);
say(`starting on ${url}`);
const server = spawn(process.execPath, [next, "start", "-H", "127.0.0.1", "-p", String(port)], {
  cwd: repo,
  stdio: ["ignore", "pipe", "pipe"],
  windowsHide: true,
});
server.stdout.pipe(log, { end: false });
server.stderr.pipe(log, { end: false });
server.on("exit", (code) => {
  say(`server exited (${code})`);
  process.exit(code ?? 1);
});
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => server.kill());
