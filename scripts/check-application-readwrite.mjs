#!/usr/bin/env node
/**
 * R5/S3 (WS-216/ARCH-007 — 2026-10-09): حارس قراءة/كتابة التطبيق — يثبت أن
 * ملفات القراءة المسجلة في عائلات R5 المالية لا تستدعي أي فعل كتابة على
 * منفذ التخزين (قبول الموجة: «القارئ لا يكتب» — F-08 حتمية لا عرضية).
 *
 *  - الطاقم المسجل `READER_FILES` (18 ملفًا عند التأسيس) + **آلية توسيع
 *    ذاتية**: أي ملف غير اختباري في العائلات الخمس يحمل وسم `PC-4 read-model:`
 *    في ترويسته (ترويسات S4) يُدرج تلقائيًا في المنع.
 *  - المنع: أي استدعاء (AST) لاسم يبدأ بـ save/commit/delete/replace/clear
 *    بحرف كبير — بصيغتي الوصول الخاص (`store.saveX()`) والمعرّف المجرد
 *    (`const {saveX} = store; saveX()`).
 *  - صف مسجل غادر الشجرة = فشل (نظافة الأساس نفس-الـPR).
 *
 * R11 W1A-1 / D-04 (R10A-F-019، قرار OD-GUARD الخيار A، 2026-10-14):
 *  - **جسم القراءة الكامل (read-like corpus) خارج العائلات الخمس** صار
 *    محروسًا some-membership + property في آن واحد، بأساس 63 ملفًا مقيسًا
 *    حيًّا عند 5ef4ce08 (تطابق سلسلة W0: 62 عند قاعدة R10-B ثم 63 بعد
 *    شريحة R10-B3 التي أضافت inventory/materialUnitLabels.ts).
 *  - **المُسند المسجل حرفيًا (لا اجتهاد في العدّ):** ملف `.ts` غير اختباري
 *    تحت `apps/prototype-web/client/src/application/`، بيته (أول مقطع من
 *    مساره النسبي) ليس من العائلات الخمس {finance, owner-money,
 *    financial-records, budgets, transfers}، ونصّ الملف خالٍ من أي مطابقة
 *    للنمط النصي `/(save|commit|delete|replace|clear)[A-Z][A-Za-z0-9_]*\s*\(/`.
 *    هذا المُسند النصي هو المنهج نفسه الذي أنتج الرقم المعتمد 63: الملف
 *    الحديّان تاريخيًا preferenceService.ts وlegacyFormDraftMigration.ts (حُذف الثاني بتقاعد
 *    ARCH-012 في 2026-10-15 — بقي الملف الحدّي الواحد) كانا يُصنّفان
 *    «كاتبين» نصيًا لأنهما **يعرّفان** توابع تبدأ بـ save أو clear (لا يستدعيانها) —
 *    قصدية موثقة لا تساهلًا: تعريف فعل كتابة في ملف يجعله كاتبًا محتملًا
 *    فيصح إخراجه من جسم القراءة.
 *  - **حدود موثقة (RV2):** الجسم «قراءته منفذ-المخزن» — عضو الجسم
 *    diagnostics/localDiagnosticsService.ts يكتب سجل تشخيص محلي عبر
 *    localStorage.setItem مباشرة (R11-W1A-NF-001، مسجل في التقرير)؛
 *    مفردة المنع النصية تغطي 100% من أفعال الكتابة على منفذ المخزن (89
 *    اسمًا) بينما localStorage خارج منفذ المخزن وحارسه — القيد مسجل لا
 *    مسكوت عنه.
 *  - **فشول ثلاثة مميزة:** ملف قراءة جديد خارج الجسم المحروس (growth)،
 *    ومفتاح أساس غادر الشجرة (stale)، وخرق الخاصية داخل الجسم (ملف
 *    مسجل صار نصّه يحمل فعل كتابة) — كلٌّ برسالته وسببه.
 *
 * لا يثبت (حدود موثقة بمالك ومحفز):
 *  1) مفردات المنع تغطي أفعال كتابة منفذ التخزين (save وcommit وdelete و
 *     replace وclearFormDrafts) — ليست مفردات خدمات الكاتب
 *     (createBudget/recordFinancialEvent/…)؛ قارئ يستدعي خدمة كاتب يهرّب —
 *     الطبقة مسجلة في السجل الحدي §5 (الكتاب عبر مالكها الكنوني).
 *  2) التسجيل لقطة + المُسند: ملف قارئ جديد لا يطابق المُسند (مثل ملف
 *     داخل العائلات الخمس) تبقى تغطيته لآلية PC-4؛ والملف المطابق بلا
 *     تسجيل يُرفض حتى يُصنف في نفس الـPR.
 *  3) الكتّاب السبعة خارج الطاقم عمدًا: قراءاتهم شروط كتابة موثقة.
 *
 * الاستخدام: node scripts/check-application-readwrite.mjs [repoRoot].
 * الخروج: 0 = نظيف؛ 1 = أي خرق؛ 2 = خطأ استخدام.
 */
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { ROOT } from "./check-runtime-cycles.mjs";

const CLIENT_APPLICATION = path.join("apps", "prototype-web", "client", "src", "application");
const TEST_PAT = /\.(test|spec|dom\.test|ui\.test|contract\.test|characterization\.test)\.[cm]?[jt]sx?$/;
const PC4_MARKER = "PC-4 read-model";
const WRITE_CALL = /^(save|commit|delete|replace|clear)[A-Z]/;

/** D-04 (R11 W1A-1): المُسند النصي المسجل حرفيًا — نفس المنهج الذي أنتج
 * الأساس المعتمد 63 (تعريفات save وclear تُحتسب كتابة نصية كما الاستدعاء). */
