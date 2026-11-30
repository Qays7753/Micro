#!/usr/bin/env node
/**
 * H2 (أمر المالك — «مسح بيانات مانج للتجربة»): سكربت يدوي مسح كل بيانات
 * مانج (المرحلة ٢) لحساب واحد على قاعدة بيانات. ليس زرًا بالواجهة ولا
 * مسار API — تشغيل يدوي صريح فقط، ويرفض العمل كليًا (فشل مغلق: لا اتصال
 * بالقاعدة أصلًا) ما لم يُضبط MANAGE_ALLOW_TEST_RESET=1 صراحةً.
 *
 * آلية المسح حصرًا: خطاف الحذف الموثق §14.6 من
 * worker/application/manage/exportDelete.ts — تصدير أولًا (الظرف الكامل +
 * المعاينة SHA-256) ثم deleteManageProject بالمعاينة المتطابقة، فلا منطق
 * حذف جديد هنا إطلاقًا. الخطاف نفسه هو المسار الوحيد المسموح لمسح صفوف
 * القيد: يعطّل حوارس append-only داخل معاملته الواحدة، يمسح عائلات §3
 * الثلاث عشرة بترتيب FK آمن + صف المشروع نفسه، ثم يعيد تسليح الحوارس
 * قبل الالتزام — وأي فشل يُرجع كل شيء (بما فيه الـDDL).
 *
 * التشغيل (من جذر المستودع — Node ≥ 22.18 كما في .nvmrc لفك أنواع TS
 * تلقائيًا عند استيراد exportDelete.ts):
 *   MANAGE_ALLOW_TEST_RESET=1 \
 *   MANAGE_RESET_DATABASE_URL='postgresql://…' \
 *   node apps/prototype-web/scripts/manage-test-reset.mjs --account <معرف-الحساب-أو-الإيميل>
 *
 * المدخل: --account (أو وسيط موضعي) = معرف الحساب (network_identity.id)
 * أو الإيميل. الحساب يُحسم أولًا؛ والنسخ الاحتياطي لكل مشروع يُكتب إلى
 * --backup-dir (الافتراضي مجلد التشغيل) قبل الحذف بصيغة ظرف §14.6.
 *
 * الحدود البنيوية (يشهد لها اختبار السكربت
 * scripts/manage-test-reset.test.mjs):
 *  - يُصدر ويمسح مشروعات الحساب المحسوم وحده — صفوف الحساب نفسه وكل
 *    حساب آخر وكل بيانات غير مانج لا تُمسّ إطلاقًا.
 *  - صف الحساب (network_identity) باقٍ: هذا مسح بيانات مانج لا حذف حساب.
 *  - «بيانات مانج» هنا = عائلات §3 الثلاث عشرة + صف المشروع (كل ما
 *    تعيش عليه تجربة P-01)؛ صفوف مانج-المتصلة القديمة (v1:
 *    manage_owner_link/manage_record) نطاقها مساحة العمل لا الحساب،
 *    وخارج خطاف §14.6 — لا يمسّها السكربت.
 *  - رابط القاعدة يأتي من متغير البيئة فقط (لا يوضع في المستودع أبدًا).
 */
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";
import postgres from "postgres";
import {
  deleteManageProject,
  exportManageProject,
} from "../worker/application/manage/exportDelete.ts";

export const RESET_GUARD_ENV = "MANAGE_ALLOW_TEST_RESET";
export const RESET_DATABASE_URL_ENV = "MANAGE_RESET_DATABASE_URL";
export const RESET_GUARD_VALUE = "1";

/**
 * نتيجة الرفض/النجاح الموحّدة — كل شيء قابل للفحص دون مطبوعات:
 * { ok: boolean, refused?: string, message?: string,
 *   account?: {id, email},
 *   projects?: Array<{projectId, name, backupPath, deleted: Record<string, number>}> }
 */
/**
 * جوهر السكربت (المشغَّل يدويًا والمختبر معًا): يحسم الحساب، يصدّر كل
 * مشروعاته، ثم يمسحها بخطاف §14.6 — لا يفتح أي اتصال قبل بوابة المتغير.
 */
