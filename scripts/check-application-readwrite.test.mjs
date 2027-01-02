/**
 * R5/S3: اختبارات حارس قراءة/كتابة التطبيق — حتمية بلا شبكة ولا نوم؛
 * العينات تُبنى في مجلدات مؤقتة (شجرة مصغرة تحاكي مسارات العائلات الخمس)
 * وتُمسح بعدها.
 *
 * M6.1 (المرحلة ٦ — جرد الحذف، 2026-11-28): القارئون المسجلون الـ18 حُذفوا
 * بملفاتهم (بيتا finance وfinancial-records) فأُفرغ الطاقم الموثق؛ اختبارات
 * الرفض الكتابي تُمارَس الآن عبر آلية الوسم PC-4 الحية، واختبار الصف المسجل
 * الغادر تقاعد مع القاعدة الساكنة حتى إعادة تسجيل أول قارئ.
 *
 * تغطي: الأساس الحي يمر (0 قارئًا مسجلًا بعد M6.1)، وكل قاعدة رفض على حدة (استدعاء
 * كتابة بصيغة الوصول، بصيغة المعرف المجرد، replaceSnapshot، clearFormDrafts،
 * ملف موسوم PC-4 فيه كتابة، صف مسجل غادر الشجرة)، وسلوك CLI على الحي.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import {
  READ_LIKE_CORPUS_BASELINE,
  READER_FILES,
  checkApplicationReadWrite,
  readLikeCorpusInScope,
  satisfiesReadLikeProperty,
} from "./check-application-readwrite.mjs";

const SCRIPT_PATH = fileURLToPath(import.meta.url).replace(
  /check-application-readwrite\.test\.mjs$/,
  "check-application-readwrite.mjs",
);
const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const APP = path.join("apps", "prototype-web", "client", "src", "application");

const tempDirs = [];
function makeTempDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "micro-readwrite-"));
  tempDirs.push(dir);
  return dir;
}
afterAll(() => {
  for (const dir of tempDirs) fs.rmSync(dir, { recursive: true, force: true });
});

function write(root, rel, content) {
  const full = path.join(root, rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content, "utf8");
}

/** شجرة مصغرة: طاقم القراءة كله موجودًا وبريئًا من الكتابة. */
function cleanTree() {
  const root = makeTempDir();
  for (const rel of READER_FILES) write(root, path.join(APP, rel), "export const read = () => 1;\n");
  /* (R11 W1A-1 / D-04 — 2026-10-14): جسم القراءة بأساسه الحي صار جزءًا من الشجرة
   * النظيفة المرجعية — بدونه تفشل كل الأشجار التركيبية بنظافة أساس الجسم
   * لغياب المفاتيح الحية (نفس منطق الأساس في R6/R8). */
  for (const rel of READ_LIKE_CORPUS_BASELINE)
    write(root, path.join(APP, rel), "export const read = () => 1;\n");
  return root;
}

describe("application read/write guard (R5/S3 — readers never write)", () => {
  it("live repo: zero registered readers after M6.1 — the write-free rule holds on the live tree (re-anchor 2026-11-28)", () => {
    const result = checkApplicationReadWrite(REPO_ROOT);
    expect(result.ok).toBe(true);
    /* M6.1: كان 18 قارئًا مسجلًا — كلهم في بيوت finance/financial-records المحذوفة. */
    expect(result.stats.registered).toBe(0);
    expect(result.violations).toEqual([]);
  });

  it("a registered fixture tree passes", () => {
    expect(checkApplicationReadWrite(cleanTree()).ok).toBe(true);
  });

  it("a property-access write call in a reader fails (store.saveX)", () => {
    const root = cleanTree();
    /* M6.1: القارئون المسجلون أُفرغوا — التمرين عبر آلية PC-4 الحية. */
    const first = path.join("finance", "newReaderA.ts");
    write(
      root,
      path.join(APP, first),
      "/* PC-4 read-model: demo */\nexport const read = (store: { saveX(): void }) => store.saveX();\n",
    );
    const result = checkApplicationReadWrite(root);
    expect(result.ok).toBe(false);
    expect(result.violations).toContainEqual({
      rule: "reader-writes",
      key: expect.stringContaining("saveX()"),
    });
  });

  it("a destructured bare-identifier write call fails (const { commitX } = store)", () => {
    const root = cleanTree();
    const first = path.join("finance", "newReaderB.ts");
    write(
      root,
      path.join(APP, first),
      "/* PC-4 read-model: demo */\nexport const read = (commitX: () => void) => commitX();\n",
    );
    const result = checkApplicationReadWrite(root);
    expect(result.ok).toBe(false);
    expect(result.violations.some(v => v.key.includes("commitX()"))).toBe(true);
  });

  it("replaceSnapshot and clearFormDrafts are both banned", () => {
    const root = cleanTree();
    write(
      root,
      path.join(APP, "finance", "newReaderC.ts"),
      "/* PC-4 read-model: demo */\nexport const a = (s: any) => s.replaceSnapshot({});\n",
    );
    write(
      root,
      path.join(APP, "finance", "newReaderD.ts"),
      "/* PC-4 read-model: demo */\nexport const b = (s: any) => s.clearFormDrafts();\n",
    );
    const result = checkApplicationReadWrite(root);
    expect(result.violations.some(v => v.key.includes("replaceSnapshot()"))).toBe(true);
    expect(result.violations.some(v => v.key.includes("clearFormDrafts()"))).toBe(true);
  });

  it("a PC-4-tagged family file with a write call is auto-enrolled and fails", () => {
    const root = cleanTree();
    write(
      root,
      path.join(APP, "finance", "newReadFamily.ts"),
      "/* PC-4 read-model: demo */\nexport const r = (s: any) => s.saveFinancialEvent({});\n",
    );
    const result = checkApplicationReadWrite(root);
    expect(result.stats.autoEnrolled).toBe(1);
    expect(
      result.violations.some(
        v => v.key.includes("newReadFamily.ts") && v.key.includes("saveFinancialEvent()"),
      ),
    ).toBe(true);
  });

  it("a PC-4-tagged family file without writes passes (the enrollment is not itself a failure)", () => {
    const root = cleanTree();
    write(
      root,
      path.join(APP, "budgets", "pureRead.ts"),
      "/* PC-4 read-model: demo */\nexport const r = 1;\n",
    );
    const result = checkApplicationReadWrite(root);
    expect(result.stats.autoEnrolled).toBe(1);
    expect(result.ok).toBe(true);
  });

  /* M6.1 (المرحلة ٦ — جرد الحذف، 2026-11-28): تقاعد اختبار «الصف المسجل
   * الغادر» مع إفراغ طاقم READER_FILES — القاعدة نفسها (reader-file-stale)
   * باقية في الحارس وتُعاد تغطيتها فور تسجيل أول قارئ مستقبلي. */

  it("CLI exits 0 on the live repo and 2 on a non-repo path", () => {
    const okRun = spawnSync("node", [SCRIPT_PATH, REPO_ROOT], { encoding: "utf8" });
    expect(okRun.status).toBe(0);
    expect(okRun.stdout).toContain("application-readwrite: PASS");
    const badRun = spawnSync("node", [SCRIPT_PATH, os.tmpdir()], { encoding: "utf8" });
    expect(badRun.status).toBe(2);
  });
});

