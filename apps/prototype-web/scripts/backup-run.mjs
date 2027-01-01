#!/usr/bin/env node
/**
 * أمر النسخ الليلي المشفّر — يُشغَّل على آلة GitHub Actions في المستودع الخاص،
 * لا في العامل (أمر النسخ الليلي المشفّر — الأمر الثاني، البند 2، 2/1/2027).
 *
 * ما يفعله، بالترتيب:
 *  1. يقرأ الإعدادات من البيئة؛ إن نقص أحدها يسمّيه ويخرج بـ2 قبل أي اتصال
 *     (لا يطبع قيمة أي إعداد قط).
 *  2. يتحقق من المفتاح العام، ويفتح اتصالاً واحداً بالقاعدة، وينشئ محوّلين
 *     S3 (وعاء النسخ ووعاء الصور) موقّعين بـAWS Signature Version 4.
 *  3. يستدعي وحدة النسخ نفسها التي كانت في العامل (`runNightlyBackup`): معاملة
 *     واحدة REPEATABLE READ للقراءة فقط، البيان آخراً، نسخة واحدة في اليوم
 *     الأردني، تنظيف 30 يوماً وآخر 7 جيدة، وحالة النسخ في القاعدة.
 *  4. إن كان تشغيل آخر يمسك القفل ينتظر ويعيد الفحص؛ ولا يخرج بـ0 إلا إذا
 *     كانت هناك نسخة جيدة مسجّلة لهذا اليوم.
 *
 * المخرج أرقام وأحجام وأوقات فقط. المخرج 0 = توجد نسخة جيدة لهذا اليوم؛
 * 1 = لا توجد نسخة جيدة (أو نسخة مشكوك فيها)؛ 2 = إعداد ناقص أو غير صالح.
 * رسائل الخطأ تمرّ على كاشف يحجب كل قيمة سرّية وعنوان قبل الطباعة.
 *
 * الإعدادات: MICRO_BACKUP_DB_URL، MICRO_BACKUP_R2_ENDPOINT،
 * MICRO_BACKUP_R2_ACCESS_KEY_ID، MICRO_BACKUP_R2_SECRET_ACCESS_KEY،
 * MICRO_BACKUP_MEDIA_BUCKET، MICRO_BACKUP_BUCKET، MICRO_BACKUP_PUBLIC_KEY.
 */
import process from "node:process";
import { pathToFileURL } from "node:url";
import postgres from "postgres";
import { ammanDateString } from "../worker/clock.ts";
import { PgDb } from "../worker/db/pg.ts";
import { importBackupPublicKey } from "../worker/application/backup/backupCrypto.ts";
import { readBackupState, runNightlyBackup } from "../worker/application/backup/backupRun.ts";
import { createS3Bucket } from "./backup-s3.mjs";

export const EXIT = Object.freeze({ good: 0, failed: 1, settings: 2 });

/** أسماء الإعدادات — وحدها تُطبع عند النقص. */
export const SETTING = Object.freeze({
  dbUrl: "MICRO_BACKUP_DB_URL",
  endpoint: "MICRO_BACKUP_R2_ENDPOINT",
  accessKeyId: "MICRO_BACKUP_R2_ACCESS_KEY_ID",
  secretAccessKey: "MICRO_BACKUP_R2_SECRET_ACCESS_KEY",
  mediaBucket: "MICRO_BACKUP_MEDIA_BUCKET",
  bucket: "MICRO_BACKUP_BUCKET",
  publicKey: "MICRO_BACKUP_PUBLIC_KEY",
});

const WAIT_TOTAL_MS = 10 * 60 * 1000;
const WAIT_STEPS_MS = [2_000, 4_000, 8_000, 16_000, 32_000];

/** يقرأ الإعدادات؛ يسمّي الناقص منها ولا يذكر أي قيمة. */
export function readSettings(env) {
  const values = {};
  const missing = [];
  for (const [field, name] of Object.entries(SETTING)) {
    const value = (env[name] ?? "").trim();
    if (value === "") missing.push(name);
    values[field] = value;
  }
  return missing.length === 0 ? { ok: true, values } : { ok: false, missing };
}