export const WRITE_VOCABULARY_TEXT_PATTERN = /(save|commit|delete|replace|clear)[A-Z][A-Za-z0-9_]*\s*\(/;

/** العائلات الخمس التي تحرسها آلية PC-4 (حدود التسجيل الأصلية). */
export const PC4_FAMILIES = ["finance", "owner-money", "financial-records", "budgets", "transfers"];

/**
 * طاقم القراءة المسجل (R5/S3 — تعداد حصري من الشجرة عند التأسيس: 18 ملفًا).
 * M6.1 (المرحلة ٦ — جرد الحذف، 2026-11-28): القارئون المسجلون الـ18 كلهم
 * كانوا في بيتي finance (17) وfinancial-records (1) وقد حُذف البيتان
 * بملفاتهما في موجة حذف الإدارة القديمة — أُفرغ الطاقم بجرد موثق لا
 * تخفيفًا للحارس: قاعدة «القارئ لا يكتب» وآلية الوسم PC-4 والجسم المحروس
 * كلها قائمة كما هي، وأي قارئ مستقبلي في العائلات الخمس يُسجَّل هنا أو
 * يُوسم PC-4 ويُفحص بنفس الصرامة (صف مسجل غادر الشجرة يظل فشلًا).
 */
export const READER_FILES = [];

/**
 * D-04 (R11 W1A-1، 2026-10-14): جسم القراءة الكامل خارج العائلات الخمس —
 * أُسس بـ63 ملفًا مقيسة حية عند 5ef4ce08 (98 ملفًا خارج العائلات − 35 كاتبًا
 * نصيًا)، ثم نما وتقلص بسلسلة تصنيفات موثقة حتى 91 عند M5.1 (2026-11-28).
 * M6.1 (المرحلة ٦ — جرد الحذف، 2026-11-28): حُذفت 50 مفتاحًا من الشجرة
 * في موجة حذف الإدارة القديمة (بيوت ask/الحدث المقترح، activity، agreements،
 * assets، cash، catalog، collections، cost، direct-sales، financial-pulse،
 * follow-up، fulfillment، home، inventory، loans، parties، scheduling،
 * suppliers وغيرها) — أُعيد إرساء الأساس إلى الـ41 ملفًا الحية بالضبط
 * (تضييق موثق لا تعديل صامت؛ قاعدة D-04 نفسها: المفتاح الغادر يُرفض حتى
 * يُزال بنفس الـPR). الالتحاق بالمُسند النصي أعلاه؛ أي ملف مطابق خارج هذا
 * الأساس يُرفض حتى يُصنف في نفس الـPR، وأي مفتاح يغادر الشجرة أو يخرق
 * خاصية القراءة يُرفض.
 */
export const READ_LIKE_CORPUS_BASELINE = [
  /* الاستكمال المستمر (DOC-041/WS-251 — أمر المالك 7593b9c4 §4 G01+G02، 2026-11-22):
   * بيت لوحة المشرف الجديد — قراءة من الخادم حصرًا عبر /api/admin/* (الطوابير
   * والبحث وسجل القرارات) بلا أي كتابة تخزين محلي؛ كل أوامر الإيقاف/الإلغاء
   * أوامر خادمية مدققة عبر الباب نفسه. صنّف في نفس الـPR الذي أدخله (قاعدة الحارس). */
  "admin/adminPanelService.ts",
  "admin/index.ts",
  /* ح3 (أمر pre-trial-hardening 28/12/2026، DOC-059): خدمة قائمة «الأعطال»
   * ووحدة إرسال أعطال الشاشات — كلاهما لا يكتب تخزين المتصفح إطلاقاً
   * (قراءة GET للقائمة، وإرسال POST صامت للعطل بلا أي كتابة محلية)؛
   * صنّفا في نفس-الـPR الذي أدخلهما (قاعدة الحارس D-04/R10A-F-019). */
  "admin/adminErrorsService.ts",
  /* أمر النسخ الليلي المشفّر (DOC-081/WS-279): قراءة واحدة لبطاقة حالة النسخ في الإدارة. */
  "admin/backupService.ts",
  "diagnostics/crashReporter.ts",
  /* أمر «أبلغ عن مشكلة» (30/12/2026، DOC-069/WS-267): خدمة قائمة بلاغات
   * الإدارة ووحدة إرسال بلاغ المستخدم — كلاهما لا يكتب تخزين المتصفح
   * إطلاقاً (قراءة GET للقائمة، وإرسال POST للبلاغ بلا أي كتابة محلية)؛
   * صنّفا في نفس-الـPR الذي أدخلهما (قاعدة الحارس D-04/R10A-F-019). */
  "admin/problemReportsService.ts",
  "diagnostics/problemReports.ts",
  /* المرحلة 1 (خ2/خ3 — أمر المالك 25/12/2026، DOC-047): باب بيت الجلسة —
   * برميل إعادة تصدير قارئ حصراً (لا يعرف شيئاً بنفسه)؛ الخدمتان المسؤولتان
   * عن الكتابة (clearOutbox ومسح المخازن والعلامة) ملفان كاتبان بتصنيف
   * الحارس النصي، فالباب نفسه يُصنف في الجسم بنمط admin/index.ts نفسه.
   * صنّف في نفس-الـPR الذي أدخله (قاعدة الحارس D-04/R10A-F-019). */
  "session/index.ts",
  /* المرحلة 2-ج (أمر المالك 26/12/2026، DOC-051 — بند #31): باب بيت «إجابات
   * تدفق العودة» — برميل إعادة تصدير قارئ حصراً بنمط session/index.ts نفسه
   * (لا يعرف شيئاً بنفسه)؛ الملف المسؤول عن الكتابة (returnFlowAnswers.ts
   * بتخزين الجلسة) أُخرج من خاصية القراءة بالتسمية الصريحة نفس-الـPR
   * (writeReturnFlowAnswers ← saveReturnFlowAnswers بنمط
   * saveActiveSurface) فصار كاتباً نصياً خارج الجسم.
   * صنّف في نفس-الـPR الذي أدخله (قاعدة الحارس D-04/R10A-F-019). */
  "manage/returnFlow/index.ts",
  /* أمر «راجع فلوسك» 29/12/2026 (ر4، DOC-063): جسر رجوع النماذج إلى
   * المراجعة (formReturn.ts) — اشتقاق صرف: يبني رابط الرجوع بمعرّفات
   * عمليات الجواب (?savedOps=) ويقرأه؛ لا قراءة خادم ولا كتابة تخزين
   * أصلاً، ونصه خالٍ من مفردات الكتابة فدخل خاصية القراءة نصيًا.
   * صنّف في نفس-الـPR الذي أدخله (قاعدة الحارس D-04/R10A-F-019). */
  "manage/returnFlow/formReturn.ts",
  /* المرحلة 3 المالية (أمر المالك 27/12/2026، DOC-055 — بند مق2): باب بيت
   * «تعبئة حفظ البند النصي كمنتج» — برميل إعادة تصدير قارئ حصراً بنمط
   * session/index.ts نفسه (لا يعرف شيئاً بنفسه)؛ الداخلية productPrefill.ts
   * حساب نقني بلا أي قراءة أو كتابة أصلاً، وتسميتا saveAs* تخرجها نصياً
   * من خاصية القراءة بنمط returnFlowAnswers نفسه.
   * صنّف في نفس-الـPR الذي أدخله (قاعدة الحارس D-04/R10A-F-019). */
  "manage/productPrefill/index.ts",
  /* أمر «تم الحفظ» مع «تراجع» 30/12/2026 (ت2، DOC-068): باب بيت مانج في
   * العميل — برميل إعادة تصدير قارئ حصراً بنمط session/index.ts نفسه (لا
   * يعرف شيئاً بنفسه)؛ الداخلية saveNotice.ts مسؤولة عن كتابة حالة الرسالة
   * في الذاكرة (clearSaveNotice) فأُخرجت من خاصية القراءة بالتسمية الصريحة
   * نفسها. صنّف في نفس-الـPR الذي أدخله (قاعدة الحارس D-04/R10A-F-019). */
  "manage/index.ts",
  /* لوحة الإدارة — الخطوة 4 (أ.4، 12/12/2026): خدمة «بانتظارك» — قراءة
   * موحدة من GET /api/admin/awaiting حصرًا (الصفوف والمصادر الفاشلة
   * والفئات) بلا أي كتابة؛ صنّفت في نفس-الـPR الذي أدخلها (قاعدة الحارس
   * — امتداد بيت المشرف القارئ نفسه). */
  "admin/adminAwaitingService.ts",
  /* لوحة الإدارة — الخطوة 5 (أ.6، 12/12/2026): خدمة البحث الخدمية —
   * قراءاتها الأربع عبر الباب نفسه (البحث والشخص وعرض الحجز وعرض
   * الإعلان) وأوامر قرارات صفحة الشخص الثلاثة أوامر HTTP خادمية مدققة
   * (الهوية والمورد في السوق عبر نقاط panel ومراجعة السوق القائمة)؛ بلا
   * أي كتابة تخزين محلي؛ صنّفت في نفس-الـPR الذي أدخلها (قاعدة الحارس
   * — امتداد بيت المشرف القارئ نفسه). */
  "admin/adminSearchService.ts",
  /* الموجة 7 (سوق Micro — أمر wave-7.md الخطوة 2، نفس-الـPR 19/12/2026):
   * خدمة شاشة مراجعة السوق العميلية — قراءاتها (العدّادات والقوائم الثلاث
   * والتفاصيل والبلاغات والتوثيق والأقسام) وأوامر قراراتها (الإعلان
   * والإيقاف وفكّه والبلاغ والتوثيق والقسم وخصائصه) كلها عبر باب الشبكة
   * بمفاتيح تكرار فوق /api/admin/market-v2/* بلا أي كتابة تخزين محلي؛
   * صنّفت في نفس-الـPR الذي أدخلها (قاعدة الحارس — امتداد بيت المشرف
   * القارئ نفسه). */
  "admin/marketAdminService.ts",
  /* أمر «اسأل مايكرو: خادم المساعد الذكي وقاعدة بياناته» 31/12/2026
   * (DOC-078/WS-276): خدمة صفحة إدارة «المساعد الذكي» في بيت المشرف —
   * قراءة الصفحة (GET /api/admin/ask) وأمرَاها (PUT /api/admin/ask وPOST
   * /api/admin/ask/improvements/:id/handled) كلها عبر باب الشبكة، بلا أي
   * كتابة تخزين محلي؛ صنّفت في نفس-الـPR الذي أدخلها (قاعدة الحارس
   * D-04/R10A-F-019 — امتداد بيت المشرف القارئ نفسه). */
  "admin/askAdminService.ts",
  /* ش4 (أمر مركز إشعارات واحد 29/12/2026، DOC-065/WS-263): خدمة المركز
   * الواحدة في بيت المالك — قراءة الصفحة والعدّين والتعليم بنوعيه كلها
   * HTTP خادمي عبر مساري المركز الجديدين (ش1/ش2) بلا أي كتابة تخزين
   * محلي؛ صنّفت في نفس-الـPR الذي أدخلها (قاعدة الحارس D-04/R10A-F-019). */
  "owner/ownerNotificationCenter.ts",
  /* الملحق §10.2 (DOC-041/WS-251 — أمر المالك 2026-11-22): بيت اسأل Micro —
   * القراءة عبر الباب ask/index.ts (إعادة تصنيف مؤرخة 2026-11-22: الخدمتان
   * المحذوفتان askFinancialDraftService وaskHistoryService غادرتا الجسم
   * بملفاتهما في M6.1 — الباب يبقى قارئًا نقيًا). */
  "ask/index.ts",
  /* البند ف7 — أمر «اسأل مايكرو» الوكيل 2 (WS-275/DOC-077، نفس-الـPR 2027-01-01):
   * باب بيت تسجيل عمليات «اسأل مايكرو» — برميل إعادة تصدير قارئ حصراً بنمط
   * session/index.ts وmanage/index.ts نفسهما (لا يعرف شيئاً بنفسه، ويصدّر
   * دوال بابه بلا أي فعل كتابة في نصه). الملف المسؤول عن الكتابة
   * (recording/draftWrites.ts) أُخرج من خاصية القراءة بالتسمية الصريحة نفسها
   * (saveDraftWrites تنفّذ كتابات دوال الحفظ المحقونة واحدةً بعد واحدة بمفتاح
   * طلب ثابت) فصار كاتباً نصياً خارج الجسم، كباب مانج الذي يصدّر writes.
   * صنّف في نفس-الـPR الذي أدخله (قاعدة الحارس D-04/R10A-F-019). */
  "ask/recording/index.ts",
  /* أمر «شاشة اسأل مايكرو» 31/12/2026 (DOC-079/WS-277 — ح1): متحكّم الشاشة
   * `ask/askController.ts` منسّق بلا كتابة على منفذ التخزين (شبكته بحقن
   * `AskApi`) فصار قارئاً نصياً؛ يُعاد تصنيفه كاتباً نصياً في ح4 حين يستدعي
   * `saveDraftWrites`. صنّف في نفس-الـPR الذي أدخله (قاعدة D-04). */
  "ask/askController.ts",
  /* الأمر نفسه (ح3): بداية الشاشة و«كل الأسئلة» — طلبات السطر المهم وصياغته
   * من أجوبة الخادم، وتقسيم الأسئلة الـ92 مع البحث؛ نقي بلا كتابة. */
  "ask/askStart.ts",
  /* الأمر نفسه (ح2): منطق السؤال والجواب وأزراره ونصوصه وخيط رسائله — ستة
   * ملفات نقية بلا كتابة على منفذ التخزين (شبكتها بحقن `postFigures`). في ح3
   * فُصل المتحكّم التزاماً بحاتم الحجم (ملف جديد دون 400 سطراً غير فارغ):
   * `askConversation.ts` (المحادثة على المخزن) و`askState.ts` (الحالة والمخزن
   * والتبعيات)، وفُصل الشرح والمصطلحات والحالات الخاصة في `askGuidance.ts`. */

  "ask/askButtons.ts",
  /* الأمر نفسه (ح4): نموذج بطاقة التسجيل وقيم أجوبته المكتوبة وفحص ما قبل الحفظ
   * وعرضه — ثلاثة ملفات نقية بلا كتابة (شبكة الفحص في المتحكّم `askRecording.ts`
   * وهو كاتب نصي: يستدعي دالة الحفظ المحقونة `saveRecord`). */
  "ask/askCard.ts",
  "ask/askCardAnswers.ts",
  "ask/askCardChecks.ts",
  "ask/askConversation.ts",
  "ask/askGuidance.ts",
  "ask/askQuestion.ts",
  "ask/askState.ts",
  "ask/askTexts.ts",
  "ask/askTurns.ts",
  /* الأمر نفسه (ح5، المساعد الذكي، 01/01/2027): منسّق المساعد على المخزن
   * (`askAssistant.ts`: شبكته بحقن `AskApi` ولا يستدعي دالة حفظ تخزين) وقواعده
   * النقية ونصوصه المعتمدة، وعقدا رسائله وطريق السؤال الملفّان ورقياً لقطع
   * دورة الأنواع (`askAssistantTurns.ts` و`askOutcome.ts`). */
  "ask/askAssistant.ts",
  "ask/askAssistantRules.ts",
  "ask/askAssistantTexts.ts",
  "ask/askAssistantTurns.ts",
  "ask/askOutcome.ts",
  /* الأمر نفسه (ح6، الصوت): منسّق الصوت وباب تسجيل المتصفح ونصوصه — بلا كتابة
   * تخزين (الملف في الذاكرة ولا يُحفظ، والشبكة بحقن `AskApi`). */
  "ask/askVoice.ts",
  "ask/askVoicePort.ts",
  "ask/askVoiceTexts.ts",
  /* الأمر نفسه (ح7، المحادثات والإعدادات): نصوص المحادثات وقائمة حالتها، ونصوص
   * قسم «المساعد الذكي» — نقية بلا شبكة. أما منسّقا المحادثات والإعدادات
   * (`askHistory.ts` و`askSettings.ts`) فكاتبان نصيان بمفردات الحارس (يستدعيان
   * `deleteEntry` و`clearAll` من باب المخزن المحقون) فخارج الجسم كالخدمة نفسها. */
  "ask/askHistoryTexts.ts",
  "ask/askSettingsTexts.ts",
  /* أمر «استرجاع المشروع» (01/01/2027 — WS-278/DOC-080): خدمة العميل
   * network/projectRestoreService.ts تحويلية (HTTP عبر apiFetch) بلا حساب:
   * معاينة ملف نسخة بيانات المشروع واسترجاعه وترجمة أسباب الرفض إلى جمل.
   * الكتابة كلها على الخادم؛ صنّف هنا في نفس-الـPR الذي أدخله (D-04). */
  "network/projectRestoreService.ts",
  /* الجزء 4ب (08/12/2026 — ملحق م.2 وإزالة القديم): خدمة العميل v1
   * deliveryService.ts غادرت الشجرة بملفها مع صفحات v1 السبع — الخدمة
   * كانت قارئة خادمية (HTTP) فأُدرجت هنا عند ولادتها؛ بيت ديليفري الحي
   * كله v2 الآن وقراءاته في الأعضاء الأربعة أدناه (نمط رحيل خدمتي ask
   * المحذوفتين في M6.1 نفسه — إعادة إرساء موثقة لا تعديل صامت). */
  /* ديليفري v2 — الجزء 2أ من خطة التسليم (نفس-الـPR، 06/12/2026): أساس
   * ديليفري v2 — الأربعة قراءة صرفة بالمعنى الحرفي: خدمة العميل الجديدة
   * (deliveryV2Service.ts: قراءة حالة المفتاح والمشروعات والإشعارات عبر
   * باب الشبكة + كتابات HTTP بمفاتيح تكرار، لا كتابة تخزين محلي أبدًا)
   * وثلاثية كتالوج النصوص (keys.ts: مفاتيح المواصفة، ar.ts: القيم
   * العربية الثابتة، index.ts: باب البحث فاشلًا مغلقًا) بنمط بيت مانج
   * نفسه (M1.8/M1.9a). صنّفت وفق قاعدة D-04/R10A-F-019. */
  "delivery/deliveryV2Service.ts",
  /* ديليفري v2 — الجزء 3ج من خطة التسليم (نفس-الـPR، 06/12/2026): خدمة
   * التنفيذ والإغلاق والمال — قراءتها ومنفذها باب الشبكة حصرًا (O-15
   * والطابور الإداري ومعاينة الصافي)، وكتاباتها أوامر HTTP مدققة على
   * مسارات 3ج خلف الجلسة والمفتاح، بلا أي كتابة تخزين محلي على منفذ
   * المخزن. طابور انقطاء G-07 (الخطوات الأربع) يلمس تخزين المتصفح عبر
   * المهايئ المسجل storage/delivery/offlineOutboxStorage حصرًا (حد RV2
   * نفسه — خارج منفذ المخزن وحارسه check-diagnostics-storage)، والخدمة
   * تحقن منفذه ولا تعرف المتصفح. صنّف وفق قاعدة D-04/R10A-F-019.
   *
   * المرحلة 1 (خ2 — أمر المالك 25/12/2026، DOC-047): أُخرج من جسم القراءة
   * بإعادة تصنيف موثقة في نفس-الـPR (قاعدة الحارس) — الخدمة صارت تعرّف
   * clearOutbox() (تفريغ الطابور عند الخروج بعد التحذير): فعل كتابة صريح
   * على تخزين المتصفح بلا اسم مسجل، فبقاؤها في الجسم خرق خاصية؛ هي الآن
   * ملف كاتب بتصنيف الحارس النصي، وكتابتها عبر المهايئ المسجل نفسه
   * (offlineOutboxStorage — حارس تخزين المتصفح لا حارس منفذ المخزن). */
  /* ديليفري v2 — الجزء 3د (نفس-الـPR 06/12/2026): خدمة التقييم والسمعة
   * والسجل — قراءتها وأوامرها عبر باب الشبكة حصرًا (تقديم تقييم واعتراض
   * وسجل السائق بفتراته)، بلا أي كتابة تخزين محلي على منفذ المخزن.
   * صنّف وفق قاعدة D-04/R10A-F-019. */
  "delivery/deliveryRatingV2Service.ts",
  /* ديليفري v2 — الجزء 4أ (نفس-الـPR 07/12/2026): خدمة الدفعة الثانية —
   * قراءاتها وأوامرها عبر باب الشبكة حصرًا (اقتراح G-08 و«وافق على الكل»
   * D-07 ومنتقي O-14 وقرارات الإدارة A-10…A-13)، بلا أي كتابة تخزين محلي
   * على منفذ المخزن. صنّف وفق قاعدة D-04/R10A-F-019. */
  "delivery/deliveryPart4aService.ts",
  /* ديليفري v2 — الجزء 6.2 من أمر ما قبل الإطلاق (نفس-الـPR، 23/12/2026):
   * مشاركة ملف السائق العام — قراءة صرفة لواجهات الجهاز (navigator.share
   * وnavigator.clipboard وwindow.location) بلا أي كتابة تخزين محلي على
   * منفذ المخزن (النسخ الاحتياطي إلى حافظة النظام لا إلى المخزن).
   * صنّف وفق قاعدة D-04/R10A-F-019. */
  "delivery/shareDriverProfile.ts",
  "delivery/strings/ar.ts",
  /* أمر ما قبل الإطلاق 6.3 (نفس-الـPR، 23/12/2026): بيت المالك — عدّادات
   * جرس الإشعارات الموحّد ونصفه البابي (owner/ownerNotifications.ts و
   * owner/index.ts — دوال نقية بلا أي وصول تخزين؛ الشارتان تُحسبان من
   * قراءتي السوق والتوصيل عبر بابيهما في الواجهة). صنّف وفق D-04. */
  "owner/ownerNotifications.ts",
  "owner/index.ts",
  "delivery/strings/index.ts",
  "delivery/strings/keys.ts",
  "delivery/index.ts",
  "diagnostics/index.ts",
  "diagnostics/localDiagnosticsService.ts",
  "diagnostics/routeTemplate.ts",
  /* M-24 (إغلاق الجولة الثانية، 28/12/2026، نفس-الـPR): صف
   * drafts/formDraftTestHarness.ts حُذف — الملف من الملفات الميتة الأربعة
   * التي أزالها M-24؛ 96 ← 95 صفًا (تضييق موثق لا صامت). */
  "estimates/index.ts",
  /* S10: كعب اختبار الحد لحاسبة التخطيط (نمط formDraftTestHarness) — يستورد
   * المخزن وينشئ الخدمة للاختبارات وحدها؛ لا يدخل بناء الإنتاج. */
  "estimates/planningCalculatorTestHarness.ts",
  "formatting/formatters.ts",
  "identity/buildIdentity.ts",
  "input/englishNumeric.ts",
  "input/index.ts",
  /* M1.8/M1.9a (Wave C — §10/§11 + §14.2/D-7، نفس-الـPR 2026-11-26): بيت
   * كتالوج نصوص مانج — ثلاثته قراءة صرفة: مفاتيح المواصفة (keys.ts) وقيمها
   * العربية الثابتة (ar.ts) وباب البحث فاشلًا مغلقًا (index.ts)؛ أصول
   * ثابتة بلا حالة ولا كتابة تخزين. صنّف في نفس الـPR وفق قاعدة
   * D-04/R10A-F-019 (تصحيح M1.9a المعتمد من المالك). */
  "manage/strings/ar.ts",
  "manage/strings/index.ts",
  "manage/strings/keys.ts",
  /* أمر «تذكير الدين وملخص الطلب على واتساب» 30/12/2026 (DOC-072، نفس-الـPR):
   * دالتا بناء نصي رسالة واتساب نقيتان (buildDebtReminder وbuildSaleSummary)
   * من كتالوج النصوص ونصوص الخادم الجاهزة — قراءة صرفة نصياً (لا فعل
   * save/commit/delete/replace/clear ولا كتابة تخزين ولا حالة)؛ صنّف في
   * نفس الـPR وفق قاعدة D-04/R10A-F-019. */
  "manage/whatsappMessage.ts",
  /* M5.1 (مانج-في₂ المرحلة 5 — أمر المالك phase-5-prompt-EN.md، نفس-الـPR
   * 2026-11-28): بيتا عميل مانج الجديدان — api (نداءات HTTP رفيعة عبر باب
   * الشبكة المعتمد: قراءات §8 وكتابات §5 بمفاتيح تكرار، لا كتابة تخزين
   * أبدًا) وpresentation (تنسيق إدخال/عرض خالص + خرائط أخطاء §11)؛ كلاهما
   * قراءة صرفة بالمعنى الحرفي. صنّفا في نفس الـPR وفق قاعدة D-04/R10A-F-019.
   * M5.3 (نفس-الـPR): كتابات مانج غادرت الجسم — saveManageProduct (فعل
   * «حفظ» P-23 الحرفي) جعلت نصها «كاتبًا نصيًا» وبابه الصادق كذلك (كتابات
   * HTTP، لا كتابة تخزين قط) — إعادة التصنيف الموثقة التي ينص عليها D-04. */
  "manage/api/errors.ts",
  "manage/api/index.ts",
  "manage/api/reads.ts",
  /* M5.7 (قسمة السطح): أشكال قراءات مانج — أنواع فقط (قراءة صرفة بلا أي
   * فعل كتابة)؛ انضمت للجسم بفحص الخاصية نفسه في نفس الـPR. */
  "manage/api/shapes.ts",
  /* G2 (أمر المالك — الدفعة الأخيرة، R-6، نفس-الـPR 30/11/2026): مستمع عودة
   * التطبيق لفحص الانقطاع — قراءة صراحة نصيًا (لا فعل save/commit/delete/
   * replace/clear): يسجّل مستمع visibilitychange ويستدعي كتابة HTTP وحيدة
   * (detectAbsence عبر باب writes) بلا أي كتابة تخزين محلي — التصنيف
   * الموثق الذي ينص عليه D-04/R10A-F-019. */
  "manage/api/appReturn.ts",
  "manage/presentation/display.ts",
  "manage/presentation/errorText.ts",
  "manage/presentation/index.ts",
  "manage/presentation/moneyInput.ts",
  /* أمر منطق «الطلبات» 22/12 — الجزء 2 (D-17، 24/12/2026): وحدة حالة
   * تقويم الطلبات النقية (ج1/ج3/ج4) — ملف قراءة خالص بلا أفعال كتابة. */
  "manage/ordersCalendarState.ts",
  "market/index.ts",
  "market/marketInstallNotifications.ts",
  /* الموجة 8 (سوق Micro — أمر docs/market/orders/wave-8.md الخطوة 3،
   * نفس-الـPR 20/12/2026): سطرا جسم القراءة للخدمة القديمة للمقيّم
   * (marketEstimate.ts) وخدمة السوق القديم (marketService.ts) زالا مع
   * حذف السوق القديم — بقية جسم السوق الحي كما هو.
   * الخطوة 5 (§19.1/G-05): وحدة إذن الإشعارات بعد الإضافة دخلت الجسم
   * بتصنيف مؤرخ — قراءة صرفة فوق باب الشبكة بلا أي كتابة تخزين. */
  /* الموجة 1 (سوق Micro — أمر docs/market/orders/wave-1.md الخطوتان 2-4،
   * نفس-الـPR 14/12/2026): سبعة ملفات قرائية جديدة لبيت السوق — خدمة
   * التصفح v2 (marketBrowseV2.ts: قراءات GET عبر باب الشبكة حصرًا)،
   * وعمليات البحث الأخيرة على الجهاز (marketRecentSearches.ts: سجل محلي
   * ضيق بثمانية عناصر عبر localStorage مباشرة — حد RV2 نفسه المسجل
   * لـdiagnostics المحلي، R11-W1A-NF-001؛ بلا أي فعل كتابة بمعجم المنع)،
   * والتوأم النصي marketText.ts (تطبيع صرف بلا حالة)، وmarketUnits.ts
   * (صيغ الوحدات من الكتالوج)، وثلاثية كتالوج النصوص strings/{keys,ar,
   * index}.ts (مفاتيح وقيم عربية ثابتة وباب بحث فاشلًا مغلقًا — نمط بيت
   * مانج M1.8/M1.9a وبيت ديليفري نفسه)؛ صنّفت بتصنيف مؤرخ نفس-الـPR
   * وفق قاعدة D-04/R10A-F-019. */
  /* الموجة 2 (سوق Micro — أمر docs/market/orders/wave-2.md الخطوة 3،
   * نفس-الـPR 14/12/2026): حالة الفلاتر المطبقة في رابط الصفحة — قراءة
   * وكتابة URLSearchParams وتسمية القيم للرقائق، بلا أي كتابة تخزين
   * (الرابط وحده الحالة — §10.2-7)؛ صنّفت في نفس الـPR الذي أدخلها. */
  "market/marketFilters.ts",
  "market/marketBrowseV2.ts",
  "market/marketRecentSearches.ts",
  /* أمر باقي السوق (DOC-056، نفس-الـPR 27/12/2026): سجل «شاهدتها مؤخراً»
   * على الجهاز (marketRecentViewed.ts: localStorage مباشر لعشرة معرفات
   * — نمط marketRecentSearches نفسه R11-W1A-NF-001) وذاكرة رجوع تبويب
   * السوق في الذاكرة وحدها (marketTabReturn.ts: حالة وحدة بلا تخزين —
   * سوق-47 وسوق-48). */
  "market/marketRecentViewed.ts",
  "market/marketTabReturn.ts",
  "market/marketText.ts",
  "market/marketUnits.ts",
  /* الموجة 5 (سوق Micro — أمر docs/market/orders/wave-5.md الخطوة 4،
   * نفس-الـPR 18/12/2026): مدقق التحديث السريع الفاصل (فصل DOC-034 عن
   * ملف التحقق) — مدخل نقي بلا أي كتابة تخزين؛ صنّف بتصنيف مؤرخ
   * نفس-الـPR وفق قاعدة D-04/R10A-F-019. */
  "market/marketValidationQuick.ts",
  /* الموجة 3 (سوق Micro — أمر docs/market/orders/wave-3.md الخطوتان 1 و3،
   * نفس-الـPR 16/12/2026): ملفان قرائيان جديدان لبيت السوق — خدمة
   * التفاصيل والتواصل v2 (marketDetailV2.ts: قراءات GET وأوامر POST عبر
   * باب الشبكة حصراً بلا أي كتابة تخزين) وسجل الرقم المحفوظ على الجهاز
   * (marketContactPhone.ts: قراءة وكتابة localStorage مباشرة بنمط سجل
   * البحث نفسه — حد RV2 المسجل في حارس التشخيص R11-W1A-NF-001؛ لا فعل
   * كتابة بمعجم المنع)؛ صنّفا بتصنيف مؤرخ نفس-الـPR وفق قاعدة
   * D-04/R10A-F-019. */
  "market/marketDetailV2.ts",
  "market/marketContactPhone.ts",
  /* الموجة 3 (سوق Micro — أمر docs/market/orders/wave-3.md الخطوة 3،
   * نفس-الـPR 16/12/2026): الملف القرائي الثالث لخطوة الصفحة — علامة
   * المشاهدات في الجلسة (marketListingViews.ts: قراءة وكتابة sessionStorage
   * مباشرة بنمط الرقم المحفوظ نفسه — حد RV2 المسجل في حارس التشخيص
   * R11-W1A-NF-001؛ لا فعل كتابة بمعجم المنع)؛ صنّف بتصنيف مؤرخ
   * نفس-الـPR وفق قاعدة D-04/R10A-F-019. */
  "market/marketListingViews.ts",
  /* الموجة 3 (سوق Micro — أمر docs/market/orders/wave-3.md الخطوة 4،
   * نفس-الـPR 16/12/2026): ملفان قرائيان جديدان لخطوة المسارات الأربعة
   * — الفعل المعلّق بعد الدخول (marketPendingAction.ts: قراءة وكتابة
   * sessionStorage بنمط علامة المشاهدات نفسها — حد RV2 المسجل) وعلامة
   * ورقة الوصول لليوم (marketReachability.ts: قراءة وكتابة localStorage
   * بنمط الرقم المحفوظ نفسه)؛ صنّفا بتصنيف مؤرخ نفس-الـPR وفق قاعدة
   * D-04/R10A-F-019. */
  "market/marketPendingAction.ts",
  "market/marketReachability.ts",
  /* الموجة 4 (سوق Micro — أمر docs/market/orders/wave-4.md الخطوة 2،
   * نفس-الـPR 16/12/2026): ثلاثة ملفات جديدة — خدمة المحرر
   * (marketEditor.ts: قراءات GET وأوامر POST عبر باب الشبكة حصراً) وقواعد
   * التحقق النقية (marketValidation.ts: نقية بلا أي وصول) والتصغير على
   * الجهاز (marketImageResize.ts: canvas DOM لا تخزين)؛ وحدتا القراءة
   * والكتابة المسجلتان (مسودة الانقطاع sessionStorage — حد RV2 المسجل
   * في حارس التشخيص، الموضع الثامن). صنّفت بتصنيف مؤرخ نفس-الـPR وفق
   * قاعدة D-04/R10A-F-019. */
  "market/marketEditor.ts",
  "market/marketValidation.ts",
  "market/marketImageResize.ts",
  "market/marketEditorDraftLocal.ts",
  /* الموجة 4 (الخطوة 3، نفس-الـPR 16/12/2026): فصل DOC-034 لكتالوج نصوص
   * المحرر والنشر بعد أن دخل الكتالوج الموحد شريط WATCH — القاعدة نفسها:
   * مفاتيح ونصوص قراءة صرفة بلا أي وصول كتابة، صنّفا بتصنيف مؤرخ
   * نفس-الـPR وفق قاعدة D-04/R10A-F-019. */
  "market/strings/editorAr.ts",
  "market/strings/editorKeys.ts",
  /* الموجة 5 (سوق Micro — أمر docs/market/orders/wave-5.md الخطوة 3،
   * نفس-الـPR 16/12/2026): مشتقات عرض إعلاناتي النقية (marketMyListingsView.ts:
   * تبويب الحالة والمجموعة والافتراضي وجدول أزرار الصف 3.1 والـmeta — نقية بلا
   * أي وصول) وكتالوج نصوص إعلاناتي المفصول (strings/myListingsKeys.ts و
   * strings/myListingsAr.ts — DOC-034: قراءة صرفة)؛ خدمة القائمة نفسها
   * (marketMyListings.ts) خارج الجسم عمداً بأسماء أفعالها (confirm/delete/pause)
   * — صنّفت بتصنيف مؤرخ نفس-الـPR وفق قاعدة D-04/R10A-F-019. */
  "market/marketMyListingsView.ts",
  "market/strings/myListingsAr.ts",
  "market/strings/myListingsKeys.ts",
  "market/strings/ar.ts",
  "market/strings/index.ts",
  "market/strings/keys.ts",
  /* الموجة 6 (سوق Micro — أمر wave-6.md الخطوة 2، نفس-الـPR 18/12/2026):
   * الملفات السبعة الجديدة لبيت السوق كلها بلا أي كتابة تخزين محلي — خدمتا
   * المحفوظة والتنبيهات (HTTP عبر باب الشبكة حصراً: التعيين والإزالة
   * idempotent بجسم صريح، والتعليم idempotent)، والتوثيق والدعوة (رفع
   * الوثيقة والإرسال والتسجيل عبر الشبكة)، ومشتقات عرض التنبيهات النقية
   * (التجميع ونصوص الجزء 9)، وكتالوج الموجة المفصول (strings/wave6Keys.ts
   * وstrings/wave6Ar.ts — DOC-034: قراءة صرفة). */
  "market/marketInstallInvite.ts",
  "market/marketNotifications.ts",
  "market/marketNotificationsView.ts",
  "market/marketSaved.ts",
  "market/marketVerification.ts",
  "market/strings/wave6Ar.ts",
  "market/strings/wave6Keys.ts",
  /* الموجة 7 (سوق Micro — أمر wave-7.md الخطوة 0، نفس-الـPR 19/12/2026):
   * كتالوج نصوص شاشة الإدارة المفصل (strings/wave7Keys.ts و
   * strings/wave7Ar.ts — DOC-034: قراءة صرفة بلا أي كتابة تخزين محلي). */
  "market/strings/wave7Ar.ts",
  "market/strings/wave7Keys.ts",
  /* EX-D18 (2026-11-12): بيت الشبكة — عميل BFF نفس الأصل بلا أي كتابة تخزين محلي.
   * EX-D21 (DOC-037، Phase B — 2026-11-14): خدمة Ask Micro — قراءة حالة/سياق
   * وإرسال سؤال عبر الباب نفسه؛ لا كتابة محلية إطلاقًا.
   * EX-D23 M3→M4 (DOC-040، 2026-11-14): خدمة Manage المتصلة أُضيفت للسجل في M3
   * ثم أُخرجت منه في M4 بإعادة تصنيف موثقة (saveManageRecord — UPSERT حتمي
   * بCAS على الخادم حصرًا)؛ لا كتابة تخزين محلي في أي حال (بيت الشبكة كله).
   * M6.5 (المرحلة ٦ — قرار المالك ٣/D-8، نفس-الـPR 2026-11-29): عادت للجسم —
   * كتابة السجل saveManageRecord وعائلات الترحيل غادرت مع مخزن manage_record
   * وخادمه؛ الباقي (حالة الربط والوضع وتوليد السر في الذاكرة) قراءة صرفة بلا
   * أي فعل كتابة نصيًا (إعادة التصنيف الموثقة التي ينص عليها D-04).
   * الجزء 4ج (شرط الإطلاق، نفس-الـPR 08/12/2026): انضم ثم غادر في الالتزام
   * نفسه — انضم مع التصدير والمسح الخادمي، ثم أُضيف deleteAccount( لحذف
   * الحساب فصار «كاتباً نصياً» بمُسند D-04 نفسه (تعريف فعل كتابة في ملف
   * يجعله كاتباً محتملاً — نمط خروج saveManageRecord من M4 نفسه)؛ كتاباته
   * أوامر HTTP خادمية حصراً عبر باب الشبكة، ولا يكتب تخزيناً محلياً أبداً
   * (إعادة التصنيف الموثقة التي ينص عليها D-04). */
  /* د1 ود4 (أمر phase3-general — 27/12/2026، DOC-054، نفس-الـPR): ملفا بيت
   * الشبكة القراءيان الجديدان — كاشف متصفحات التطبيقات الداخلية (inAppBrowser:
   * دالة كشف نقية بلا أي حالة) وخدمة صورتي الحساب (accountPhotoService:
   * fetch/set/remove عبر باب الشبكة حصراً — أسماء set/remove ليست من مفردات
   * الكتابة النصية فالملف قارئ نصياً بتصنيف موثق؛ كتاباته أوامر HTTP
   * خادمية بفحص ملكية الخادم، لا كتابة تخزين محلي إطلاقاً). */
  "network/accountPhotoService.ts",
  "network/accountRolesService.ts",
  "network/apiClient.ts",
  "network/askMicroService.ts",
  "network/inAppBrowser.ts",
  "network/index.ts",
  "network/manageOnlineService.ts",
  "network/sessionService.ts",
  /* S10 (UNIT-030 — أمر b56967d8، DOC-019): بيت أدوات التخطيط النقي — دوال
   * حساب بلا أي تخزين (حفظ T01 في بيت التقديرات)؛ انضم للجسم بفحص
   * الخاصية نفسه: صفر أفعال كتابة نصيًا وتشغيليًا. */
  "planning/index.ts",
  "planning/planningToolsService.ts",
  "preferences/index.ts",
  /* إصلاح ما قبل الإطلاق 4.6 (أمر المالك 23/12/2026 — إصلاح فشل CI على
   * ba8a2ded عند text-density): بيت كتالوج نصوص ملف الحساب — ثلاثته قراءة
   * صرفة كأخواتها في بيوت الكتالوجات (delivery/manage/market strings):
   * مفاتيح ثابتة (keys.ts) وقيم عربية ثابتة (ar.ts) وباب بحث فاشلًا
   * مغلقًا (index.ts)؛ أصول ثابتة بلا حالة ولا كتابة تخزين. صنّف في
   * نفس الـPR وفق قاعدة D-04/R10A-F-019. */
  "profile/strings/ar.ts",
  "profile/strings/index.ts",
  "profile/strings/keys.ts",
  "resultCodes.ts",
  /* أمر «البحث داخل الصفحات» ش1 (30/12/2026 — DOC-071/WS-269): ملف جذر
   * التطبيق المشترك لتطبيع النص العربي وقاعدة المطابقة الواحدة (نُقل إليه
   * تعريف العميل من market/marketText.ts لأن حارس R6/R9 يمنع صفحات مانج من
   * استيراد ملف بيت السوق) — دوال نقيّة بلا I/O ولا حالة ولا أي كتابة
   * تخزين، ولا يُحفظ نص البحث على الجهاز. صنّف في نفس الـPR وفق قاعدة
   * D-04/R10A-F-019. */
  "searchText.ts",
  /* مركز التحكم (أمر 2/1/2027 — DOC-084/WS-282): بيت مركز التحكم في العميل —
   * علامة إغلاق رسالة المستخدمين على الجهاز تُقرأ من localStorage مباشرة
   * (مسجل في حارس التخزين) بلا أي فعل كتابة على منفذ المخزن؛ حفظ الإعدادات
   * نفسه أمر خادمي مدقق من بيت admin (controlCenterService.ts). صنّف في
   * نفس الـPR وفق قاعدة D-04/R10A-F-019. */
  "controlCenter/announcementDismissal.ts",
  "controlCenter/index.ts",
  "security/index.ts",
  "time/clock.ts",
  "time/index.ts",
  /* أمر أساس قالب النماذج المشترك (2/1/2027 — DOC-085/WS-283): صياغة سطر
   * «ماذا سيتغير» من جواب الخادم (presentation/effectText.ts) ومشغّل الحفظ
   * الصادق لانقطاع الشبكة (saveRunner.ts) — ذاكرة وحدها والشبكة عبر باب api،
   * بلا أي كتابة تخزين محلي. صنّف في نفس الـPR وفق قاعدة D-04/R10A-F-019. */
  "manage/presentation/effectText.ts",
  "manage/saveRunner.ts",
];

/** D-04: هل الملف (مساره النسبي من application/) داخل نطاق المُسند؟
 * البيت = أول مقطع من المسار؛ ملفات جذر application بلا بيت تظل داخل
 * النطاق (بيتها ليس من العائلات الخمس بطبيعته). */
export function readLikeCorpusInScope(relativeToApplication) {
  if (!relativeToApplication.endsWith(".ts")) return false;
  if (TEST_PAT.test(path.basename(relativeToApplication))) return false;
  const house = relativeToApplication.includes("/") ? relativeToApplication.split("/")[0] : null;
  if (house !== null && PC4_FAMILIES.includes(house)) return false;
  return true;
}

/** D-04: هل يحقق الملف خاصية القراءة النصية؟ (خلوّ النص من فعل الكتابة). */
export function satisfiesReadLikeProperty(content) {
  return !WRITE_VOCABULARY_TEXT_PATTERN.test(content);
}

function listApplicationFiles(repoRoot) {
  const out = [];
  const dir = path.join(repoRoot, CLIENT_APPLICATION);
  const walk = d => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, e.name);
      if (e.isDirectory()) walk(full);
      else out.push(full);
    }
  };
  walk(dir);
  return out.filter(f => f.endsWith(".ts") && !TEST_PAT.test(path.basename(f)));
}

