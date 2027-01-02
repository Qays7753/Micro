/** ف38 (أمر «أقسام خارج نماذج المال» 2/1/2027): نص ترحيل 0062 للاختبار —
 * يُعاد تطبيقه بعد اختبار «قبل الترحيل» فلا يعتمد ترتيب الاختبارات. */
import { readFileSync } from "node:fs";
import path from "node:path";

export const MIGRATION_0062_SQL = readFileSync(
  path.join(import.meta.dirname, "..", "db", "migrations-pg", "0062_problem_report_number.sql"),
  "utf8",
);
