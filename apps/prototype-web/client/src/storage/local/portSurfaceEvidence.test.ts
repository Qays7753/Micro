/**
 * R11 W1b-6 / OD-PRESERVE (P-04 + P-01/P-02 method conformance): أدلة سطح
 * منفذ التخزين المحلي — العدّ والعضوية والثوابت، بلا أي تقسيم أو نقل.
 *
 * ما يثبته هذا الملف (الفجوة المقررة في بطاقة P-04):
 *  1) واجهة `PrototypeLocalStore` في `storage/local/types.ts` تحمل بالضبط
 *     35 توقيع طريقة — العدّ استخراج AST من المصدر نفسه (لا نسخ يدوي)،
 *     والقائمة المثبتة أدناه تطابقها عضويًا في الاتجاهين؛ أي إضافة/حذف
 *     يفشل الاختبار حتى إعادة إرساء موثقة (نمط راتشة، لا تعديل صامت).
 *     M6.1 (المرحلة ٦ — جرد الحذف، قرار D-7/IMPACT §3.3): إعادة إرساء موثقة
 *     نفس-الـPR — حذف عائلات مانج المالية القديمة (المسودات/الطلبات/
 *     المواعيد/الأحداث المالية/المبيعات المباشرة/مشتريات الموردين/الكاش/
 *     الأطراف/المخزون/الكتالوج/الوقت الفعلي/إقرارات العجز/مال المالك/
 *     التخصيص/الأصول/القروض/القروض المستلمة/المصروف المتكرر/الميزانيات/
 *     ملخصات الفترة واستكمال الحسابات) نقلت العدّ من 154 إلى 33؛ الباقي
 *     المخازن الثمانية المحفوظة ومساراتها فقط.
 *  2) محوّلا التخزين (IndexedDbLocalStore وMemoryLocalStore) يعرضان على
 *     نماذجهما بالضبط الأسماء لـ35 ذاتها — مطابقة السطح التنفيذية
 *     للعقد الكتابي (P-01/P-02 conformance).
 *  3) ثابتا الإصدار كما هما بالقيمة: localSchemaVersion = 42 و
 *     localExportVersion = 35 (محروسان بقرار مالك وdiff مزدوج — AGENTS §10؛ 35 منذ M6.1).
 *  4) حدّ الذاكرة الموثق (P-02): كل نسخة MemoryLocalStore حالة مستقلة
 *     بلا أي استمرارية — أدلة اختبارية صريحة لحدود السطح الذاكي.
 *
 * حدود صريحة: لا تقسيم ولا نقل ولا أي تعديل على types.ts أو المحوّلين —
 * هذا الملف قراءة وأدلة فقط. الملكية: مالك Micro؛ التراجع: حذف الملف وحده.
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

import { localSchemaVersion, localExportVersion } from "./types";
import { MemoryLocalStore } from "./MemoryLocalStore";
import { IndexedDbLocalStore } from "./IndexedDbLocalStore";

const TYPES_PATH = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "types.ts");

/** الجرد المثبت للـ35 طريقة (مرتب حرفيًا؛ إعادة الإرساء تتطلب توثيقًا بنفس الـPR).
 * أمر «شاشة اسأل مايكرو الأولى» ح7 (31/12/2026 — DOC-079/WS-277): طريقتان
 * لمخزن سجل اسأل القائم (deleteAskHistoryEntry لحذف محادثة، وclearAskHistory
 * لحذف كل محادثات حساب) بلا مخزن ولا فهرس جديد — 33 ← 35، بإعادة إرساء
 * موثقة نفس-الـPR.
 * M6.1 (المرحلة ٦ — جرد الحذف): أُزيلت عائلات مانج المالية القديمة بإعادة
 * إرساء موثقة نفس-الـPR (قرار D-7/IMPACT §3.3) — 154 ← 33. */
export const PINNED_PORT_METHODS: readonly string[] = [
  "abortReplacementIntent",
  "beginReplacementIntent",
  "clearAskHistory",
  "clearFormDrafts",
  "commitCostEstimateCreate",
  "commitPreferencesUpdate",
  "commitProfileCreate",
  "commitProfileRename",
  "commitReplacementIntent",
  "deleteAskHistoryEntry",
  "deleteCostEstimate",
  "deleteFormDraft",
  "deleteLocalSecurity",
  "getCommandReceipt",
  "getCostEstimate",
  "getDataGeneration",
  "getFormDraft",
  "getLocalSecurity",
  "getOwnerProfile",
  "getPreferences",
  "getProfile",
  "listAskHistory",
  "listCommandReceipts",
  "listCostEstimates",
  "listFormDrafts",
  "readRestoreProtection",
  "readSnapshot",
  "replaceSnapshot",
  "saveAskHistoryEntry",
  "saveCostEstimate",
  "saveFormDraft",
  "saveLocalSecurity",
  "saveOwnerProfile",
  "savePreferences",
  "saveProfile",
];

/** استخراج AST لأسماء طرق الواجهة من المصدر الحي (لا نسخ يدوي). */
interface SourceFileWithParseDiagnostics extends ts.SourceFile {
  /* خاصية داخلية حقيقية وقت التشغيل (يتحقق الماسح من صحة التحليل) لكنها
   * ليست على النوع العام ts.SourceFile — tsconfig التطبيق يرفض الوصول
   * المباشر (TS2339)، فهذه الواجهة الموصّفة موضعيًا هي المسار المكتوب
   * النوع نفسه دون أي إضعاف للفحص المغلق. */
  readonly parseDiagnostics?: readonly { readonly messageText: ts.DiagnosticMessageChain | string }[];
}

