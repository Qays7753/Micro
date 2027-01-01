/**
 * بند 3 من الأمر الثاني للنسخ الليلي المشفّر (2/1/2027) — العامل لا ينسخ:
 * اختبار أن الوحدات الثقيلة (اللقطة، التشفير، الصور، التنظيف، الاستعادة،
 * التشغيل) لا تُحمل في حزمة العامل إطلاقاً — تُستعمل بأمر Node وحده.
 *
 * يُقرأ رسم الاستيراد الفعلي من مدخل العامل (`worker/index.ts`) ملفاً ملفاً،
 * فأي استيراد جديد لوحدة ثقيلة — مباشراً أو عبر ملف آخر — يفشل هنا قبل أن
 * يكبر حجم الحزمة. مقاسات الحزمة قبل/بعد في سجل العمل.
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const WORKER_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** الوحدات التي لا يجوز أن تصلها حزمة العامل. */
const HEAVY = [
  "application/backup/backupRun.ts",
  "application/backup/dbSnapshot.ts",
  "application/backup/dbPaging.ts",
  "application/backup/backupCrypto.ts",
  "application/backup/backupPhotos.ts",
  "application/backup/backupRetention.ts",
  "application/backup/restoreCore.ts",
  "application/backup/restoreReport.ts",
];

/** استيراد فعلي (وقت التشغيل) — `import type` يُمحى عند البناء فلا يدخل الحزمة. */
const IMPORT = /(?:import|export)\s+(?!type\b)(?:[^"']*?\sfrom\s+)?["'](\.{1,2}\/[^"']+)["']/g;

function resolveImport(fromFile: string, specifier: string): string | null {
  const base = path.resolve(path.dirname(fromFile), specifier);
  for (const candidate of [base, `${base}.ts`, path.join(base, "index.ts")]) {
    if (existsSync(candidate) && candidate.endsWith(".ts")) return candidate;
  }
  return null;
}

function reachableTypes(entry: string): Set<string> {
  const seen = new Set<string>();
  const queue = [entry];
  while (queue.length > 0) {
    const file = queue.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    const source = readFileSync(file, "utf8");
    for (const match of source.matchAll(IMPORT)) {
      const target = match[1] === undefined ? null : resolveImport(file, match[1]);
      if (target !== null) queue.push(target);
    }
  }
  return seen;
}

it("الوحدات الثقيلة للنسخ غير قابلة للوصول من مدخل العامل (رسم الاستيراد الفعلي)", () => {
  const reachable = reachableTypes(path.join(WORKER_ROOT, "index.ts"));
  const relative = [...reachable].map(file => path.relative(WORKER_ROOT, file).split(path.sep).join("/"));
  // الرسم يُقرأ فعلاً: فيه ملفات العامل وملفات الحالة والتحذير الخفيفة.
  expect(relative).toContain("application/backup/backupWarn.ts");
  expect(relative).toContain("application/backup/backupState.ts");
  for (const heavy of HEAVY) expect(relative, heavy).not.toContain(heavy);
});

it("عبارات النسخ الثقيلة لا توجد في مصادر ما يستورده العامل من مجلد النسخ", () => {
  const reachable = [...reachableTypes(path.join(WORKER_ROOT, "index.ts"))].filter(file =>
    file.includes(`${path.sep}application${path.sep}backup${path.sep}`),
  );
  expect(reachable.length).toBeGreaterThan(0);
  for (const file of reachable) {
    const source = readFileSync(file, "utf8");
    expect(source, path.basename(file)).not.toContain("pg_try_advisory_lock");
    expect(source, path.basename(file)).not.toContain("AES-GCM");
    expect(source, path.basename(file)).not.toContain("sealObject");
  }
});
