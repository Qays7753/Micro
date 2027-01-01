#!/usr/bin/env node
/**
 * استعادة نسخة مشفّرة إلى قاعدة بيانات **فارغة ومهجّرة** — بند 6 من أمر النسخ
 * الليلي المشفّر (الوكيل 2، 1/1/2027). يُشغَّل **على آلة الشخص** لا من التطبيق:
 *
 *   MICRO_RESTORE_CONFIRM=1 MICRO_RESTORE_DB_URL='<عنوان قاعدة فارغة مهجّرة>' \
 *   node scripts/backup-restore.mjs --folder <مجلد النسخة> --key <ملف المفتاح الخاص>
 *
 * السلوك:
 *  1. البوابة فاشلة مغلقة: لا يعمل دون المتغيرين الصريحين؛ العنوان يُقرأ من
 *     البيئة فقط، ولا يُطبع ولا أي جزء منه في أي مخرج (نجاحاً أو فشلاً).
 *  2. يفك تشفير البيان (`m`) بالمفتاح الخاص؛ فإن لم يكن المفتاح صاحب بصمة
 *     النسخة رفض صراحة. يتحقق من كل جزء (`p/NNNN`) ببصمته في البيان بعد فك
 *     التشفير — أي بايت متغيّر يوقف الاستعادة قبل لمس القاعدة.
 *  3. يرفض قاعدة فيها بيانات (أي صف في جدول لا تزرعه الترحيلات) وهدفًا ينقصه
 *     ترحيل أو عمود — قبل أي كتابة.
 *  4. يستعيد كل الجداول في **معاملة واحدة**، ويعيد ضبط المتتاليات، ويعيد كل
 *     قيد إلى حالته؛ أي خطأ يرجع القاعدة كما كانت.
 *  5. يطبع جدول العدود (البيان مقابل القاعدة) ومجاميع الصناديق والأعمدة
 *     المالية مقابل البيان، ويخرج 0 فقط إذا تطابق كل شيء.
 * يحتاج Node 22.18 أو أحدث. لا يلمس Cloudflare ولا أي خدمة.
 */

import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import postgres from "postgres";
import {
  BackupCryptoError,
  gunzip,
  importBackupPrivateKey,
  openObject,
  sha256Hex,
} from "../worker/application/backup/backupCrypto.ts";
import {
  RestoreRefused,
  restoreIntoDatabase,
  seedTablesIn,
} from "../worker/application/backup/restoreCore.ts";

const USAGE =
  "الاستعمال: MICRO_RESTORE_CONFIRM=1 MICRO_RESTORE_DB_URL='<عنوان قاعدة فارغة مهجّرة>' " +
  "node scripts/backup-restore.mjs --folder <مجلد النسخة> --key <ملف المفتاح الخاص>";

const migrationsDir = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "worker",
  "db",
  "migrations-pg",
);

function argument(name) {
  const index = process.argv.indexOf(name);
  return index === -1 || process.argv[index + 1] === undefined ? null : process.argv[index + 1];
}

/** جداول الزرع من ملفات الترحيلات في هذا المستودع (الجاري منه الاستعادة). */
export function seedTablesFromRepo() {
  const files = readdirSync(migrationsDir)
    .filter(name => name.endsWith(".sql"))
    .sort();
  return seedTablesIn(files.map(file => readFileSync(path.join(migrationsDir, file), "utf8")));
}

/** يقرأ النسخة من المجلد ويفك تشفيرها كاملة — أو يرفض. */
export async function readBackupFolder(folder, privateKey) {
  const manifestBytes = new Uint8Array(readFileSync(path.join(folder, "m")));
  // فك البيان هو فحص المفتاح: مفتاح آخر لا يفك غلاف مفتاح البيان (wrong_key).
  const opened = await openObject(manifestBytes, privateKey).catch(error => {
    if (error instanceof BackupCryptoError && error.code === "wrong_key") throw new Error("wrong_key");
    throw new Error("bad_manifest");
  });
  const manifest = JSON.parse(new TextDecoder().decode(await gunzip(opened.plaintext)));
  if (
    manifest.format !== "micro-backup/1" ||
    typeof manifest.backupId !== "string" ||
    !Array.isArray(manifest.parts)
  ) {
    throw new Error("bad_manifest");
  }
  const linesByTable = new Map();
  for (const part of manifest.parts) {
    const bytes = new Uint8Array(readFileSync(path.join(folder, "p", String(part.n).padStart(4, "0"))));
    const plain = await gunzip((await openObject(bytes, privateKey)).plaintext);
    if ((await sha256Hex(plain)) !== part.sha256 || plain.length !== part.plainBytes)
      throw new Error(`bad_part:${part.n}`);
    const text = new TextDecoder().decode(plain);
    const lines = text.split("\n").filter(line => line.length > 0);
    if (lines.length !== part.rows) throw new Error(`bad_part_rows:${part.n}`);
    const existing = linesByTable.get(part.table) ?? [];
    existing.push(...lines);
    linesByTable.set(part.table, existing);
  }
  const unexpected = readdirSync(path.join(folder, "p")).filter(
    name => !manifest.parts.some(part => String(part.n).padStart(4, "0") === name),
  );
  if (unexpected.length > 0) throw new Error("unexpected_parts");
  const manifestRows = {};
  for (const table of manifest.tables) manifestRows[table.name] = table.rows;
  const pages = (async function* () {
    for (const [table, lines] of linesByTable) yield { table, lines };
  })();
  return { manifest, manifestRows, pages };
}

/** فلس إلى نص بالدينار: 123456 → «1234.560». */
export function filsToText(fils) {
  const negative = fils.startsWith("-");
  const digits = negative ? fils.slice(1) : fils;
  const padded = digits.padStart(4, "0");
  return `${negative ? "-" : ""}${padded.slice(0, -3)}.${padded.slice(-3)}`;
}