function extractInterfaceMethodNames(): string[] {
  const source = fs.readFileSync(TYPES_PATH, "utf8");
  const sourceFile = ts.createSourceFile(TYPES_PATH, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const parseDiagnostics = (sourceFile as SourceFileWithParseDiagnostics).parseDiagnostics ?? [];
  if (parseDiagnostics.length > 0) {
    throw new Error(
      `parse diagnostics in types.ts — fail-closed (first: ${parseDiagnostics[0].messageText})`,
    );
  }
  const names: string[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isInterfaceDeclaration(node) && node.name.text === "PrototypeLocalStore") {
      for (const member of node.members) {
        if (ts.isMethodSignature(member) && ts.isIdentifier(member.name)) names.push(member.name.text);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return names.sort();
}

function publicMethodNames(prototype: object): string[] {
  return Object.getOwnPropertyNames(prototype)
    .filter(
      name =>
        name !== "constructor" && typeof (prototype as never as Record<string, unknown>)[name] === "function",
    )
    .sort();
}

describe("P-04 — أدلة سطح منفذ التخزين المحلي (OD-PRESERVE؛ بلا تقسيم أو نقل)", () => {
  it("واجهة PrototypeLocalStore تحمل بالضبط 35 طريقة — والقائمة المثبتة مطابقة عضويًا في الاتجاهين", () => {
    const live = extractInterfaceMethodNames();
    expect(live).toHaveLength(35);
    expect(live).toEqual([...PINNED_PORT_METHODS]);
  });

  it("P-01: نموذج IndexedDbLocalStore يعرض بالضبط الأسماء لـ35 ذاتها (مطابقة السطح التنفيذية)", () => {
    expect(publicMethodNames(IndexedDbLocalStore.prototype)).toEqual([...PINNED_PORT_METHODS]);
  });

  it("P-02: نموذج MemoryLocalStore يعرض الأسماء لـ35 ذاتها + مساعد TS-private/protected موثق واحد فقط", () => {
    /* حدّ موثق: `private`/`protected` في TypeScript زمن ترجمة لا زمن تشغيل —
     * المساعد يظهر على النموذج؛ نثبته بالاسم فأي مساعد جديد (خاص أو عام)
     * يفشل الاختبار حتى توثيقه هنا — لا سطح خفي خلف العقد.
     * M6.1 (المرحلة ٦ — جرد الحذف): إعادة إرساء موثقة نفس-الـPR — حذف
     * عائلات مانج المالية القديمة أسقط مساعداتها (checkRecurrenceSchedule/
     * onDeliveryBundleWrite/onCoordinatedWrite) فبقي مساعد التقليم وحده. */
    const documentedPrivateHelpers = ["pruneAskHistory"];
    expect(publicMethodNames(MemoryLocalStore.prototype)).toEqual(
      [...PINNED_PORT_METHODS, ...documentedPrivateHelpers].sort(),
    );
  });

  it("ثابتا الإصدار كما هما بالقيمة: localSchemaVersion = 43 وlocalExportVersion = 35 (محروسان بقرار مالك؛ المظروف 35 منذ M6.1 والمخطط 43 منذ M6.3 بإسقاط مخازن مانج — D-7)", () => {
    /* S14 (DOC-023 / UNIT-002 — عائلتا المنسق): الزوج الحي 41/34 (تصحيح مؤرخ
     * 2026-11-02 DOC-023/S14؛ كان 40/33 — مخزنا period-summaries و
     * command-receipts بنمط D-037 بلا ترحيل بيانات).
     * الملحق §10.2-7-2 (قرار المالك 2026-11-22 — DOC-041/WS-251): الزوج الحي
     * 42/34 — مخزن سجل اسأل المحلي النصي (نمط form-drafts خارج اللقطة) بلا
     * ترحيل بيانات؛ كان 41/34.
     * M6.1 (المرحلة ٦ — جرد الحذف): لا تغيير هنا عمدًا — ترقية المخطط
     * الفيزيائي (deleteObjectStore) تأتي في M6.3 بقرار مالك موثق. */
    expect(localSchemaVersion).toBe(43);
    expect(localExportVersion).toBe(35);
  });

  it("P-02 (حدّ موثق): كل نسخة MemoryLocalStore حالة مستقلة بلا استمرارية — النسخة الجديدة تبدأ فارغة", async () => {
    const first = new MemoryLocalStore();
    const before = await first.readSnapshot();
    if (!before.ok) throw new Error(before.message);
    expect(before.value.costEstimates ?? []).toEqual([]);
    /* الكتابة في نسخة لا تظهر في نسخة أخرى: لا حالة مشتركة خلف الظهر. */
    const saved = await first.saveCostEstimate({
      id: "memory-isolation",
      title: "تقدير عزل الذاكرة",
      currency: "JOD",
      materialItems: [],
      time: null,
      packagingMinor: 0,
      deliveryMinor: 0,
      wasteMinor: 0,
      safetyBufferMinor: 0,
      quantity: 1,
      plannedCostMinor: 0,
      unitCostMinor: 0,
      priceFloorMinor: 0,
      knowledgeState: "known",
      note: null,
      createdAt: "2026-10-14T00:00:00Z",
      updatedAt: "2026-10-14T00:00:00Z",
    });
    if (!saved.ok) throw new Error(saved.message);
    const second = new MemoryLocalStore();
    const secondSnapshot = await second.readSnapshot();
    if (!secondSnapshot.ok) throw new Error(secondSnapshot.message);
    expect(secondSnapshot.value.costEstimates ?? []).toEqual([]);
  });
});
