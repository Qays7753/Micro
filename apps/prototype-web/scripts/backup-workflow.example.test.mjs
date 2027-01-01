/**
 * اختبار قالب سير عمل النسخ — البند 4 من الأمر الثاني (2/1/2027):
 *  - يُقرأ كـYAML صحيح (بمحلّل YAML الذي يحمله Vite، أحد اعتمادات التطبيق
 *    المعلنة — بلا إضافة أي اعتماد جديد).
 *  - ليلي على 23:40 UTC مع زر تشغيل يدوي، وأقل صلاحيات (لا شيء)، وحد 20 دقيقة،
 *    وبلا حفظ أي مخرجات (artifacts).
 *  - تنزيل Micro مثبَّت على التزام كامل (40 خانة) لا على فرع، وبلا حفظ بيانات
 *    اعتماد.
 *  - الأسرار تُمرَّر إلى خطوة النسخ وحدها، بأسمائها فقط (أسماء الإعدادات نفسها
 *    التي يقرأها الأمر)، ولا قيمة ولا عنوان في الملف.
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { SETTING } from "./backup-run.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const templatePath = path.join(here, "..", "..", "..", "docs", "operations", "backup-workflow.example.yml");
const text = readFileSync(templatePath, "utf8");

/** محلّل YAML من اعتمادات Vite المعلنة — إن تغيّرت اختفت، يفشل الاختبار بصوت عالٍ. */
function yamlParser() {
  const viteRequire = createRequire(import.meta.resolve("vite/package.json"));
  const parser = viteRequire("yaml");
  return parser.parse;
}

const SETTING_NAMES = Object.values(SETTING);

function walk(value, visit) {
  if (Array.isArray(value)) {
    for (const item of value) walk(item, visit);
  } else if (value !== null && typeof value === "object") {
    for (const [key, item] of Object.entries(value)) {
      visit(key, item, value);
      walk(item, visit);
    }
  }
}

it("القالب يُقرأ كـYAML صحيح ويجتمع فيه ما يشترطه الأمر", () => {
  const workflow = yamlParser()(text);
  expect(workflow.name).toBe("nightly-encrypted-backup");
  expect(workflow.on.schedule).toEqual([{ cron: "40 23 * * *" }]);
  expect(workflow.on.workflow_dispatch).toEqual({});
  // أقل صلاحيات: لا شيء.
  expect(workflow.permissions ?? {}).toEqual({});
  const permissionsMentioned = Object.keys(workflow.permissions ?? {});
  expect(permissionsMentioned).toEqual([]);
  expect(workflow.concurrency).toEqual({ group: "nightly-encrypted-backup", "cancel-in-progress": false });
  const jobs = Object.values(workflow.jobs);
  expect(jobs).toHaveLength(1);
  expect(jobs[0]["timeout-minutes"]).toBe(20);
  // لا حفظ مخرجات ولا رفع ملفات.
  const uses = [];
  walk(workflow, (key, item) => {
    if (key === "uses" && typeof item === "string") uses.push(item);
  });
  expect(uses.some(name => /upload-artifact|download-artifact|cache@/.test(name))).toBe(false);
  expect(text).not.toMatch(/artifact/i);
});

it("تنزيل Micro مثبَّت على التزام كامل لا على فرع، وبلا حفظ بيانات اعتماد", () => {
  const workflow = yamlParser()(text);
  const steps = Object.values(workflow.jobs)[0].steps;
  const checkout = steps.find(step => typeof step.uses === "string" && step.uses.startsWith("actions/checkout@"));
  expect(checkout).toBeDefined();
  expect(checkout.with.repository).toBe("Qays7753/Micro");
  // أربعون خانة ست عشرية: التزام لا فرع.
  expect(checkout.with.ref).toMatch(/^[0-9a-f]{40}$/);
  expect(checkout.with["persist-credentials"]).toBe(false);
  // الأفعال الخارجية مثبَّتة على التزامات كاملة أيضاً.
  for (const step of steps) {
    if (typeof step.uses === "string") expect(step.uses).toMatch(/@[0-9a-f]{40}$/);
  }
});

it("الأسرار تُمرَّر إلى خطوة النسخ وحدها وبأسمائها فقط — أسماء الإعدادات التي يقرأها الأمر — ولا قيمة في الملف", () => {
  const workflow = yamlParser()(text);
  const steps = Object.values(workflow.jobs)[0].steps;
  const withSecrets = steps.filter(step => JSON.stringify(step).includes("secrets."));
  expect(withSecrets).toHaveLength(1);
  const backupStep = withSecrets[0];
  expect(backupStep.run).toBe("node apps/prototype-web/scripts/backup-run.mjs");
  expect(Object.keys(backupStep.env).sort()).toEqual([...SETTING_NAMES].sort());
  for (const [name, value] of Object.entries(backupStep.env)) {
    expect(value, name).toBe(`\${{ secrets.${name} }}`);
  }
  // كل ذكر لسِرّ في النص هو اسم بين قوسين مزدوجة، ولا غيره.
  const secretMentions = [...text.matchAll(/\$\{\{\s*secrets\.([A-Za-z0-9_]+)\s*\}\}/g)].map(match => match[1]);
  expect([...new Set(secretMentions)].sort()).toEqual([...SETTING_NAMES].sort());
  // وكل ذكر لـ«secrets.» في النص داخل هذه الأقواس (لا ذكر آخر بصيغة مختلفة).
  expect((text.match(/secrets\./g) ?? []).length).toBe(secretMentions.length);
  // لا قيمة ولا عنوان ولا بيانات اعتماد في القالب: فاحص الأسرار نفسه نظيف.
  expect(text).not.toMatch(/postgres(ql)?:\/\//);
  expect(text).not.toMatch(/https?:\/\/[^\s"']*@/);
  expect(text).not.toMatch(/\b\d{1,3}(?:\.\d{1,3}){3}\b/);
  expect(text).not.toMatch(/r2\.cloudflarestorage\.com/);
  expect(text).not.toMatch(/neon\.tech/);
  // الملف خارج مجلد سير العمل في هذا المستودع العام.
  expect(templatePath.includes(`${path.sep}.github${path.sep}workflows${path.sep}`)).toBe(false);
});