/** رصد أي استدعاء كتابة في ملف قارئ (وصول خاص أو معرّف مجرد). */
export function writeCallsIn(sourceFile) {
  const calls = [];
  const visit = node => {
    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      const name = ts.isPropertyAccessExpression(callee)
        ? callee.name.text
        : ts.isIdentifier(callee)
          ? callee.text
          : null;
      if (name && WRITE_CALL.test(name)) calls.push(name);
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return calls;
}

/** الملفات المحروسة: الطاقم المسجل + كل ملف موسوم PC-4 في العائلات الخمس. */
export function enrolledReaderFiles(repoRoot) {
  const auto = [];
  for (const family of PC4_FAMILIES) {
    const dir = path.join(repoRoot, CLIENT_APPLICATION, family);
    if (!fs.existsSync(dir)) continue;
    const walk = d => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const full = path.join(d, e.name);
        if (e.isDirectory()) walk(full);
        else if (e.name.endsWith(".ts") && !TEST_PAT.test(e.name)) auto.push(full);
      }
    };
    walk(dir);
  }
  const tagged = [];
  for (const full of auto) {
    if (fs.readFileSync(full, "utf8").includes(PC4_MARKER)) tagged.push(full);
  }
  return { registered: READER_FILES.map(rel => path.join(repoRoot, CLIENT_APPLICATION, rel)), auto: tagged };
}