/** يطبع التقرير بالعربية ويعيد true إن تطابق كل شيء مع البيان. */
export function printReport(report) {
  const out = [];
  out.push(`الجداول: ${report.tables.length} — المتطابقة ${report.tablesEqual}.`);
  out.push(`الصفوف: في البيان ${report.rowsInManifest} — في القاعدة ${report.rowsRestored}.`);
  const unequal = report.tables.filter(table => !table.equal);
  for (const table of unequal.slice(0, 20)) {
    out.push(`  اختلاف: ${table.name} — البيان ${table.manifestRows} والقاعدة ${table.restoredRows}`);
  }
  out.push(`صفوف مرجعية استُبدلت بنسخة البيان: ${report.replacedRows}.`);
  out.push(`صفوف مرجعية كانت في الهدف وليست في البيان فغادرت: ${report.prunedSeedRows}.`);
  out.push(
    `المجاميع المالية: فُحصت ${report.totals.checked} — ${report.totals.equal ? "كلها مطابقة." : "فيها اختلاف!"}`,
  );
  for (const row of report.totals.mismatches.slice(0, 20)) {
    out.push(
      `  اختلاف: ${row.table}.${row.column} — البيان ${row.manifest ?? "—"} والقاعدة ${row.restored ?? "—"}`,
    );
  }
  const kindText = kind =>
    kind === "cash" ? "الصندوق النقدي" : kind === "account" ? "صندوق الحساب" : "صندوق";
  out.push(
    `مجاميع الصناديق: ${report.boxes.rows.length} — ${report.boxes.equal ? "كلها مطابقة." : "فيها اختلاف!"}`,
  );
  for (const row of report.boxes.rows) {
    const mark = row.manifest === row.restored ? "✓" : "✗";
    out.push(
      `  ${mark} ${kindText(row.kind)}: البيان ${filsToText(row.manifest)} — القاعدة ${row.restored === null ? "—" : filsToText(row.restored)}`,
    );
  }
  const restoredSequences = report.sequences.filter(sequence => sequence.action === "restored").length;
  const raised = report.sequences.filter(sequence => sequence.action === "raised_to_max").length;
  out.push(`المتتاليات: أُعيدت ${restoredSequences} كما كانت، ورُفعت ${raised} إلى أكبر قيمة في عمودها.`);
  out.push(`الترحيلات: في البيان ${report.migrations.manifest} — في الهدف ${report.migrations.target}.`);
  const equal =
    report.tablesEqual === report.tables.length &&
    report.totals.equal &&
    report.boxes.equal &&
    report.rowsInManifest === report.rowsRestored;
  out.push(
    equal
      ? "النتيجة: القاعدة المستعادة تطابق البيان بالكامل. ✅"
      : "النتيجة: في اختلاف عن البيان — راجعه. ⚠️",
  );
  process.stdout.write(out.join("\n") + "\n");
  return equal;
}

async function main() {
  const folder = argument("--folder");
  const keyPath = argument("--key");
  if (process.env.MICRO_RESTORE_CONFIRM !== "1" || !process.env.MICRO_RESTORE_DB_URL) {
    process.stderr.write(
      "الاستعادة تحتاج MICRO_RESTORE_CONFIRM=1 وMICRO_RESTORE_DB_URL في البيئة (عنوان قاعدة فارغة مهجّرة).\n",
    );
    return 2;
  }
  if (folder === null || keyPath === null) {
    process.stderr.write(USAGE + "\n");
    return 2;
  }
  const url = process.env.MICRO_RESTORE_DB_URL;
  let sql;
  try {
    const privateKey = await importBackupPrivateKey(readFileSync(keyPath, "utf8"));
    const { manifest, manifestRows, pages } = await readBackupFolder(folder, privateKey);
    sql = postgres(url, { max: 1, connect_timeout: 10 });
    const report = await restoreIntoDatabase(sql, manifest.catalog, manifestRows, pages, {
      chunkRows: 1000,
      seedTables: seedTablesFromRepo(),
    });
    return printReport(report) ? 0 : 1;
  } catch (error) {
    if (error instanceof RestoreRefused) {
      process.stderr.write(`رُفضت الاستعادة (${error.reason}): ${error.detail} — لم تتغير القاعدة.\n`);
      return 1;
    }
    if (error instanceof Error && error.message === "wrong_key") {
      process.stderr.write(
        "رُفضت الاستعادة: المفتاح الخاص لا يطابق هذه النسخة (بصمة مختلفة). لم تتغير القاعدة.\n",
      );
      return 1;
    }
    if (
      error instanceof BackupCryptoError ||
      (error instanceof Error && /^(bad_part|bad_manifest|unexpected_parts|ENOENT)/.test(error.message))
    ) {
      process.stderr.write(
        "رُفضت الاستعادة: مجلد النسخة ناقص أو تالف (بيان أو جزء لا يطابق بصمته). لم تتغير القاعدة.\n",
      );
      return 1;
    }
    // اسم الخطأ ورمزه فقط — لا رسالة خام قد تحمل تفاصيل الاتصال.
    const name = error instanceof Error ? error.name : "خطأ غير معروف";
    const code =
      typeof error?.code === "string" && /^[0-9A-Z]{5}$/.test(error.code) ? ` (رمز ${error.code})` : "";
    process.stderr.write(`فشلت الاستعادة ولم تتغير القاعدة: ${name}${code}.\n`);
    return 1;
  } finally {
    if (sql !== undefined) await sql.end({ timeout: 2 });
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main()
    .then(code => process.exit(code))
    .catch(() => {
      process.stderr.write("فشلت الاستعادة ولم تتغير القاعدة.\n");
      process.exit(1);
    });
}
