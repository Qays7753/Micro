/**
 * أمر «حدود الخطة المجانية» (البند 1): خادم PostgreSQL المضمَّن لأداة القياس.
 *
 * خادم مستقل عن خادم الاختبارات (منفذ 55440 ودليل بيانات دائم) حتى تبقى
 * البيانات المزروعة بين قياس وآخر، وتُعاد البذرة فقط حين تُطلب صراحة.
 * يُحمَّل امتداد pg_stat_statements (إن وُجد) ليُستعمل في تشخيص الاستعلامات
 * البطيئة؛ القياس الأساسي لعدد الاستعلامات والصفوف لا يعتمد عليه (يُعدّ على
 * مستوى بروتوكول الشبكة في countingProxy.mjs).
 *
 * لا يغادر هذا الخادم الجهاز؛ لا حساب ولا مورد مدفوع.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const appDir = path.resolve(here, "..", "..");

export const PERF_PG_PORT = Number(process.env.MICRO_PERF_PG_PORT ?? 55440);
export const PERF_PG_DATA_DIR =
  process.env.MICRO_PERF_PG_DATA ?? path.join(appDir, "node_modules", ".cache", "micro-pg-perf");
export const PERF_PG_CONNECTION = `postgres://micro@127.0.0.1:${PERF_PG_PORT}/postgres`;
export const PERF_DB_NAME = "micro_perf";

function bin(name) {
  return path.join(
    appDir,
    "node_modules",
    "@embedded-postgres",
    "linux-x64",
    "native",
    "bin",
    name,
  );
}

function run(args, opts = {}) {
  const result = spawnSync(bin(args[0]), args.slice(1), { encoding: "utf8", ...opts });
  if (result.status !== 0) {
    throw new Error(
      `${args[0]} failed (${result.status}): ${(result.stderr || result.stdout || "").slice(-2000)}`,
    );
  }
  return result;
}

async function waitForServer(attempts = 80) {
  const postgres = (await import("postgres")).default;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      const sql = postgres(PERF_PG_CONNECTION, { max: 1, connect_timeout: 2 });
      await sql`select 1`;
      await sql.end();
      return true;
    } catch {
      await new Promise(resolve => setTimeout(resolve, 250));
    }
  }
  return false;
}

function isRunning() {
  const pidFile = path.join(PERF_PG_DATA_DIR, "pgdata", "postmaster.pid");
  if (!existsSync(pidFile)) return false;
  const pid = Number(readFileSync(pidFile, "utf8").split("\n")[0]);
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** يبدأ الخادم (يُنشئ دليل البيانات أول مرة) وينشئ قاعدة القياس إن لم توجد. */
export async function startPerfPg() {
  mkdirSync(PERF_PG_DATA_DIR, { recursive: true });
  const pgdata = path.join(PERF_PG_DATA_DIR, "pgdata");
  const logFile = path.join(PERF_PG_DATA_DIR, "server.log");
  if (!existsSync(path.join(pgdata, "PG_VERSION"))) {
    run(["initdb", "-D", pgdata, "-U", "micro", "--auth=trust", "-E", "UTF8"]);
  }
  if (!isRunning()) {
    writeFileSync(logFile, "");
    const libDir = path.join(
      appDir,
      "node_modules",
      "@embedded-postgres",
      "linux-x64",
      "native",
      "lib",
      "postgresql",
    );
    run([
      "pg_ctl",
      "-D",
      pgdata,
      "-l",
      logFile,
      "-o",
      `-p ${PERF_PG_PORT} -c listen_addresses=127.0.0.1 -c max_connections=50` +
        " -c log_min_duration_statement=3000 -c log_lock_waits=on" +
        " -c shared_preload_libraries=pg_stat_statements,auto_explain" +
        " -c auto_explain.log_min_duration=3000 -c auto_explain.log_analyze=on -c auto_explain.log_buffers=on" +
        ` -c dynamic_library_path='${libDir}'`,
      "start",
    ]);
  }
  if (!(await waitForServer())) {
    throw new Error(`PostgreSQL (perf) did not become reachable on port ${PERF_PG_PORT}`);
  }
  const postgres = (await import("postgres")).default;
  const admin = postgres(PERF_PG_CONNECTION, { max: 1 });
  try {
    const exists = await admin`select 1 as ok from pg_database where datname = ${PERF_DB_NAME}`;
    if (exists.length === 0) await admin`create database ${admin(PERF_DB_NAME)}`;
  } finally {
    await admin.end();
  }
  return `postgres://micro@127.0.0.1:${PERF_PG_PORT}/${PERF_DB_NAME}`;
}

/** يوقف الخادم إن كان يعمل (البيانات تبقى في دليلها). */
export function stopPerfPg() {
  const pgdata = path.join(PERF_PG_DATA_DIR, "pgdata");
  if (!existsSync(path.join(pgdata, "PG_VERSION")) || !isRunning()) return;
  const res = spawnSync(bin("pg_ctl"), ["-D", pgdata, "-m", "fast", "stop"], { encoding: "utf8" });
  if (res.status !== 0) console.error(res.stderr);
}

/** اتصال صيانة (قاعدة postgres) لإنشاء قاعدة القياس أو إسقاطها. */
export async function withAdminPg(fn) {
  const postgres = (await import("postgres")).default;
  const admin = postgres(PERF_PG_CONNECTION, { max: 1 });
  try {
    return await fn(admin);
  } finally {
    await admin.end();
  }
}