describe("read-like corpus membership + property (R11 W1A-1 / D-04 — R10A-F-019, OD-GUARD Option A)", () => {
  /* EX-D21 (DOC-037، Phase B — 2026-11-14): +network/askMicroService.ts — 74 -> 75. */
  /* لوحة الإدارة — الخطوة 4 (نفس-الـPR 12/12/2026): +1 — خدمة «بانتظارك»
   * القرائية الصرفة admin/adminAwaitingService.ts دخلت الجسم بتصنيف موثق
   * (49→50)؛ امتداد بيت المشرف القارئ نفسه. */
  it("the live repository passes at the baseline: 58 corpus files, zero violations (الموجة 2 — سوق Micro 15/12/2026: +1 — حالة فلاتر الرابط market/marketFilters.ts دخلت الجسم بتصنيف مؤرخ في الخطوة 3: 58→59؛ الموجة 1 — سوق Micro 14/12/2026: +7 — سبعة ملفات قرائية لبيت السوق دخلت الجسم بتصنيف موثق: خدمة التصفح v2 وعمليات البحث الأخيرة والتوأم النصي والوحدات وثلاثية الكتالوج؛ كانت 51 عند الخطوة 5 للوحة الإدارة)", () => {
    /* R11 Lock Remediation (2026-10-15): +1 — security/localLockBackoff.ts
     * (وحدة الوقفة المشتركة قارئة فقط؛ مصنفة في الجسم بتصنيف موثق في نفس
     * الـPR وفق D-04/R10A-F-019).
     * S02-B (SH-04 — UNIT-042، 2026-10-27): -1 — وحدة الوقفة حُذفت مع تقاعد
     * القفل بقرار المالك المعتمد (إلغاء ٠٤٢)؛ إعادة الإرساء الموثقة نفس-الـPR
     * (64 ← 63) لا تعديل صامت.
     * S10 (UNIT-030 — أمر b56967d8/DOC-019، نفس-الـPR): +3 — بيت أدوات
     * التخطيط النقي (planning/index.ts وplanningToolsService.ts — دوال حساب
     * بلا تخزين) + كعب اختبار الحد planningCalculatorTestHarness.ts (نمط
     * formDraftTestHarness؛ اختبارات فقط لا يدخل بناء الإنتاج)؛ 65 ← 62. */
    const result = checkApplicationReadWrite(REPO_ROOT);
    expect(result.ok).toBe(true);
    /* S13 (DOC-022 / WS-238 — أمر 2158b0fc، نفس-الـPR): +3 — قارئ المتابعة
     * الموحد (follow-up/unifiedFollowUpService.ts — عدسات بنيوية بلا كتابة)،
     * والقراءة النقية لمجتمع المواعيد (scheduling/scheduleReads.ts)، وعدنته
     * الاختبارية (scheduling/scheduleReadsTestHarness.ts — نمط
     * formDraftTestHarness)؛ 65 ← 68 بتصنيف موثق نفس-الـPR (راجع تقرير S13). */
    /* S15 (DOC-024 / UNIT-040 — تنفيذ S15 بالأمر الموحد، نفس-الـPR): -2 —
     * تقاعد عائلة المشاركة (share/index.ts وshare/shareMessageService.ts
     * حذفا من الشجرة الحية بقرار إلغاء 040 بلا بديل)؛ 68 ← 66 تضييقًا
     * موثقًا لا توسيعًا (راجع تقرير S15). */
    /* الاستكمال المستمر (DOC-041/WS-251 — أمر المالك 7593b9c4 §4 G01+G02،
     * نفس-الـPR 2026-11-22): +3 — بيت لوحة المشرف الجديد (admin/adminPanelService.ts
     * + بابه admin/index.ts — قراءة خادمية حصرًا) وخدمة أدوار الحساب
     * (network/accountRolesService.ts — قراءة وأوامر خادمية مدققة، صفر تخزين
     * محلي)؛ 75 ← 78 (الاستكمال المستمر) ← 81 بالملحق §10.2 بتصنيف موثق نفس-الـPR ← 80 بإعادة تصنيف مؤرخة 2026-11-22 (استكمال التسجيل DOC-041/WS-251: askHistoryService صارت كاتبة عند منفذ التخزين — saveAskHistoryEntry؛ سابقة EX-D23 نفسها) (قاعدة D-04).
     * M1.9a (Wave C fix-up — §10/§11 + §14.2/D-7، نفس-الـPR 2026-11-26): +3 —
     * بيت كتالوج نصوص مانج (manage/strings/keys.ts وar.ts وبابه index.ts —
     * مفاتيح وقيم ثابتة وبحث فاشلًا مغلقًا؛ صفر حالة وصفر كتابة تخزين)؛
     * 80 ← 83 بتصنيف موثق نفس-الـPR (قاعدة D-04 — تصحيح M1.9a المعتمد).
     * M5.3 (مانج-في₂ المرحلة 5، نفس-الـPR 2026-11-28): -1 — كتابات مانج
     * (manage/api/writes.ts) غادرت الجسم بإعادة تصنيف مؤرخة: دالة حفظ
     * المنتج saveManageProduct (فعل «حفظ» P-23 الحرفي) جعلت نصها كاتبًا
     * نصيًا وبابه الصادق كذلك (كتابات HTTP بلا كتابة تخزين) — التعليق
     * الموثق في READ_LIKE_CORPUS_BASELINE نفسه؛ 91 ← 90 (قاعدة D-04)؛ M5.7: shapes.ts انضمت — 90 ← 91.
     * M6.1 (المرحلة ٦ — جرد الحذف، 2026-11-28): -50 — خمسون مفتاحًا غادرت
     * الشجرة في موجة حذف الإدارة القديمة (بيوت activity وagreements وassets
     * وcash وcatalog وcollections وcost وdirect-sales وfinancial-pulse
     * وfollow-up وfulfillment وhome وinventory وloans وparties وscheduling
     * وsuppliers وغيرها) — 91 ← 41 تضييقًا موثقًا (قاعدة D-04).
     * M6.5 (المرحلة ٦ — قرار المالك ٣/D-8، نفس-الـPR 2026-11-29): +1 —
     * network/manageOnlineService.ts عادت للجسم بإعادة تصنيف مؤرخة: كتابة
     * السجل saveManageRecord وعائلات الترحيل غادرت مع مخزن manage_record
     * وخادمه فصار نصها قارئًا نقيًا (حالة الربط والوضع وتوليد السر في
     * الذاكرة)؛ 41 ← 42 (قاعدة D-04 — عكس سابقة M4 نفسها).
     * G2 (أمر المالك — الدفعة الأخيرة، نفس-الـPR 30/11/2026): +1 —
     * manage/api/appReturn.ts انضم للجسم بتصنيف مؤرخ (مستمع عودة التطبيق
     * لفحص الانقطاع R-6: يستدعي كتابة HTTP وحيدة detectAbsence عبر باب
     * writes بلا أي كتابة تخزين)؛ 42 ← 43 (قاعدة D-04).
     * ديليفري v2 — الجزء 2أ من خطة التسليم (نفس-الـPR 06/12/2026): +4 —
     * أساس ديليفري v2 قراءة صرفة: خدمة العميل delivery/deliveryV2Service.ts
     * (قراءات وكتابات HTTP بمفاتيح تكرار عبر باب الشبكة، لا كتابة تخزين)
     * وثلاثية كتالوج النصوص delivery/strings/{keys,ar,index}.ts بنمط بيت
     * مانج نفسه (M1.8/M1.9a)؛ 43 ← 47 بتصنيف موثق نفس-الـPR (قاعدة D-04). */
    expect(result.stats.readLikeCorpus).toBe(
      134 /* أمر أساس قالب النماذج المشترك (2/1/2027 — DOC-085/WS-283): 132→134 — ملفا جسم القراءة الجديدان manage/presentation/effectText.ts وmanage/saveRunner.ts (تصنيف مؤرخ نفس-الـPR، قاعدة D-04). مركز التحكم (أمر 2/1/2027 — DOC-084/WS-282): 130→132 — بيت controlCenter الجديد في العميل (announcementDismissal.ts وبابه index.ts — علامة إغلاق رسالة المستخدمين: قراءة localStorage مباشرة مسجلة في حارس التخزين، بلا أي فعل كتابة على منفذ المخزن) دخلا الجسم والأساس بتصنيف مؤرخ نفس-الـPR (قاعدة D-04). */ /* أمر النسخ الليلي المشفّر — الفرع البديل (DOC-081/WS-279) 2/1/2027: 129→130 — admin/backupService.ts (قراءة HTTP خادمي بلا كتابة تخزين) دخلت الجسم بتصنيف مؤرخ. */ /* دمج main (PR #510 «استرجاع المشروع») 01/01/2027: 128→129 — network/projectRestoreService.ts. */ /* أمر «شاشة اسأل مايكرو الأولى» (ح7، DOC-079/WS-277، 01/01/2027): 126→128 — ملفا قراءة جديدان في بيت ask (المحادثات والإعدادات) دخلت الجسم بتصنيف مؤرخ نفس-الـPR. */ /* أمر «شاشة اسأل مايكرو الأولى» (ح6، DOC-079/WS-277، 01/01/2027): 123→126 — ثلاثة ملفات قراءة جديدة في بيت ask (الصوت) دخلت الجسم بتصنيف مؤرخ نفس-الـPR. */ /* أمر «شاشة اسأل مايكرو الأولى» (ح5، DOC-079/WS-277، 01/01/2027): 118→123 — خمسة ملفات قراءة جديدة في بيت ask (المساعد الذكي) دخلت الجسم بتصنيف مؤرخ نفس-الـPR. */ /* أمر «شاشة اسأل مايكرو الأولى» (ح1–ح4، DOC-079/WS-277، 01/01/2027): 106→118 — اثنا عشر ملفاً قراءة جديدة في بيت ask (المتحكّم والمحادثة والحالة والسؤال والشرح والبداية والأزرار والنصوص والخيط) دخلت الجسم بتصنيف مؤرخ نفس-الـPR (قاعدة D-04). */ /* دمج PR #508 مع «خادم المساعد الذكي» 01/01/2027: 105→106 — ask/recording/index.ts من فرع الفهم فوق admin/askAdminService.ts. */ /* أمر «اسأل مايكرو: خادم المساعد الذكي وقاعدة بياناته» 01/01/2027 (DOC-078/WS-276): 104→105 — admin/askAdminService.ts دخلت الجسم والأساس بتصنيف مؤرخ. */ /* دمج main (PR #499) في «تذكير الدين وملخص الطلب على واتساب» 31/12/2026 (DOC-072/WS-270): 103→104 — manage/whatsappMessage.ts فوق searchText.ts. */ /* أمر «البحث داخل الصفحات» (30/12/2026، DOC-071/WS-269): 102→103 فوق شجرة «أبلغ عن مشكلة» المدموجة — ملف جذر التطبيق المشترك searchText.ts دخل الجسم والأساس بتصنيف مؤرخ في نفس-الـPR. */ /* أمر «أبلغ عن مشكلة» 30/12/2026 (DOC-069/WS-267): 100→102 فوق دمج main — خدمتا بلاغات الإدارة وإرسال بلاغ المستخدم دخلتا الجسم بتصنيف مؤرخ. */ /* أمر «تم الحفظ» مع «تراجع» (30/12/2026، DOC-068): 99→100 — باب بيت مانج في العميل manage/index.ts (برميل إعادة تصدير قارئ) دخل جسم القراءة والأساس بتصنيف مؤرخ في نفس-الـPR. */ /* ش4 (أمر مركز إشعارات واحد 29/12/2026، DOC-065/WS-263) وأمر «راجع فلوسك» (ر4/الإغلاق، DOC-063، 30/12/2026): 97→99 — خدمة المركز الواحدة ownerNotificationCenter.ts وجسر رجوع النماذج manage/returnFlow/formReturn.ts دخلا الجسم بتصنيف مؤرخ (قراءة/تعليم HTTP خادمي بلا كتابة تخزين، واشتقاق صرف لبناء وقراءة رابط ?savedOps= بلا قراءة خادم). */ /* ح3 (أمر pre-trial-hardening 28/12/2026): 95→97 — ملفا جسم القراءة الجديدان (admin/adminErrorsService.ts وdiagnostics/crashReporter.ts) دخلا الجسم والأساس بتصنيف مؤرخ. */ /* دمج التمويل (أمر المتابعة 27/12/2026): 95→96 — ملف جسم القراءة الوحيد الجديد من فرع التمويل؛ مقيس من المصدر المدمج */ /* M-24 (إغلاق الجولة الثانية، 28/12/2026): 96→95 — صف formDraftTestHarness غادر الجسم مع حذف الملف في M-24 (تضييق موثق نفس-الـPR) */,
    ); /* أمر باقي السوق (DOC-056، 27/12/2026): 91→93 — ملفا جسم القراءة الجديدان market/marketRecentViewed.ts وmarket/marketTabReturn.ts دخلا الجسم والأساس بتصنيف مؤرخ. */ /* أمر منطق «الطلبات» 22/12 — الجزء 2 (D-17/DOC-046، نفس-الـPR 24/12/2026): 89→90 — وحدة حالة تقويم الطلبات النقية (manage/ordersCalendarState.ts — قراءة صرفة بلا أي كتابة) دخلت الجسم بتصنيف مؤرخ في الأساس نفسه. */ /* أمر ما قبل الإطلاق 6.2 (23/12/2026): 86→87 — مشاركة ملف السائق (delivery/shareDriverProfile.ts — قراءة واجهات الجهاز navigator.share/clipboard بلا كتابة تخزين) دخلت الجسم بتصنيف مؤرخ. */ /* إصلاح ما قبل الإطلاق 4.6 (أمر المالك 23/12/2026 — إصلاح فشل CI على ba8a2ded عند text-density): 83→86 — ثلاثية كتالوج نصوص ملف الحساب (application/profile/strings/{keys,ar,index}.ts — قراءة صرفة كبيوت الكتالوجات) دخلت الجسم بتصنيف مؤرخ. */ /* الموجة 8 (سوق Micro — أمر wave-8.md الخطوة 5، نفس-الـPR 20/12/2026): 82→83 — وحدة إذن الإشعارات بعد الإضافة (market/marketInstallNotifications.ts — §19.1/G-05) دخلت الجسم بتصنيف مؤرخ. */ /* الموجة 8 (الخطوة 3): 84→82 — سطرا الجسم للخدمة القديمة غادرا مع حذف السوق القديم. */ /* الموجة 7 (سوق Micro — أمر wave-7.md الخطوة 2، نفس-الـPR 19/12/2026): 83→84 — خدمة شاشة مراجعة السوق العميلية (admin/marketAdminService.ts — قراءات وأوامر HTTP عبر باب الشبكة فوق /api/admin/market-v2/* بلا أي كتابة تخزين) دخلت الجسم والأساس بتصنيف مؤرخ بنمط الموجات. */ /* الموجة 7 (سوق Micro — أمر wave-7.md الخطوة 0، نفس-الـPR 19/12/2026): 81→83 — ملفا كتالوج نصوص شاشة الإدارة المفصلان (strings/{wave7Keys,wave7Ar}.ts — DOC-034: قراءة صرفة) دخلا الجسم والأساس بتصنيف مؤرخ بنمط الموجات. */ /* الموجة 6 (سوق Micro — أمر wave-6.md الخطوة 2، نفس-الـPR 19/12/2026): 74→81 — السبعةُ القرائية الجديدة دخلت جسم الحارس بتصنيفه المؤرخ عند 0e2f67c9 (خدمات المحفوظة والتنبيهات والتوثيق والدعوة market{Saved,Notifications,Verification,InstallInvite}.ts ومشتقات عرض التنبيهات النقية marketNotificationsView.ts وكتالوج الموجة المفصول strings/{wave6Keys,wave6Ar}.ts — DOC-034: قراءة صرفة) — تثبيت هذا الاختبار فات تلك الخطوة (فشل CI فيها على format:check قبل مرحلة الاختبارات) فأُكمل هنا بتصحيح التنسيق نفسه؛ الورقتان الجديدتان للخطوة 3 صفحات فخارج الجسم. */ /* الموجة 5 (سوق Micro — أمر wave-5.md الخطوة 4، نفس-الـPR 18/12/2026): 73→74 — مدقق التحديث السريع الفاصل (marketValidationQuick.ts — DOC-034) دخل الجسم والأساس بتصنيف مؤرخ. */ /* الموجة 5 (سوق Micro — أمر wave-5.md الخطوة 3، نفس-الـPR 16/12/2026): 70→73 — مشتقات عرض إعلاناتي النقية وكتالوجها المفصول (strings/myListingsKeys.ts وstrings/myListingsAr.ts وmarketMyListingsView.ts) دخلت الجسم بتصنيف مؤرخ؛ الخدمة (marketMyListings.ts) كاتبة بأسماء أفعالها فخارج الجسم. */ /* الموجة 4 (سوق Micro — أمر wave-4.md الخطوة 3، نفس-الـPR 16/12/2026): 68→70 — ملفا فصل كتالوج نصوص المحرر (strings/editorKeys.ts وeditorAr.ts — DOC-034) دخلا الجسم بتصنيف مؤرخ. */ /* الموجة 4 (سوق Micro — أمر wave-4.md الخطوة 2، نفس-الـPR 16/12/2026): 64→68 — أربعة ملفات واجهة النشر دخلت الجسم بتصنيف مؤرخ (خدمة المحرر وقواعد التحقق والتصغير ومسودة الانقطاع). */ /* الموجة 3 (سوق Micro — أمر wave-3.md الخطوة 4، نفس-الـPR 16/12/2026): 62→64 — الفعل المعلّق بعد الدخول (M-12) وعلامة ورقة الوصول لليوم (M-15) دخلا الجسم بتصنيف مؤرخ بنمط الموجات نفسه. */ /* الموجة 3 (سوق Micro — أمر wave-3.md الخطوة 3، نفس-الـPR 16/12/2026): 61→62 — علامة مشاهدات الجلسة (market/marketListingViews.ts) دخلت الجسم بتصنيف مؤرخ بنمط الموجتين نفسه. */ /* الموجة 3 (سوق Micro — أمر wave-3.md الخطوتان 1 و3، نفس-الـPR 16/12/2026): 59→61 — خدمة التفاصيل والتواصل v2 (market/marketDetailV2.ts) وسجل الرقم المحفوظ على الجهاز (market/marketContactPhone.ts — MK-17) دخلا الجسم بتصنيف مؤرخ بنمط الموجتين نفسه. */ /* الموجة 2 (سوق Micro — أمر wave-2.md الخطوة 3، نفس-الـPR 15/12/2026): 58→59 — حالة فلاتر الرابط market/marketFilters.ts دخلت الجسم بتصنيف مؤرخ (قراءة وكتابة URLSearchParams وحدها حالةً — §10.2-7 — بلا أي كتابة تخزين؛ الرقم ثبت 58 عند إدخالها وعُدّل هنا إلى 59 الذي يطبعه الحارس بأمر المالك المؤرخ). */ /* الموجة 1 (سوق Micro — نفس-الـPR 14/12/2026): 51→58 — سبعة ملفات قرائية لبيت السوق دخلت الجسم بتصنيف موثق وفق D-04. */ /* لوحة الإدارة — الخطوة 5 (نفس-الـPR 12/12/2026): 50→51 — خدمة البحث القارئة دخلت الجسم بتصنيف موثق. */ /* لوحة الإدارة — الخطوة 4 (نفس-الـPR 12/12/2026): 49→50 — خدمة «بانتظارك» القارئة دخلت الجسم بتصنيف موثق. */ /* 4ب: 50→49 — خدمة العميل v1 غادرت الجسم بملفها (إزالة القديم 08/12/2026). */ /* 4أ: 49→50 — خدمة الدفعة الثانية. */ /* 3د: 48→49 — خدمة التقييم. */ /* ديليفري v2 — الجزء 3ج: 47→48 (خدمة التنفيذ انضمت بتصنيف موثق). */
    expect(result.stats.readLikeBaseline).toBe(
      134 /* أمر أساس قالب النماذج المشترك (2/1/2027 — DOC-085/WS-283): 132→134 — ملفا جسم القراءة الجديدان manage/presentation/effectText.ts وmanage/saveRunner.ts (تصنيف مؤرخ نفس-الـPR، قاعدة D-04). مركز التحكم (أمر 2/1/2027 — DOC-084/WS-282): 130→132 — بيت controlCenter الجديد في العميل (announcementDismissal.ts وبابه index.ts — علامة إغلاق رسالة المستخدمين: قراءة localStorage مباشرة مسجلة في حارس التخزين، بلا أي فعل كتابة على منفذ المخزن) دخلا الجسم والأساس بتصنيف مؤرخ نفس-الـPR (قاعدة D-04). */ /* أمر النسخ الليلي المشفّر — الفرع البديل (DOC-081/WS-279) 2/1/2027: 129→130 — admin/backupService.ts (قراءة HTTP خادمي بلا كتابة تخزين) دخلت الجسم بتصنيف مؤرخ. */ /* دمج main (PR #510 «استرجاع المشروع») 01/01/2027: 128→129 — network/projectRestoreService.ts. */ /* أمر «شاشة اسأل مايكرو الأولى» (ح7، DOC-079/WS-277، 01/01/2027): 126→128 — ملفا قراءة جديدان في بيت ask (المحادثات والإعدادات) دخلت الجسم بتصنيف مؤرخ نفس-الـPR. */ /* أمر «شاشة اسأل مايكرو الأولى» (ح6، DOC-079/WS-277، 01/01/2027): 123→126 — ثلاثة ملفات قراءة جديدة في بيت ask (الصوت) دخلت الجسم بتصنيف مؤرخ نفس-الـPR. */ /* أمر «شاشة اسأل مايكرو الأولى» (ح5، DOC-079/WS-277، 01/01/2027): 118→123 — خمسة ملفات قراءة جديدة في بيت ask (المساعد الذكي) دخلت الجسم بتصنيف مؤرخ نفس-الـPR. */ /* أمر «شاشة اسأل مايكرو الأولى» (ح1–ح4، DOC-079/WS-277، 01/01/2027): 106→118 — اثنا عشر ملفاً قراءة جديدة في بيت ask دخلت الأساس بتصنيف مؤرخ نفس-الـPR (قاعدة D-04). */ /* دمج PR #508 مع «خادم المساعد الذكي» 01/01/2027: 105→106 — ask/recording/index.ts من فرع الفهم فوق admin/askAdminService.ts. */ /* أمر «اسأل مايكرو: خادم المساعد الذكي وقاعدة بياناته» 01/01/2027 (DOC-078/WS-276): 104→105 — admin/askAdminService.ts دخلت الجسم والأساس بتصنيف مؤرخ. */ /* دمج main (PR #499) في «تذكير الدين وملخص الطلب على واتساب» 31/12/2026 (DOC-072/WS-270): 103→104 — manage/whatsappMessage.ts فوق searchText.ts. */ /* أمر «البحث داخل الصفحات» (DOC-071/WS-269): 102→103 فوق شجرة «أبلغ عن مشكلة» المدموجة — searchText.ts دخل الجسم والأساس. */ /* أمر «أبلغ عن مشكلة» 30/12/2026 (DOC-069/WS-267): 100→102 فوق دمج main. */ /* أمر «تم الحفظ» مع «تراجع» (30/12/2026، DOC-068): 99→100 — باب بيت مانج في العميل manage/index.ts (برميل إعادة تصدير قارئ) دخل جسم القراءة والأساس بتصنيف مؤرخ في نفس-الـPR. */ /* ش4 (أمر مركز إشعارات واحد 29/12/2026، DOC-065/WS-263) وأمر «راجع فلوسك» (ر4/الإغلاق، DOC-063، 30/12/2026): 97→99 — خدمة المركز الواحدة ownerNotificationCenter.ts وجسر رجوع النماذج manage/returnFlow/formReturn.ts دخلا الجسم بتصنيف مؤرخ (قراءة/تعليم HTTP خادمي بلا كتابة تخزين، واشتقاق صرف لبناء وقراءة رابط ?savedOps= بلا قراءة خادم). */ /* ح3 (أمر pre-trial-hardening 28/12/2026): 95→97 — ملفا جسم القراءة الجديدان (admin/adminErrorsService.ts وdiagnostics/crashReporter.ts) دخلا الجسم والأساس بتصنيف مؤرخ. */ /* دمج الأمرين (أمر المتابعة 27/12/2026): 91→93 سوق (DOC-056: marketRecentViewed وmarketTabReturn) + 93→95 عموم (DOC-054: ملفا كاشف التطبيقات الداخلية) — العدد الحقيقي محسوب من المصدر المدمج */ /* M-24 (إغلاق الجولة الثانية، 28/12/2026): 96→95 — صف formDraftTestHarness غادر الأساس مع حذف الملف في M-24 (تضييق موثق نفس-الـPR) */,
    ); /* أمر باقي السوق (DOC-056، 27/12/2026): 91→93 — ملفا جسم القراءة الجديدان market/marketRecentViewed.ts وmarket/marketTabReturn.ts دخلا الجسم والأساس بتصنيف مؤرخ. */ /* أمر منطق «الطلبات» 22/12 — الجزء 2 (D-17/DOC-046، نفس-الـPR 24/12/2026): 89→90 — وحدة حالة تقويم الطلبات النقية (manage/ordersCalendarState.ts — قراءة صرفة بلا أي كتابة) دخلت الجسم بتصنيف مؤرخ في الأساس نفسه. */ /* أمر ما قبل الإطلاق 6.2 (23/12/2026): 86→87 — صف المشاركة في أساس READ_LIKE_CORPUS_BASELINE في الحارس نفسه. */ /* إصلاح ما قبل الإطلاق 4.6 (أمر المالك 23/12/2026): 83→86 — صفوف الثلاثية في أساس READ_LIKE_CORPUS_BASELINE في الحارس نفسه. */ /* الموجة 8 (الخطوة 5): 82→83 — سطر الوحدة الجديدة في الأساس نفسه بتاريخ الخطوة. */ /* الموجة 8 (الخطوة 3): 84→82 — السطران زالا مع حذف السوق القديم. */ /* الموجة 7 (سوق Micro — أمر wave-7.md الخطوة 2، نفس-الـPR 19/12/2026): 83→84 — صف الخدمة في أساس READ_LIKE_CORPUS_BASELINE في الحارس نفسه بتاريخ الخطوة. */ /* الموجة 7 (سوق Micro — أمر wave-7.md الخطوة 0، نفس-الـPR 19/12/2026): 81→83 — المفتاحان في أساس READ_LIKE_CORPUS_BASELINE في الحارس نفسه بتاريخ الخطوة. */ /* الموجة 6 (سوق Micro — أمر wave-6.md الخطوة 2، نفس-الـPR 19/12/2026): 74→81 — الأساس READ_LIKE_CORPUS_BASELINE في الحارس نفسه ضمّ السبعة القرائية الجديدة بتاريخ الخطوة عند 0e2f67c9؛ التثبيت هنا فات تلك الخطوة (فشل CI تنسيقاً قبل الاختبارات) فأُكمل هنا بتصحيح التنسيق نفسه. */ /* الموجة 5 (سوق Micro — أمر wave-5.md الخطوة 4، نفس-الـPR 18/12/2026): 73→74 — مدقق التحديث السريع الفاصل (marketValidationQuick.ts — DOC-034) دخل الجسم والأساس بتصنيف مؤرخ. */ /* الموجة 5 (سوق Micro — أمر wave-5.md الخطوة 3، نفس-الـPR 16/12/2026): 70→73 — الثلاثة القرائية الجديدة (strings/myListingsKeys.ts وstrings/myListingsAr.ts وmarketMyListingsView.ts) في أساس READ_LIKE_CORPUS_BASELINE في الحارس نفسه بتاريخ الخطوة. */ /* الموجة 4 (سوق Micro — أمر wave-4.md الخطوة 3، نفس-الـPR 16/12/2026): 68→70 — صفا فصل كتالوج نصوص المحرر في READ_LIKE_CORPUS_BASELINE في الحارس نفسه بتاريخ الخطوة. */ /* الموجة 3 (سوق Micro — أمر wave-3.md الخطوة 4، نفس-الـPR 16/12/2026): 62→64 — ملفا الخطوة 4 في أساس READ_LIKE_CORPUS_BASELINE في الحارس نفسه بتاريخ الخطوة. */ /* الموجة 3 (سوق Micro — أمر wave-3.md الخطوة 3، نفس-الـPR 16/12/2026): 61→62 — علامة مشاهدات الجلسة (market/marketListingViews.ts) في أساس READ_LIKE_CORPUS_BASELINE في الحارس نفسه بتاريخ الخطوة. */ /* الموجة 3 (سوق Micro — أمر wave-3.md الخطوتان 1 و3، نفس-الـPR 16/12/2026): 59→61 — خدمة التفاصيل والتواصل v2 (market/marketDetailV2.ts) وسجل الرقم المحفوظ على الجهاز (market/marketContactPhone.ts — MK-17) دخلا الجسم بتصنيف مؤرخ بنمط الموجتين نفسه. */ /* الموجة 2 (سوق Micro — أمر wave-2.md الخطوة 3، نفس-الـPR 15/12/2026): 58→59 — مفتاح market/marketFilters.ts أُضيف للأساس READ_LIKE_CORPUS_BASELINE في الحارس نفسه بتاريخ الخطوة 3؛ التثبيت هنا عُدّل من 58 إلى 59 الذي يطبعه الحارس. */ /* الموجة 1 (سوق Micro — نفس-الـPR 14/12/2026): 51→58 — سبعة مفاتيح لبيت السوق أضيفت للأساس بتصنيف مؤرخ. */ /* لوحة الإدارة — الخطوة 5 (نفس-الـPR 12/12/2026): 50→51 — خدمة البحث القارئة دخلت الجسم بتصنيف موثق. */ /* لوحة الإدارة — الخطوة 4 (نفس-الـPR 12/12/2026): 49→50 — خدمة «بانتظارك» القارئة دخلت الجسم بتصنيف موثق. */ /* 4ب: 50→49 — إزالة القديم. */ /* 4أ: 49→50. */ /* 3د: 48→49. */ /* ديليفري v2 — الجزء 3ج: 47→48. */
    expect(READ_LIKE_CORPUS_BASELINE).toHaveLength(
      134 /* أمر أساس قالب النماذج المشترك (2/1/2027 — DOC-085/WS-283): 132→134 — ملفا جسم القراءة الجديدان manage/presentation/effectText.ts وmanage/saveRunner.ts (تصنيف مؤرخ نفس-الـPR، قاعدة D-04). مركز التحكم (أمر 2/1/2027 — DOC-084/WS-282): 130→132 — بيت controlCenter الجديد في العميل (announcementDismissal.ts وبابه index.ts — علامة إغلاق رسالة المستخدمين: قراءة localStorage مباشرة مسجلة في حارس التخزين، بلا أي فعل كتابة على منفذ المخزن) دخلا الجسم والأساس بتصنيف مؤرخ نفس-الـPR (قاعدة D-04). */ /* أمر النسخ الليلي المشفّر — الفرع البديل (DOC-081/WS-279) 2/1/2027: 129→130 — admin/backupService.ts (قراءة HTTP خادمي بلا كتابة تخزين) دخلت الجسم بتصنيف مؤرخ. */ /* دمج main (PR #510 «استرجاع المشروع») 01/01/2027: 128→129 — network/projectRestoreService.ts. */ /* أمر «شاشة اسأل مايكرو الأولى» (ح7، DOC-079/WS-277، 01/01/2027): 126→128 — ملفا قراءة جديدان في بيت ask (المحادثات والإعدادات) دخلت الجسم بتصنيف مؤرخ نفس-الـPR. */ /* أمر «شاشة اسأل مايكرو الأولى» (ح6، DOC-079/WS-277، 01/01/2027): 123→126 — ثلاثة ملفات قراءة جديدة في بيت ask (الصوت) دخلت الجسم بتصنيف مؤرخ نفس-الـPR. */ /* أمر «شاشة اسأل مايكرو الأولى» (ح5، DOC-079/WS-277، 01/01/2027): 118→123 — خمسة ملفات قراءة جديدة في بيت ask (المساعد الذكي) دخلت الجسم بتصنيف مؤرخ نفس-الـPR. */ /* أمر «شاشة اسأل مايكرو الأولى» (ح1–ح4، DOC-079/WS-277، 01/01/2027): 106→118 — اثنا عشر ملفاً قراءة جديدة في بيت ask دخلت الأساس بتصنيف مؤرخ نفس-الـPR (قاعدة D-04). */ /* دمج PR #508 مع «خادم المساعد الذكي» 01/01/2027: 105→106 — ask/recording/index.ts من فرع الفهم فوق admin/askAdminService.ts. */ /* أمر «اسأل مايكرو: خادم المساعد الذكي وقاعدة بياناته» 01/01/2027 (DOC-078/WS-276): 104→105 — admin/askAdminService.ts دخلت الجسم والأساس بتصنيف مؤرخ. */ /* دمج main (PR #499) في «تذكير الدين وملخص الطلب على واتساب» 31/12/2026 (DOC-072/WS-270): 103→104 — manage/whatsappMessage.ts فوق searchText.ts. */ /* أمر «البحث داخل الصفحات» (DOC-071/WS-269): 102→103 فوق شجرة «أبلغ عن مشكلة» المدموجة — searchText.ts دخل الجسم والأساس. */ /* أمر «أبلغ عن مشكلة» 30/12/2026 (DOC-069/WS-267): 100→102 فوق دمج main. */ /* أمر «تم الحفظ» مع «تراجع» (30/12/2026، DOC-068): 99→100 — باب بيت مانج في العميل manage/index.ts (برميل إعادة تصدير قارئ) دخل جسم القراءة والأساس بتصنيف مؤرخ في نفس-الـPR. */ /* ش4 (أمر مركز إشعارات واحد 29/12/2026، DOC-065/WS-263) وأمر «راجع فلوسك» (ر4/الإغلاق، DOC-063، 30/12/2026): 97→99 — خدمة المركز الواحدة ownerNotificationCenter.ts وجسر رجوع النماذج manage/returnFlow/formReturn.ts دخلا الجسم بتصنيف مؤرخ (قراءة/تعليم HTTP خادمي بلا كتابة تخزين، واشتقاق صرف لبناء وقراءة رابط ?savedOps= بلا قراءة خادم). */ /* ح3 (أمر pre-trial-hardening 28/12/2026): 95→97 — ملفا جسم القراءة الجديدان (admin/adminErrorsService.ts وdiagnostics/crashReporter.ts) دخلا الجسم والأساس بتصنيف مؤرخ. */ /* M-24 (إغلاق الجولة الثانية، 28/12/2026): 96→95 — صف formDraftTestHarness حُذف من الأساس مع حذف الملف في M-24 (تضييق موثق نفس-الـPR). */,
    ); /* أمر باقي السوق (DOC-056، 27/12/2026): 91→93 — ملفا جسم القراءة الجديدان (market/marketRecentViewed.ts وmarket/marketTabReturn.ts) بتصنيف مؤرخ. */ /* أمر منطق «الطلبات» 22/12 — الجزء 2 (D-17/DOC-046، نفس-الـPR 24/12/2026): 89→90 — وحدة حالة تقويم الطلبات النقية (manage/ordersCalendarState.ts — قراءة صرفة بلا أي كتابة) دخلت الجسم بتصنيف مؤرخ في الأساس نفسه. */ /* أمر ما قبل الإطلاق 6.2 (23/12/2026): 86→87 — صف المشاركة في الأساس نفسه — لا تعديل صامت. */ /* إصلاح ما قبل الإطلاق 4.6 (أمر المالك 23/12/2026): 83→86 — صفوف الثلاثية في الأساس نفسه — لا تعديل صامت. */ /* الموجة 8 (الخطوة 5): 82→83 — سطر الوحدة الجديدة في الأساس نفسه — لا تعديل صامت. */ /* الموجة 8 (الخطوة 3): 84→82 — السطران حُذفا. */ /* الموجة 7 (سوق Micro — أمر wave-7.md الخطوة 2، نفس-الـPR 19/12/2026): 83→84 — صف الخدمة في الأساس نفسه — لا تعديل صامت. */ /* الموجة 6 (سوق Micro — أمر wave-6.md الخطوة 2، نفس-الـPR 19/12/2026): 74→81 — صفوف السبعة القرائية الجديدة في الأساس نفسه منذ 0e2f67c9 — لا تعديل صامت؛ التثبيت فات تلك الخطوة (فشل CI تنسيقاً قبل الاختبارات) فأُكمل هنا. */ /* الموجة 5 (سوق Micro — أمر wave-5.md الخطوة 4، نفس-الـPR 18/12/2026): 73→74 — صف مدقق التحديث السريع الفاصل (marketValidationQuick.ts — DOC-034) في الأساس نفسه — لا تعديل صامت. */ /* الموجة 5 (سوق Micro — أمر wave-5.md الخطوة 3، نفس-الـPR 16/12/2026): 70→73 — صفوف القراءة الثلاثة الجديدة في الأساس نفسه — لا تعديل صامت. */ /* الموجة 4 (سوق Micro — أمر wave-4.md الخطوة 3، نفس-الـPR 16/12/2026): 68→70 — صفا فصل كتالوج نصوص المحرر في READ_LIKE_CORPUS_BASELINE نفسه — لا تعديل صامت. */ /* الموجة 3 (سوق Micro — أمر wave-3.md الخطوة 4، نفس-الـPR 16/12/2026): 62→64 — ملفا الخطوة 4 في READ_LIKE_CORPUS_BASELINE نفسه — لا تعديل صامت. */ /* الموجة 3 (سوق Micro — أمر wave-3.md الخطوة 3، نفس-الـPR 16/12/2026): 61→62 — صف market/marketListingViews.ts في READ_LIKE_CORPUS_BASELINE نفسه (التصنيف المؤرخ في الحارس) — لا تعديل صامت. */ /* الموجة 3 (سوق Micro — أمر wave-3.md الخطوتان 1 و3، نفس-الـPR 16/12/2026): 59→61 — خدمة التفاصيل والتواصل v2 (market/marketDetailV2.ts) وسجل الرقم المحفوظ على الجهاز (market/marketContactPhone.ts — MK-17) دخلا الجسم بتصنيف مؤرخ بنمط الموجتين نفسه. */ /* الموجة 2 (سوق Micro — أمر wave-2.md الخطوة 3، نفس-الـPR 15/12/2026): 58→59 — صف market/marketFilters.ts في READ_LIKE_CORPUS_BASELINE نفسه (التصنيف المؤرخ في الحارس)؛ التثبيت عُدّل هنا من 58 إلى 59 الذي يطبعه الحارس — لا تعديل صامت. */ /* الموجة 1 (سوق Micro — نفس-الـPR 14/12/2026): 51→58 — سبعة صفوف لبيت السوق أضيفت للأساس بتصنيف مؤرخ في READ_LIKE_CORPUS_BASELINE نفسه — لا تعديل صامت. */ /* لوحة الإدارة — الخطوة 5 (نفس-الـPR 12/12/2026): 50→51 — خدمة البحث القارئة دخلت الجسم بتصنيف موثق. */ /* لوحة الإدارة — الخطوة 4 (نفس-الـPR 12/12/2026): 49→50 — خدمة «بانتظارك» القارئة دخلت الجسم بتصنيف موثق. */ /* 4ب: 50→49 (خدمة العميل v1 غادرت الجسم بملفها مع صفحات v1 السبع — إعادة إرساء موثقة لا تعديل صامت). */ /* 4أ: 49→50 (خدمة الدفعة الثانية بتصنيف موثق). */ /* 3ج ثم 3د: 47→48 (خدمة التنفيذ) ثم 48→49 (خدمة التقييم بتصنيف موثق) — لا تعديل صامت. */
    expect(new Set(READ_LIKE_CORPUS_BASELINE).size).toBe(
      134 /* أمر أساس قالب النماذج المشترك (2/1/2027 — DOC-085/WS-283): 132→134 — ملفا جسم القراءة الجديدان manage/presentation/effectText.ts وmanage/saveRunner.ts (تصنيف مؤرخ نفس-الـPR، قاعدة D-04). مركز التحكم (أمر 2/1/2027 — DOC-084/WS-282): 130→132 — بيت controlCenter الجديد في العميل (announcementDismissal.ts وبابه index.ts — علامة إغلاق رسالة المستخدمين: قراءة localStorage مباشرة مسجلة في حارس التخزين، بلا أي فعل كتابة على منفذ المخزن) دخلا الجسم والأساس بتصنيف مؤرخ نفس-الـPR (قاعدة D-04). */ /* أمر النسخ الليلي المشفّر — الفرع البديل (DOC-081/WS-279) 2/1/2027: 129→130 — admin/backupService.ts (قراءة HTTP خادمي بلا كتابة تخزين) دخلت الجسم بتصنيف مؤرخ. */ /* دمج main (PR #510 «استرجاع المشروع») 01/01/2027: 128→129 — network/projectRestoreService.ts. */ /* أمر «شاشة اسأل مايكرو الأولى» (ح7، DOC-079/WS-277، 01/01/2027): 126→128 — ملفا قراءة جديدان في بيت ask (المحادثات والإعدادات) دخلت الجسم بتصنيف مؤرخ نفس-الـPR. */ /* أمر «شاشة اسأل مايكرو الأولى» (ح6، DOC-079/WS-277، 01/01/2027): 123→126 — ثلاثة ملفات قراءة جديدة في بيت ask (الصوت) دخلت الجسم بتصنيف مؤرخ نفس-الـPR. */ /* أمر «شاشة اسأل مايكرو الأولى» (ح5، DOC-079/WS-277، 01/01/2027): 118→123 — خمسة ملفات قراءة جديدة في بيت ask (المساعد الذكي) دخلت الجسم بتصنيف مؤرخ نفس-الـPR. */ /* أمر «شاشة اسأل مايكرو الأولى» (ح1–ح4، DOC-079/WS-277، 01/01/2027): 106→118 — اثنا عشر ملفاً قراءة جديدة في بيت ask دخلت الأساس بتصنيف مؤرخ نفس-الـPR (قاعدة D-04). */ /* دمج PR #508 مع «خادم المساعد الذكي» 01/01/2027: 105→106 — ask/recording/index.ts من فرع الفهم فوق admin/askAdminService.ts. */ /* أمر «اسأل مايكرو: خادم المساعد الذكي وقاعدة بياناته» 01/01/2027 (DOC-078/WS-276): 104→105 — admin/askAdminService.ts دخلت الجسم والأساس بتصنيف مؤرخ. */ /* دمج main (PR #499) في «تذكير الدين وملخص الطلب على واتساب» 31/12/2026 (DOC-072/WS-270): 103→104 — manage/whatsappMessage.ts فوق searchText.ts. */ /* أمر «البحث داخل الصفحات» (DOC-071/WS-269): 102→103 فوق شجرة «أبلغ عن مشكلة» المدموجة — searchText.ts دخل الجسم والأساس. */ /* أمر «أبلغ عن مشكلة» 30/12/2026 (DOC-069/WS-267): 100→102 فوق دمج main. */ /* أمر «تم الحفظ» مع «تراجع» (30/12/2026، DOC-068): 99→100 — باب بيت مانج في العميل manage/index.ts (برميل إعادة تصدير قارئ) دخل جسم القراءة والأساس بتصنيف مؤرخ في نفس-الـPR. */ /* ش4 (أمر مركز إشعارات واحد 29/12/2026، DOC-065/WS-263) وأمر «راجع فلوسك» (ر4/الإغلاق، DOC-063، 30/12/2026): 97→99 — خدمة المركز الواحدة ownerNotificationCenter.ts وجسر رجوع النماذج manage/returnFlow/formReturn.ts دخلا الجسم بتصنيف مؤرخ (قراءة/تعليم HTTP خادمي بلا كتابة تخزين، واشتقاق صرف لبناء وقراءة رابط ?savedOps= بلا قراءة خادم). */ /* ح3 (أمر pre-trial-hardening 28/12/2026): 95→97 — ملفا جسم القراءة الجديدان (admin/adminErrorsService.ts وdiagnostics/crashReporter.ts) دخلا الجسم والأساس بتصنيف مؤرخ. */ /* M-24 (إغلاق الجولة الثانية، 28/12/2026): 96→95 — صفر تكرار بعد حذف صف formDraftTestHarness مع الملف في M-24. */ /* أمر باقي السوق (DOC-056، 27/12/2026): 91→93 — صفر تكرار بعد إضافة صفّي الملفين الجديدين. */ /* أمر منطق «الطلبات» 22/12 — الجزء 2 (D-17/DOC-046، نفس-الـPR 24/12/2026): 89→90 — صفر تكرار بعد إضافة صف وحدة حالة التقويم. */ /* أمر ما قبل الإطلاق 6.3 (23/12/2026): 87→89 — صفّا بيت المالك (owner/ownerNotifications.ts وبابه owner/index.ts — دوال نقية بلا كتابة). */ /* أمر ما قبل الإطلاق 6.2 (23/12/2026): 86→87 — صفر تكرار بعد إضافة صف المشاركة. */ /* إصلاح ما قبل الإطلاق 4.6 (أمر المالك 23/12/2026): 83→86 — صفر تكرار بعد إضافة صفوف الثلاثية. */ /* الموجة 7 (سوق Micro — أمر wave-7.md الخطوة 2، نفس-الـPR 19/12/2026): 83→84 — صفر تكرار بعد إضافة صف الخدمة. */ /* الموجة 7 (سوق Micro — أمر wave-7.md الخطوة 0، نفس-الـPR 19/12/2026): 81→83 — صفر تكرار بعد إضافة صفّي كتالوج شاشة الإدارة. */ /* الموجة 6 (سوق Micro — أمر wave-6.md الخطوة 2، نفس-الـPR 19/12/2026): 74→81 — صفر تكرار بعد إضافة صفوف السبعة عند 0e2f67c9؛ التثبيت فات تلك الخطوة فأُكمل هنا. */ /* الموجة 5 (سوق Micro — أمر wave-5.md الخطوة 4، نفس-الـPR 18/12/2026): 73→74 — صفر تكرار بعد إضافة صف المدقق الفاصل. */ /* الموجة 5 (سوق Micro — أمر wave-5.md الخطوة 3، نفس-الـPR 16/12/2026): 70→73 — صفر تكرار بعد إضافة الصفوف الثلاثة. */ /* الموجة 4 (سوق Micro — أمر wave-4.md الخطوة 3، نفس-الـPR 16/12/2026): 68→70 — صفر تكرار بعد إضافة ملفي فصل الكتالوج. */ /* الموجة 3 (سوق Micro — أمر wave-3.md الخطوة 4، نفس-الـPR 16/12/2026): 62→64 — صفر تكرار بعد إدخال ملفي الخطوة 4. */ /* الموجة 3 (سوق Micro — أمر wave-3.md الخطوة 3، نفس-الـPR 16/12/2026): 61→62 — صفر تكرار بعد إضافة market/marketListingViews.ts وحدها. */ /* الموجة 3 (سوق Micro — أمر wave-3.md الخطوتان 1 و3، نفس-الـPR 16/12/2026): 59→61 — خدمة التفاصيل والتواصل v2 (market/marketDetailV2.ts) وسجل الرقم المحفوظ على الجهاز (market/marketContactPhone.ts — MK-17) دخلا الجسم بتصنيف مؤرخ بنمط الموجتين نفسه. */,
      /* المرحلة 2-ج (أمر المالك 26/12/2026، DOC-051 — بند #31، فحوص ما قبل الـPR 27/12/2026): 90→91 — برميل باب «إجابات تدفق العودة» manage/returnFlow/index.ts (إعادة تصدير قارئ حصراً بنمط session/index.ts) دخل الجسم بتصنيف مؤرخ في الأساس نفسه؛ والملف الكاتب (returnFlowAnswers.ts) أُخرج من خاصية القراءة بالتسمية الصريحة saveReturnFlowAnswers. */
    ); /* الموجة 2 (سوق Micro — أمر wave-2.md الخطوة 3، نفس-الـPR 15/12/2026): 58→59 — صفر تكرار بعد إضافة market/marketFilters.ts وحدها. */ /* الموجة 1 (سوق Micro — نفس-الـPR 14/12/2026): 51→58 — صفر تكرار بعد إضافة السبعة. */ /* لوحة الإدارة — الخطوة 5 (نفس-الـPR 12/12/2026): 50→51 — خدمة البحث القارئة دخلت الجسم بتصنيف موثق. */ /* لوحة الإدارة — الخطوة 4 (نفس-الـPR 12/12/2026): 49→50 — خدمة «بانتظارك» القارئة دخلت الجسم بتصنيف موثق. */ /* 4ب: 50→49 — إزالة القديم. */ /* 4أ: 49→50. */ /* 3د: 48→49. */ /* ديليفري v2 — الجزء 3ج: 47→48. */
  });

  it("growth: a new read-like file outside the governed corpus fails", () => {
    const root = cleanTree();
    write(root, path.join(APP, "brand-new-house", "freshReads.ts"), "export const listThings = () => 1;\n");
    const result = checkApplicationReadWrite(root);
    expect(
      result.violations.some(
        v => v.rule === "read-like-corpus-growth" && v.key === "brand-new-house/freshReads.ts",
      ),
    ).toBe(true);
  });

  it("property: a baseline file whose text gains a write-vocabulary definition fails", () => {
    const root = cleanTree();
    /* التعريف (لا الاستدعاء) يكفي لخرق الخاصية النصية — نفس منهج الأساس
     * الذي صنّف preferenceService.ts وlegacyFormDraftMigration.ts كاتبين
     * (الثاني حُذف بتقاعد ARCH-012 في 2026-10-15 — الجسم 63 لم يتغير: الملف
     * كان خارج جسم القراءة أصلًا بوصفه كاتبًا نصيًا). */
    /* M6.1: activity/activityLabels.ts حُذف — التمرين على مفتاح حي. */
    write(
      root,
      path.join(APP, "diagnostics", "routeTemplate.ts"),
      "export function saveRouteTemplate() { return 1; }\n",
    );
    const result = checkApplicationReadWrite(root);
    expect(
      result.violations.some(
        v => v.rule === "read-like-corpus-property" && v.key === "diagnostics/routeTemplate.ts",
      ),
    ).toBe(true);
  });

  it("stale: a baseline key that left the tree fails (same-PR hygiene)", () => {
    const root = cleanTree();
    fs.rmSync(path.join(root, APP, "time", "clock.ts"));
    const result = checkApplicationReadWrite(root);
    expect(
      result.violations.some(v => v.rule === "read-like-corpus-stale" && v.key === "time/clock.ts"),
    ).toBe(true);
  });

  it("swap is caught: the arriving file is growth AND the departing key is stale", () => {
    const root = cleanTree();
    /* M6.1: بيت cash حُذف — التمرين على بيت حي (market)؛ الموجة 8 الخطوة 3:
     * marketEstimate.ts نفسها غادرت الشجرة فصار التمرين على حالة الفلاتر
     * الحية (market/marketFilters.ts). */
    fs.rmSync(path.join(root, APP, "market", "marketFilters.ts"));
    write(root, path.join(APP, "market", "marketReads.ts"), "export const listEstimates = () => 1;\n");
    const result = checkApplicationReadWrite(root);
    expect(
      result.violations.some(v => v.rule === "read-like-corpus-growth" && v.key === "market/marketReads.ts"),
    ).toBe(true);
    expect(
      result.violations.some(v => v.rule === "read-like-corpus-stale" && v.key === "market/marketFilters.ts"),
    ).toBe(true);
  });

  it("a text-writer (defines save*/clear* methods) stays OUTSIDE the corpus by definition", () => {
    const root = cleanTree();
    write(
      root,
      path.join(APP, "some-house", "preferenceLikeService.ts"),
      "export async function saveBackupReminderEnabled() { return 1; }\n",
    );
    const result = checkApplicationReadWrite(root);
    /* لا نمو: الملف كاتب نصي (التعريف يُحتسب) فليس ملف قراءة أصلًا. */
    expect(result.violations.filter(v => v.key === "some-house/preferenceLikeService.ts")).toEqual([]);
    expect(satisfiesReadLikeProperty("function saveBackup() {}\n")).toBe(false);
    expect(satisfiesReadLikeProperty("function listThings() {}\n")).toBe(true);
  });

  it("scope: family files and root-family paths are excluded from the corpus predicate", () => {
    expect(readLikeCorpusInScope("finance/anythingReads.ts")).toBe(false);
    expect(readLikeCorpusInScope("transfers/anythingReads.ts")).toBe(false);
    expect(readLikeCorpusInScope("inventory/materialReads.ts")).toBe(true);
    expect(readLikeCorpusInScope("resultCodes.ts")).toBe(true);
    expect(readLikeCorpusInScope("anything.spec.ts")).toBe(false);
    expect(readLikeCorpusInScope("anything.tsx")).toBe(false);
  });
});