/** D-04: فحص جسم القراءة — العضوية والخاصية معًا. */
export function checkReadLikeCorpus(repoRoot) {
  const violations = [];
  const base = path.join(repoRoot, CLIENT_APPLICATION);
  const baselineSet = new Set(READ_LIKE_CORPUS_BASELINE);
  const liveReadLike = [];
  for (const full of listApplicationFiles(repoRoot)) {
    const rel = path.relative(base, full).split(path.sep).join("/");
    if (!readLikeCorpusInScope(rel)) continue;
    const content = fs.readFileSync(full, "utf8");
    if (!satisfiesReadLikeProperty(content)) continue; /* كاتب نصي — خارج الجسم */
    liveReadLike.push(rel);
    if (!baselineSet.has(rel)) {
      violations.push({
        rule: "read-like-corpus-growth",
        key: rel,
        hint: "ملف قراءة جديد خارج العائلات الخمس خارج الجسم المحروس (D-04/R10A-F-019): أضفه إلى READ_LIKE_CORPUS_BASELINE بتصنيف موثق في نفس الـPR، أو أخرجه من خاصية القراءة بتسمية صريحة",
      });
    }
  }
  for (const rel of READ_LIKE_CORPUS_BASELINE) {
    const full = path.join(base, rel);
    if (!fs.existsSync(full)) {
      violations.push({
        rule: "read-like-corpus-stale",
        key: rel,
        hint: "مفتاح أساس جسم القراءة غادر الشجرة (هاجر أو حُذف) — أزل السطر من READ_LIKE_CORPUS_BASELINE في نفس الـPR",
      });
      continue;
    }
    const content = fs.readFileSync(full, "utf8");
    if (!satisfiesReadLikeProperty(content)) {
      violations.push({
        rule: "read-like-corpus-property",
        key: rel,
        hint: "خرق خاصية القراءة داخل الجسم (D-04): الملف المسجل كقارئ صار نصّه يحمل نمط فعل كتابة (save/commit/delete/replace/clear بحرف كبير) — إما كتابة عرضية يجب إزالتها أو إعادة تصنيف موثقة في نفس الـPR",
      });
    }
  }
  return {
    violations,
    stats: { baseline: READ_LIKE_CORPUS_BASELINE.length, liveReadLike: liveReadLike.length },
  };
}