export async function runTestReset(options) {
  const env = options.env ?? process.env;
  // البوابة أولًا: فشل مغلق — بلا قيمة المتغير الصريحة لا اتصال إطلاقًا.
  if (env[RESET_GUARD_ENV] !== RESET_GUARD_VALUE) {
    return {
      ok: false,
      refused: "guard",
      message: `رفض: ${RESET_GUARD_ENV}!==1 — هذا سكربت مسح بيانات تجريبية يدوي، ولا يعمل إلا بوضعها صراحةً.`,
    };
  }
  const account = options.account?.trim();
  if (account === undefined || account.length === 0) {
    return { ok: false, refused: "account", message: "رفض: لا معرف حساب/إيميل — مرّر --account <الحساب>." };
  }
  const databaseUrl = options.databaseUrl ?? env[RESET_DATABASE_URL_ENV];
  if (databaseUrl === undefined || databaseUrl.length === 0) {
    return {
      ok: false,
      refused: "database_url",
      message: `رفض: ${RESET_DATABASE_URL_ENV} غير مضبوط — مرّر رابط postgres الكامل (مثالًا من لوحة تحكم Neon) في متغير البيئة، لا في المستودع.`,
    };
  }
  const sql = postgres(databaseUrl, { max: 1 });
  try {
    const identities = await sql`SELECT id, email, display_name FROM network_identity
                                  WHERE id = ${account} OR email = ${account}`;
    if (identities.length === 0) {
      return {
        ok: false,
        refused: "unknown_account",
        message: "رفض: لا حساب بهذا المعرف/الإيميل في network_identity.",
      };
    }
    if (identities.length > 1) {
      return {
        ok: false,
        refused: "ambiguous_account",
        message: `رفض: الإيميل نفسه لأكثر من حساب (${identities
          .map(i => i.id)
          .join("، ")}) — مرّر معرف الحساب (network_identity.id) تحديدًا.`,
      };
    }
    const identity = identities[0];
    const projects = await sql`SELECT id, name FROM project
                                WHERE owner_account_id = ${identity.id}
                                ORDER BY created_at`;
    if (projects.length === 0) {
      return {
        ok: true,
        account: { id: identity.id, email: identity.email },
        projects: [],
        message: "لا مشروع مانج لهذا الحساب — لا شيء يُمسح (الحساب أصلًا من الصفر).",
      };
    }
    const backupDir = options.backupDir ?? process.cwd();
    fs.mkdirSync(backupDir, { recursive: true });
    const results = [];
    for (const project of projects) {
      // §14.6 export-first: الظرف الكامل أولًا، والحذف يتحقق من المعاينة
      // داخل معاملته — لا يُمسح ما لم يُرَ قبلها.
      const { envelope, digest } = await exportManageProject(sql, project.id);
      const backupPath = path.join(
        backupDir,
        `manage-reset-backup-${project.id}-${Date.now()}.json`,
      );
      fs.writeFileSync(backupPath, JSON.stringify(envelope, null, 2), "utf8");
      const { deleted } = await deleteManageProject(sql, project.id, { expectedDigest: digest });
      results.push({ projectId: project.id, name: project.name, backupPath, deleted });
    }
    return { ok: true, account: { id: identity.id, email: identity.email }, projects: results };
  } finally {
    await sql.end();
  }
}

/** قراءة الوسائط: --account <قيمة> (أو وسيط موضعي) و--backup-dir <مسار>. */
function readArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--account" || arg === "-a") out.account = argv[i + 1];
    else if (arg === "--backup-dir") out.backupDir = argv[i + 1];
    else if (arg.startsWith("--account=")) out.account = arg.slice("--account=".length);
    else if (out.account === undefined && !arg.startsWith("--")) out.account = arg;
  }
  return out;
}

/** الواجهة اليدوية: الطباعة + كود الخروج (0 نجاح ولو بلا مشروع، 1 رفض/خطأ). */
export async function main() {
  const args = readArgs(process.argv.slice(2));
  try {
    const result = await runTestReset({ account: args.account, backupDir: args.backupDir });
    if (result.account !== undefined) {
      console.log(`الحساب: ${result.account.email} (${result.account.id})`);
    }
    if (result.ok !== true) {
      console.log(result.message ?? `رفض (${result.refused ?? "غير معروف"}).`);
      return 1;
    }
    if ((result.projects ?? []).length === 0) {
      console.log(result.message ?? "لا مشروع مانج لهذا الحساب — لا شيء يُمسح.");
      return 0;
    }
    for (const project of result.projects ?? []) {
      const total = Object.values(project.deleted).reduce((sum, n) => sum + n, 0);
      console.log(`مشروع «${project.name}» (${project.projectId}):`);
      console.log(`  النسخة الاحتياطية: ${project.backupPath}`);
      for (const [table, count] of Object.entries(project.deleted)) {
        console.log(`  - ${table}: ${count} صف`);
      }
      console.log(`  المجموع: ${total} صف (المشروع نفسه آخرها).`);
    }
    console.log("انتهى المسح — صف الحساب باقٍ؛ عد إلى التطبيق وستجد P-01 من الصفر.");
    return 0;
  } catch (error) {
    console.error(`فشل: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
}

/* التشغيل اليدوي فقط — تحت vitest لا يعمل main (استيراد الوحدة وحده). */
if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main();
}