/** كاشف يُطبَّق على كل نص يُطبع: قيم الإعدادات والعنوان والمضيف تُستبدل بـ***. */
export function redactor(secretValues) {
  const parts = new Set();
  for (const value of secretValues) {
    if (value.length < 4) continue;
    parts.add(value);
    try {
      const url = new URL(value);
      for (const piece of [
        url.host,
        url.hostname,
        url.port,
        url.pathname.slice(1),
        decodeURIComponent(url.username),
        decodeURIComponent(url.password),
      ]) {
        if (piece && piece.length >= 3) parts.add(piece);
      }
    } catch {
      /* ليس عنواناً */
    }
  }
  const ordered = [...parts].sort((left, right) => right.length - left.length);
  return text => {
    let out = String(text);
    for (const piece of ordered) out = out.split(piece).join("***");
    // كل عنوان قاعدة أو IPv4 لم يكن في الإعدادات (رسائل التعريف) يُحجب أيضاً.
    return out
      .replace(/\bpostgres(?:ql)?:\/\/\S*/gi, "***")
      .replace(/\b\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?\b/g, "***");
  };
}

function describeError(hide, error) {
  const name = error instanceof Error ? error.name : typeof error;
  const code =
    typeof error?.code === "string" || typeof error?.code === "number"
      ? ` (${hide(String(error.code))})`
      : "";
  const message = error instanceof Error ? hide(error.message) : hide(String(error));
  return `${name}${code}: ${message}`;
}

const iso = milliseconds => new Date(milliseconds).toISOString();

/** يصيغ تقرير النجاح: أرقام وأحجام وأوقات فقط. */
export function reportResult(result, state, startedAt, now = Date.now) {
  const lines = [];
  if (result.status === "done") {
    lines.push(
      `تمّت النسخة: اليوم الأردني ${result.day} — الأجزاء ${result.parts} — الصفوف ${result.rows} — الحجم ${result.bytes} بايت — المدة ${result.seconds} ثانية.`,
    );
  } else {
    const last = state.lastGood;
    lines.push(
      `تُخطّي: توجد نسخة جيدة لهذا اليوم (${result.day})` +
        (last ? ` — آخر نسخة جيدة ${iso(last.finishedAt)} — ${last.rows} صفّاً — ${last.bytes} بايت.` : "."),
    );
  }
  if (result.photos) {
    lines.push(
      `الصور: الحية ${result.photos.live} — المنسوخة ${result.photos.copied} — المتبقية ${result.photos.pending} — الفاشلة ${result.photos.failed}.`,
    );
  }
  lines.push(`النتيجة: توجد نسخة جيدة لهذا اليوم. المجموع ${((now() - startedAt) / 1000).toFixed(1)} ثانية.`);
  return lines;
}

/**
 * التشغيل الكامل. يعيد { code, lines } بلا أي قيمة سرّية؛ `log` يستقبل سطر
 * النجاح و`warn` سطر الفشل. يُختبر بحقن الإعدادات والساعة والانتظار.
 */