/** الفحص الكامل: يعيد الخروق والإحصاءات. */
export function checkApplicationReadWrite(repoRoot) {
  const { registered, auto } = enrolledReaderFiles(repoRoot);
  const violations = [];
  for (const full of registered) {
    const rel = path.relative(repoRoot, full).split(path.sep).join("/");
    if (!fs.existsSync(full)) {
      violations.push({ rule: "reader-file-stale", key: rel });
      continue;
    }
    const sf = ts.createSourceFile(full, fs.readFileSync(full, "utf8"), ts.ScriptTarget.Latest, true);
    for (const name of writeCallsIn(sf)) violations.push({ rule: "reader-writes", key: `${rel}: ${name}()` });
  }
  for (const full of auto) {
    const rel = path.relative(repoRoot, full).split(path.sep).join("/");
    const sf = ts.createSourceFile(full, fs.readFileSync(full, "utf8"), ts.ScriptTarget.Latest, true);
    for (const name of writeCallsIn(sf)) violations.push({ rule: "reader-writes", key: `${rel}: ${name}()` });
  }
  const corpus = checkReadLikeCorpus(repoRoot);
  violations.push(...corpus.violations);
  return {
    ok: violations.length === 0,
    violations,
    stats: {
      registered: registered.length,
      autoEnrolled: auto.length,
      writeCalls: violations.filter(v => v.rule === "reader-writes").length,
      readLikeCorpus: corpus.stats.liveReadLike,
      readLikeBaseline: corpus.stats.baseline,
    },
  };
}

function main() {
  const repoRoot = process.argv[2] ? path.resolve(process.argv[2]) : ROOT;
  if (!fs.existsSync(path.join(repoRoot, "package.json"))) {
    console.error("application-readwrite: USAGE: node scripts/check-application-readwrite.mjs [repoRoot]");
    process.exit(2);
  }
  const { ok, violations, stats } = checkApplicationReadWrite(repoRoot);
  if (!ok) {
    console.error(`application-readwrite: FAIL — ${violations.length} خرقًا:`);
    for (const v of violations) console.error(`  [${v.rule}] ${v.key}`);
    process.exit(1);
  }
  console.log(
    `application-readwrite: PASS — ${stats.registered} ملف قارئ مسجلًا + ${stats.autoEnrolled} موسوم PC-4؛ صفر استدعاءات كتابة (save/commit/delete/replace/clear بأول حرف كبير)؛ القارئ لا يكتب حتميًا في حدود المفردات الموثقة (R5/S3 — F-08)؛ جسم القراءة خارج العائلات الخمس ${stats.readLikeCorpus}/${stats.readLikeBaseline} ملفًا (راتشة عضوية+خاصية D-04 — R10A-F-019/OD-GUARD)`,
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