export async function runBackupCommand({
  env = process.env,
  say = line => process.stdout.write(`${line}\n`),
  warn = line => process.stderr.write(`${line}\n`),
  now = () => Date.now(),
  sleep = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds)),
  fetch = globalThis.fetch,
}) {
  const startedAt = now();
  const settings = readSettings(env);
  if (!settings.ok) {
    for (const name of settings.missing) warn(`إعداد ناقص: ${name}`);
    warn("النتيجة: لا توجد نسخة جديدة — الإعدادات غير مكتملة.");
    return { code: EXIT.settings };
  }
  const values = settings.values;
  const hide = redactor(Object.values(values));
  let sql;
  try {
    try {
      await importBackupPublicKey(values.publicKey);
    } catch {
      warn(`إعداد غير صالح: ${SETTING.publicKey} (ليس مفتاحاً عاماً بصيغة PEM)`);
      return { code: EXIT.settings };
    }
    // اتصال واحد: كل مرحلة تستعمل اتصال المعاملة نفسه (انظر backupRun.ts).
    sql = postgres(values.dbUrl, { max: 1, onnotice: () => {}, connect_timeout: 30 });
    const db = new PgDb(sql);
    const common = {
      endpoint: values.endpoint,
      accessKeyId: values.accessKeyId,
      secretAccessKey: values.secretAccessKey,
      fetch,
      now,
    };
    const backupEnv = {
      MEDIA: createS3Bucket({ ...common, bucket: values.mediaBucket }),
      BACKUPS: createS3Bucket({ ...common, bucket: values.bucket }),
      BACKUP_PUBLIC_KEY: values.publicKey,
    };
    say(`النسخة الليلية: البدء ${iso(startedAt)} — اليوم الأردني ${ammanDateString(startedAt)}`);
    let waitedMs = 0;
    let doubtfulChecks = 0;
    for (let step = 0; ; step += 1) {
      let result;
      try {
        result = await runNightlyBackup(backupEnv, db, now());
      } catch (error) {
        warn(`فشل النسخ: ${describeError(hide, error)}`);
        warn("النتيجة: لا توجد نسخة جيدة من هذا التشغيل.");
        return { code: EXIT.failed };
      }
      if (result.status === "not_configured") {
        warn("فشل النسخ: الإعدادات لم تكتمل داخل وحدة النسخ.");
        return { code: EXIT.failed };
      }
      if (result.status === "skipped" && result.reason === "manifest_without_state") {
        // بيان على الوعاء بلا سجل في الحالة: غالباً تشغيل آخر أنهى البيان للتو ولم يكتب
        // حالته — ننتظر قليلاً ونعيد؛ فإن استمر فنتيجة رفع غير واضحة في تشغيل سابق
        // (نسخة مشكوك فيها) وفشل صريح.
        if (doubtfulChecks >= 3) {
          warn(
            "فشل النسخ: يوجد بيان لهذا اليوم على الوعاء دون أن تسجّله الحالة — نسخة مشكوك فيها (نتيجة رفع غير واضحة في تشغيل سابق).",
          );
          warn("النتيجة: لا تُعدّ نسخة هذا اليوم جيدة.");
          return { code: EXIT.failed };
        }
        doubtfulChecks += 1;
        await sleep(2000);
        continue;
      }
      if (result.status === "skipped" && result.reason === "already_running") {
        if (waitedMs >= WAIT_TOTAL_MS) {
          warn("فشل النسخ: تشغيل آخر ما زال يمسك قفل النسخ ولم تُؤكَّد نسخة جيدة.");
          return { code: EXIT.failed };
        }
        const pause = WAIT_STEPS_MS[Math.min(step, WAIT_STEPS_MS.length - 1)];
        waitedMs += pause;
        await sleep(pause);
        continue;
      }
      const state = await readBackupState(db);
      if (state.lastGood?.day !== result.day) {
        // لا يصل هنا إلا إذا خرق أحد هذا العقد؛ يبقى الفشل صريحاً.
        warn("فشل النسخ: النتيجة تقول إن اليوم له نسخة والحالة لا تسجّلها.");
        return { code: EXIT.failed };
      }
      for (const line of reportResult(result, state, startedAt, now)) say(line);
      return { code: EXIT.good };
    }
  } catch (error) {
    warn(`فشل النسخ: ${describeError(hide, error)}`);
    warn("النتيجة: لا توجد نسخة جيدة من هذا التشغيل.");
    return { code: EXIT.failed };
  } finally {
    await sql?.end({ timeout: 5 }).catch(() => undefined);
  }
}

async function main() {
  const guard = error => {
    process.stderr.write(`فشل غير متوقع: ${error instanceof Error ? error.name : "error"}\n`);
    process.exit(EXIT.failed);
  };
  process.on("unhandledRejection", guard);
  process.on("uncaughtException", guard);
  const { code } = await runBackupCommand({});
  process.exit(code);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
