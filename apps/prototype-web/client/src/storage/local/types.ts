/**
 * Local persistence contracts. Domain aggregates, persistence records, and view models stay separate.
 * Schedule records are local operational follow-up only; they do not create financial effects.
 */
/* M6.1 (المرحلة ٦ — جرد الحذف): أُزالت عائلات مانج المالية القديمة من هذا الملف؛ الباقي المخازن الثمانية المحفوظة (قرار D-7/IMPACT §3.3) ومساراتها فقط. */
import type { CommandReceipt } from "@micro-domain/shared/index.js";
import type { AskFigureRequest } from "@micro-domain/ask/index.js";

/* المجموعة ٥ (الاستمرارية): المخطط ٣٥ أضاف مخزني `form-drafts` و`local-security`
 * بمُنشئ محروس — لا حقول جديدة على أي سجل قائم ولا ترحيل بيانات؛ القديم يفتح
 * ويجد المخزنين الفارغين. كلا المخزنين مستثنى من لقطة التصدير عمدًا: المسودات
 * النصية دخول عابر لا حقيقة مالية، ورمز القفل سرٌّ محلي لا يغادر الجهاز أبدًا.
 * OPS-003 (عقد ٤١ / قرار D-037): المخطط ٣٦ يضيف مخازن المصروف المتكرر الثلاثة
 * (`recurring-expense-series/revisions/occurrences`) بالمُنشئ المحروس نفسه —
 * لا حقول جديدة على سجلات قائمة ولا ترحيل بيانات؛ القديم يفتح ويجدها فارغة.
 * FIN-002 (عقد ٤٢ / نمط D-037): المخطط ٣٧ يضيف مخزن `expense-budgets` واحدًا
 * لسجلات الميزانية المختارة (خطة لا حدثًا ماليًا) بالمُنشئ المحروس نفسه —
 * لا حقول جديدة على سجل قائم ولا ترحيل بيانات؛ القديم يفتح ويجده فارغًا.
 * FIN-001 (WS-178 — Wave 6 / نمط D-037): المخطط ٣٨ يضيف مخزن `received-loans`
 * واحدًا لسجلات القروض المستلمة (الحقيقة المالية في أحداثها داخل
 * financial-events) بالمُنشئ المحروس نفسه — لا حقول جديدة على سجل قائم
 * ولا ترحيل بيانات؛ القديم يفتح ويجده فارغًا.
 * S04 (DOC-013 / UNIT-025 P3.2 + العقد المشترك §5.1/§8 — نمط D-037): المخطط ٣٩ يضيف
 * مخزن `balance-observations` واحدًا لرصد أرصدة النقد (قياس الموجود بنطاقه
 * وقطعه ومعرفته — ليس حركة نقدية ولا افتتاحًا ولا تمويلًا) بالمُنشئ
 * المحروس نفسه — لا حقول جديدة على سجل قائم ولا ترحيل بيانات؛ القديم
 * يفتح ويجده فارغًا.
 * S05 (DOC-014 / UNIT-037 P3.2 + العقد المشترك §5.1/§8 — نمط D-037): المخطط ٤٠
 * يضيف مخزن `counterparties` واحدًا لهويات الأطراف المحفوظة اختياريًا (عميل/
 * مورد — تعريف بلا رصيد ولا حدث مالي؛ الأرصدة تقرأ من المصادر المرتبطة
 * بمعرف الطرف) بالمُنشئ المحروس نفسه — لا حقول جديدة على سجل قائم ولا
 * ترحيل بيانات؛ القديم يفتح ويجده فارغًا.
 * S12 (DOC-021 / UNIT-009 A3/P3 — أمر 2e645802): لا تغيير مخازن ولا فهارس
 * ولا ترحيل بيانات — زوج 33/40 يحمل تغيير السلك فقط: موعد التسليم قد يكون
 * مجهولًا صراحة (deliveryDate = null — «لم يُحدد بعد» بلا جدول زائف)، ومسؤولية
 * النقل قد تكون «none» (لا يوجد توصيل — بلا أي مبلغ). القراء القدامى يرفضون
 * الملف الجديد بصدق؛ كل الأزواج الموروثة تُقبل كما كانت. */
/* S14 (DOC-023 / UNIT-002 + العقد المشترك §7.1/§8/§14.1 — أمر ba2ce7b4 §5 —
 * نمط D-037): المخطط ٤١ يضيف مخزنين بمُنشئ محروس — `period-summaries` (ملخصات
 * الفترة التاريخية ذو نوع: أبعاد معرفة مستقلة وتغطية وownerDomain لصاحب
 * المعنى) و`command-receipts` (إيصالات الأوامر: استرداد نتيجة المعاملة المنسقة
 * متعددة المصادر) — لا حقول جديدة على سجل قائم ولا ترحيل بيانات؛ القاعدة
 * القديمة تفتح وتجدهما فارغين، وكل الأزواج الموروثة تُقبل كما كانت. */
/* M6.3 (المرحلة ٦ — جرد الحذف، قرار المالك D-7): الإصدار 43 يسقط مخازن
 * مانج المالية القديمة الـ34 فيزيائيًا (deleteObjectStore) ويُبقي الثمانية
 * المحفوظة (§3.3 + cost-estimates لأدواتي) — لا ترحيل بيانات (D-1). */
export const localSchemaVersion = 43;
export const localProfileId = "local-profile";
export const localPreferencesId = "local-preferences";
export const localExportFormat = "micro-prototype-local-export";
/* المجموعة ٥ (عقد النسخ الاحتياطي): النسخة ٢٧ أضافت حقول تكامل اختيارية
 * (بصمة sha256 + عدادات مضمّنة + إصدار التطبيق)؛ ملفات ٢٦ وأقدم تُقبل كما هي
 * بلا بصمة، والزوجان القديمان كلها تبقى في قائمة الاستيراد المسموحة.
 * OPS-003 (عقد ٤١ / قرار D-037): النسخة ٢٨ تضيف عائلات المصروف المتكرر الثلاث
 * إلى لقطة التصدير وعداداتها؛ ملف ٢٧/٣٥ يبقى زوجًا موروثًا مقبولًا في الاستيراد
 * بلا اختراع سجلات — الغياب يعني قوائم فارغة.
 * FIN-002 (عقد ٤٢): النسخة ٢٩ تضيف عائلة الميزانيات إلى لقطة التصدير وعداداتها؛
 * ملف ٢٨/٣٦ يبقى زوجًا موروثًا مقبولًا في الاستيراد بلا اختراع ميزانيات —
 * الغياب يعني قائمة فارغة.
 * FIN-001 (WS-178 — Wave 6): النسخة ٣٠ تضيف عائلة القروض المستلمة إلى لقطة
 * التصدير وعداداتها؛ ملف ٢٩/٣٧ يبقى زوجًا موروثًا مقبولًا في الاستيراد بلا
 * اختراع قروض مستلمة — الغياب يعني قائمة فارغة بلا اختراع تاريخ.
 * S04 (DOC-013 / UNIT-025): النسخة ٣١ تضيف عائلة رصد أرصدة النقد إلى لقطة
 * التصدير وعداداتها — القياس بيانات حقيقية تُنقل مع اللقطة (نطاقها وقطعها
 * ومعرفتها محفوظة) ولا تُعاد تسويته عند الاستعادة؛ ملف ٣٠/٣٨ يبقى زوجًا
 * موروثًا مقبولًا في الاستيراد — الغياب يعني قائمة فارغة بلا اختراع قياس.
 * S05 (DOC-014 / UNIT-037): النسخة ٣٢ تضيف عائلة الأطراف المحفوظة إلى لقطة
 * التصدير وعداداتها — هوية الطرف (معرّفه الثابت وتسميته الحالية وهاتفه
 * وملاحظته وحالة أرشفته) بيانات حقيقية تُنقل مع اللقطة بلا دمج ولا
 * اختراع أطراف؛ ملف ٣١/٣٩ يبقى زوجًا موروثًا مقبولًا في الاستيراد —
 * الغياب يعني قائمة فارغة بلا اختراع هوية.
 * S12 (DOC-021 / UNIT-009 — أمر 2e645802 §8): النسخة ٣٣ تغيّر شكل سجل الطلب
 * على السلك: موعد التسليم قد يكون null (مجهول صراحة — «لم يُحدد بعد» لاحتفاظ
 * جواز J002-DEC02 بلا جدول زائف ولا تاريخ صوري)، ومسؤولية النقل قد تكون
 * «none» (لا يوجد توصيل — اختيار صريح مختلف عن عدم التسجيل). لا عائلات
 * جديدة ولا حقول مضافة — القديم كله يُقرأ كما كان؛ ملف ٣٢/٤٠ يبقى زوجًا
 * موروثًا مقبولًا في الاستيراد، وملف ٣٣/٤٠ يرفضه القارئ الأقدم بصدق. */
/* S14 (DOC-023 / UNIT-002 — أمر ba2ce7b4 §5): النسخة ٣٤ تضيف عائلتي ملخصات
 * الفترة وإيصالات الأوامر إلى لقطة التصدير وعداداتها — الملخص تاريخ حقيقي
 * بأبعاده وتغطيته ومعرفته يُنقل كما هو، والإيصال دليل استرداد لا يعيد تنفيذ
 * أثرًا عند الاستعادة (فحص الجيل الحي يسبق استرداد النتيجة)؛ ملف ٣٣/٤٠ يبقى
 * زوجًا موروثًا مقبولًا في الاستيراد — الغياب يعني قائمة فارغة بلا اختراع
 * ملخص ولا إيصال. */
/* M6.1 (المرحلة ٦ — قرار S6/D-11): النسخة ٣٥ مظروف ما بعد حذف إدارة مانج
 * القديمة — يحمل العائلات الخمس الباقية فقط، ويرفض كل نسخة أقدم صراحةً
 * (لا زوج موروث ولا ترحيل بيانات). */
export const localExportVersion = 35;
export const localSecurityId = "local-security";
/* المجموعة ٥ (التحصين الكامل — حدود المسودة): نوعان جديدان يدخلان الحد نفسه —
 * مسودة محرر الحدث المالي (مهاجرة من مفتاح localStorage القديم لكل نوع) ومسودة
 * الإعداد (مهاجرة من مفتاحها القديم). كلاهما عابر بلا أثر مالي كما إخوتهما.
 * S09 (UNIT-007/008 — أمر ad133bae القسم ٢): نوعان جديدان لسطحي المرحلة —
 * مسودة نموذج محرر المسودة (raw النص والكمية غير الصالحة قبل أي التزام) ومسودة
 * نموذج محرر التكلفة (مدخلات التكلفة قبل حفظ النسخة). كلاهما عابر بلا أثر مالي،
 * خارج التصدير كما كل العائلة، وقراءته لا تنشئ مسودة طلب ولا نسخة تكلفة. */
export type FormDraftKind =
  | "asset"
  | "loan"
  | "supplier_purchase"
  | "direct_sale"
  | "inventory_movement"
  | "finance_event"
  | "setup"
  | "order_draft"
  | "order_cost"
  /* S14 (DOC-023 / UNIT-002 — أمر ba2ce7b4 §5): مسودة رحلة استكمال الحسابات
   * — عابرة بلا أثر مالي كبقية العائلة (خارج التصدير)، ومحفوظة بجيلها
   * الحي فلا تُستأنف فوق بيانات استُبدلت (SDF-029/050). */
  | "account_completion";
export type FormDraftEnvelope = {
  /** `${formKind}:${scopeId ?? "new"}` — مسودة واحدة لكل شاشة لكل نطاق. */
  id: string;
  formKind: FormDraftKind;
  scopeId: string | null;
  /** إصدار شكل القيم لكل نوع — تغيّره يعني تجاهل المسودة القديمة بلا انفجار. */
  valuesVersion: number;
  /* S02-A (SH-03 — عقد ٠٤٤/§16): جيل البيانات المحلي الذي حُفظت ضده المسودة —
   * الغياب (سجلات ما قبل S02) يعامل كالجيل ٠ فتبقى مسودات المالك الحالية
   * قابلة للاستئناف حتى أول استبدال حقيقي. أي استبدال يصك جيلًا أعلى فتصير
   * المسودة من جيل قديم: لا تُعرض للاستئناف فوق بيانات لم تُنشأ لها (سياج
   * النافذة الثانية — SDF-050). */
  generation?: number;
  values: unknown;
  createdAt: string;
  updatedAt: string;
};
/* الملحق §10.2-7-2 (قرار المالك 2026-11-22 — DOC-041/WS-251): سجل اسأل Micro
 * المحلي النصي — نص فقط (لا صوت خام في أي مكان)، عابر خارج اللقطة والتصدير
 * كمسودات النماذج (نمط form-drafts)، يُقلَّم إلى ٢١ يومًا عند كل قراءة
 * وحفظ داخل المهايئين، محلي الجهاز ولا يُرسل إلى الخادم أبدًا. */
/** جزء من جواب محفوظ (أمر «شاشة اسأل مايكرو» 31/12/2026 — DOC-079/WS-277، ح7):
 * جواب سؤال واحد من أجزاء الجواب بصيغة عرضه، لعرضه مع وقته وإخفاء مبالغه. */
export type AskHistoryAnswerPart = {
  questionId: number;
  text: string;
  notes: string[];
  buttons: string[];
};
export type AskHistoryEntry = {
  id: string;
  /** لحظة السؤال بالميلي ثانية — أساس تقليم الـ٢١ يومًا. */
  askedAt: number;
  question: string;
  answer: string;
  /** الحساب صاحب المحادثة (بريده كما في علامة آخر حساب داخل) — حقل اختياري
   * أمر الشاشة ح7: حساب ثانٍ على الهاتف نفسه لا يرى محادثات الأول؛ والقديم
   * بلا حساب لا يُعرض لأحد. */
  account?: string;
  /** أجزاء الجواب (ح7): لإخفاء المبالغ وعرض القديم مع وقته. */
  answers?: AskHistoryAnswerPart[];
  /** طلبات أرقام الجواب (ح7): لمعرفة ما أُجيب منه. */
  requests?: AskFigureRequest[];
};
export type LocalSecurityRecord = {
  id: typeof localSecurityId;
  /** بصمة الرمز بترميز سداسي عشري — الرمز نفسه لا يُخزن أبدًا. */
  pinHash: string;
  /** ملح عشوائي مُولَّد مرة عند التفعيل (سلسلة سداسية عشرية). */
  salt: string;
  /** المجموعة ٦ (تدقيق A1 — SP-02): خوارزمية البصمة — غيابها = السجل القديم
   * (sha256 مفردة) ويُرقّى تلقائيًا إلى المشتق البطيء بعد أول فتح ناجح. */
  hashAlgo?: "pbkdf2";
  /** دقائق الخمول قبل القفل التلقائي؛ null = القفل اليدوي فقط. */
  autoLockMinutes: number | null;
  /** آخر لحظة نشاط معلنة — أساس اكتشاف الخمول عبر إخفاء/ظهور التطبيق. */
  lastActiveAt: string | null;
  /** محاولات فتح فاشلة متتالية — تصفّر عند النجاح؛ عدّاد فقط بلا قفل دائم. */
  failedAttempts: number;
  /** المجموعة ٦ (تدقيق A1 — SP-04): لحظة آخر محاولة فاشلة — أساس وقفة
   * المحاولات المُنفَّذة؛ null = لا محاولات فاشلة حديثة. */
  lastFailedAt?: string | null;
  createdAt: string;
  updatedAt: string;
};

/* S02-A (SH-02/SH-03 — عقد ٠٤٤ §16 والسجل المشترك §14): سجلات حماية الاستبدال
 * الدائمة — تعيش في قاعدة بيانات IndexedDB **منفصلة** (micro-prototype-restore)
 * خارج قاعدة البيانات التي يستبدلها الاسترداد حرفيًا كما يفرض العقد («نسخة
 * رجوع دائمة قابلة للوصول خارج قاعدة البيانات التي ستستبدل»)، فلا يمسها
 * مخزن لقطة ولا يمكن للاستبدال إتلافها؛ ولا تُصدَّر أبدًا فلا يعيدها ملف
 * قديم (الجيل محلي لا يصدر). المفتاح المحروس (كان ٣٨/٣٠ حينها؛ اليوم ٤٠/٣٣ — تصحيح مؤرخ 2026-11-01 DOC-021/S12) لا يتغير: هذه قاعدة
 * مستقلة بإصدارها الخاص ١ لا علاقة له بمخطط التصدير. */
export type RestoreRollbackRecord = {
  id: "rollback-active" | "rollback-pending";
  /** ملف نسخة مُتحقق منه دورة كاملة للبيانات قبل الاستبدال — ليس قيمة في
   * الذاكرة ولا رابط تنزيل؛ يصمد للإغلاق وإعادة التحميل والانهيار. */
  file: LocalExportFile;
  /** مسودات النماذج العابرة الموجودة قبل الاستبدال — تُعزل مع اللقطة
   * القديمة وتُسترد معها (عقد ٠٤٤ B6)؛ تبقى مميزة عن مسودات الأعمال
   * المحفوظة داخل الملف نفسه. */
  drafts: readonly FormDraftEnvelope[];
  /** بصمة الحالة المحمية وقت إنشاء السجل (كنونية — snapshotCanonicalization). */
  snapshotDigest: string;
  /** الجيل الذي كانت عليه البيانات عند إنشاء النسخة. */
  generation: number;
  createdAt: string;
};
export type ReplacementCommandType = "restore" | "reset" | "guided-opening" | "rollback-restore";
/** نية استبدال قائمة لم يُحسم مآلها — تُكتب قبل أي كتابة مدمرة، ويُحسم
 * مآلها عند أول قراءة تالية بمقارنة بصمة الحالة الحية بالبصمتين (SDF-051)؛
 * وجودها يمنع بدء نية استبدال أخرى حتى الحسم (سياج النية الواحدة). */
export type ReplacementIntentRecord = {
  id: "replacement-marker";
  commandId: string;
  commandType: ReplacementCommandType;
  fromGeneration: number;
  toGeneration: number;
  /** بصمة الحالة قبل الاستبدال وبعده — تطابق القراءة الحية مع الأولى =
   * القديم كامل، مع الثانية = الجديد كامل، ولا هذا ولا ذاك = مآل غير
   * محسوم يمنع نية جديدة حتى الحسم. */
  beforeDigest: string;
  afterDigest: string;
  /** بصمة حمولة الأمر المُقدَّمة — ربط التأكيد بالملف المُراجَع نفسه. */
  payloadDigest: string;
  /** ملخص نتيجة الأمر مسلسلًا — يُحفظ مع النية كي يكمل الحسمُ إيصالَ الأمر
   * المنهار بعد التزامه دون فقد نتيجته الأصلية (SDF-037/051). */
  summaryJson: string;
  startedAt: string;
};
/** إيصال آخر استبدال ملتزم — نتيجة الأمر الأصلية تُعاد حرفيًا عند إعادة
 * نفس المفتاح والحمولة بلا أثر ثانٍ (SDF-037)؛ لا يُحذف بمحاولة فاشلة
 * ولا بنية لاحقة — يستبدله فقط التزام ناجح أحدث. */
export type ReplacementReceiptRecord = {
  id: "replacement-receipt";
  commandId: string;
  commandType: ReplacementCommandType;
  payloadDigest: string;
  /** ملخص نتيجة الأمر الأصلي مسلسل (يملؤه صاحب العقد في طبقة التطبيق) —
   * التخزين يحفظه كسلسلة معتمة بلا تفسير؛ ليس حدثًا ماليًا أبدًا. */
  summaryJson: string;
  /** الجيل الذي صُكّ مع الالتزام (toGeneration). */
  generation: number;
  committedAt: string;
};
export type DataGenerationRecord = {
  id: "data-generation";
  /** جيل البيانات المحلي — يبدأ صفرًا ويرتفع واحدًا مع كل استبدال ملتزم
   * داخل حد الكتابة نفسه؛ محلي لا يُصدَّر ولا يستعيده ملف قديم. */
  generation: number;
  updatedAt: string;
};
export type RestoreProtectionState = {
  generation: number;
  intent: ReplacementIntentRecord | null;
  receipt: ReplacementReceiptRecord | null;
  activeRollback: RestoreRollbackRecord | null;
  pendingRollback: RestoreRollbackRecord | null;
};
/** سياج الاستبدال داخل حد الكتابة — البصمة المرجوة تُقارن داخل معاملة
 * الاستبدال نفسها بعد قراءة كل المخازن وقبل أي مسح (ضمان مخزني لا طبقة
 * واجهة)، والقائمة الاختيارية تعيد مسودات النماذج المعزولة مع اللقطة
 * القديمة في الحد نفسه (مسار استرجاع النسخة السابقة وحده يمررها).
 * digestOf تُمرَّر من صاحب البروتوكول (شظية النقل الكسولة) كي لا يدخل
 * جهاز البصمة الكنونية كومة إقلاع المحوّل — السياج يعمل داخل المعاملة
 * فلا يصلح استيراد كسول هناك. */
export type ReplacementGuard = {
  expectedSnapshotDigest: string;
  digestOf: (snapshot: LocalStoreSnapshot) => string;
  restoreFormDrafts?: readonly FormDraftEnvelope[];
};
export type LocalExportIntegrity = {
  algorithm: "sha256";
  /** بصمة sha256 للنص القانوني لـ data (JSON.stringify بلا فراغات). */
  digest: string;
};
export type LocalExportCounts = {
  /* R10-B2/RC-1 (R10A-F-009): عائلات مال المالك الأربع داخل العدادات
   * الصارمة — مفاتيح إضافية داخل المفتاح counts نفسه والإصدار يبقى ٣٠
   * (الأزواج الموروثة بلا كتل عدادات لا يمسها التغيير؛ السجل الكنوني:
   * application/transfers/transferArrayFamilyRoles.ts). */
  /* S14 (DOC-023 / UNIT-002): عائلتا المنسق داخل العدادات الصارمة. */
  costEstimates: number;
  commandReceipts: number;
};
/* المجموعة ١: هوية المالك المحلية — سجل واحد بلا علاقات جديدة. */
export const localOwnerProfileId = "local-owner-profile";
export type OwnerProfile = {
  id: typeof localOwnerProfileId;
  /** معرّف مالك محلي ثابت — يولَّد مرة عند أول إنشاء ولا يتغير بالتعديل. */
  ownerId: string;
  displayName: string | null;
  /** اختياري تمامًا؛ يبقى فارغًا حتى يكتبه المالك. */
  email: string | null;
  /** حقل مستقبلي محجوز — null دائمًا في هذه المرحلة (لا مزود خارجي). */
  provider: null;
  /** حقل مستقبلي محجوز — null دائمًا في هذه المرحلة (لا حساب خارجي). */
  externalAccountId: null;
  createdAt: string;
  updatedAt: string;
};

import type { PlanningCalculationFields } from "./planningCalculationTypes";
import type { CostEstimateKnowledge, DraftCostMaterial, DraftCostTime } from "./costItemTypes";

export type ActivityProfile = {
  id: typeof localProfileId;
  activityName: string;
  currency: "JOD";
  activityType: "custom_craft";
  createdAt: string;
  updatedAt: string;
};
/* S03 (UNIT-039 B2/عقد §17): نتيجة حد تعديل الاسم — اتحاد مميّز صادق:
 * renamed ⟹ الملف المُعاد هو المسمّى الجديد (موجود دائمًا)، وconflict ⟹
 * الملف الحالي كما هو (أو null إن غاب الملف) بلا أي كتابة. */
export type ProfileRenameCommitOutcome =
  { profile: ActivityProfile; outcome: "renamed" } | { profile: ActivityProfile | null; outcome: "conflict" };
export type OperatingWorkMode = "material_focused" | "time_focused" | "mixed";
export type LocalPreferences = {
  id: typeof localPreferencesId;
  theme: "light" | "dark" | "system";
  dailyScheduleCapacityMinutes: number | null;
  workMode: OperatingWorkMode | null;
  actualTimeTrackingEnabled: boolean;
  /** آخر إخفاء لبطاقة التثبيت؛ تُظهر البطاقة مجددًا بعد نافذة الثلاثين يومًا. ليست بيانات مالية. */
  installBannerDismissedAt: string | null;
  /** آخر تصدير مُتحقق منه — أساس تذكير النسخ الاحتياطي (P-01 طبقة ١). ليست بيانات مالية. */
  lastVerifiedExportAt?: string | null;
  /* O-001: تذكير النسخة الدوري اختياري — غيابه يعني «مفعّل» (السلوك القائم).
   * إطفاؤه يخفي سطر التذكير من الشاشة الرئيسية فقط؛ لا يمس التصدير ولا بياناته. */
  backupReminderEnabled?: boolean;
  /* SET-003 (قرار المالك ٢٠٢٦-٠٩-١٦): القدرات المتوقفة عن الإدخال — الإيقاف
   * يخفي مداخل الإنشاء اليومية فقط؛ السجلات والديون والالتزامات القائمة تبقى
   * ظاهرة قابلة للتدقيق في دفاترها، والمحذوف أبدًا. غياب الحقل = الكل مفعّل. */
  /* M6.2 (المرحلة ٦ — تقليص القدرات): حقل disabledCapabilities تقاعد من
   * الشكل المعلن (لا قارئ ولا كاتب بعد حذف مسارات القدرات)؛ المفتاح
   * الفيزيائي في السجلات القديمة يُنقل حرفيًا ببوابة الدمج ولا يُقرأ. */
  /* Stage 2 — OPS-002: حدود تنبيه انخفاض المخزون لكل مادة (بالملي بوحدة المادة
   * نفسها) — سياسة تنبيه للقراءة فقط لا معنى ماليًا ولا تدخل التكلفة. الغياب أو
   * الفراغ = لا سياسة معلنة = لا تنبيه أبدًا؛ لا يُخترع حد افتراضيًا ولا يُفترض
   * طلب مستقبلي. حقل اختياري ينتقل مع السجل كما disabledCapabilities. */
  lowStockThresholdsMilli?: Record<string, number> | null;
  /* S03 (UNIT-038 P3.2/UNIT-001 P3.2 — عقد §5.1/§15.1): تفضيل ما يقدمه المشروع
   * — منتجات/خدمات/كلاهما، اختيار صريح من المصدر الواحد (038) يستخدمه سؤال
   * البداية في 001 ومحرر الإعدادات. الغياب أو null = محايد: لا يُفترض منتجات
   * ولا يخفي خدمات. مستقل تمامًا عن workMode (طريقة مواد/وقت) ولا يُعاد تفسيره
   * أبدًا، ولا يعيد تصنيف أي سجل تاريخي. حقل اختياري داخل السجل القائم ينتقل
   * معه في اللقطة (بخلاف جيل البيانات المحلي المستثنى صراحة). */
  offeringPreference?: "products" | "services" | "both" | null;
  /* د6 (أمر المالك 27/12/2026 — المرحلة 3 المالية، عبر DOC-055): إخفاء
   * المبالغ — مفتاح واحد على الجهاز يسري على كل شاشات المشروع ولا يشمل
   * أسعار السوق ولا حقول الإدخال. عرضي محض لا يحمل أي معنى مالي: يُلجأ
   * إليه عند العرض فقط (lib/moneyVisibility) ولا يغيّر أي رقم في أي سجل.
   * الغياب = الإظهار (السلوك القائم). */
  hideAmounts?: boolean;
  updatedAt: string;
};
/* S03 revalidation (00-S03-REVALIDATION-S04-EXECUTION-PROMPT-2026-10-28 §A2):
 * الحقول القابلة للتحقيق فقط — الهوية وطابع التحديث يملكهما حد الكتابة
 * (commitPreferencesUpdate). */
export type LocalPreferencesPatch = Partial<Omit<LocalPreferences, "id" | "updatedAt">>;
/* S03 revalidation: نتيجة حد كتابة التفضيلات — اتحاد مميّز صادق (نمط
 * ProfileRenameCommitOutcome): updated/created ⟹ السجل المكتوب حاضرًا
 * دائمًا، وconflict ⟹ السجل الحي كما هو (أو null إن غاب) بلا أي كتابة —
 * الغياب عند توقع نسخة قائمة تعارض لا إنشاء. */
export type PreferencesCommitOutcome =
  | { outcome: "updated"; preferences: LocalPreferences }
  | { outcome: "created"; preferences: LocalPreferences }
  | { outcome: "conflict"; live: LocalPreferences | null };
/* S10 (أمر b56967d8): بنود التكلفة المشتركة صارت في ملفها الورقي
 * costItemTypes.ts لكسر دورة الأنواع مع أنواع حساب T01 — بيتها القانوني
 * يعاد تصديره هنا فلا يتغير أي مستهلك. */
export type { DraftCostMaterial, DraftCostTime } from "./costItemTypes";

/* تقدير تكلفة مستقل (PA-006 ومبدأ «أدواتي»): حساب تفكير قبل الالتزام — لا يُنشئ
 * أي حدث مالي ولا حركة مخزون ولا طلبًا. يُحفظ للمراجعة اللاحقة فقط ويوسم دائمًا «تقديري». */
export type { CostEstimateKnowledge } from "./costItemTypes";
export type CostEstimate = {
  id: string;
  title: string;
  currency: "JOD";
  /* مدخلات الحاسبة نفسها: مواد ووقت وبنود اختيارية وكمية وهامش حماية. */
  materialItems: readonly DraftCostMaterial[];
  time: DraftCostTime | null;
  packagingMinor: number;
  deliveryMinor: number;
  wasteMinor: number;
  safetyBufferMinor: number;
  quantity: number;
  /* ملخص نتيجة الحساب لحظة الحفظ — يُعاد حسابه عند الفتح للتأكد من الثبات. */
  plannedCostMinor: number;
  unitCostMinor: number;
  priceFloorMinor: number;
  knowledgeState: CostEstimateKnowledge;
  note: string | null;
  createdAt: string;
  updatedAt: string;
  /* S10 (UNIT-032/SH-14 — أمر b56967d8): حساب T01 المحفوظ داخل الحاسبة —
   * حقل اختياري متوافق رجعيًا (نمط S06/S09): غيابه/null = تقدير قديم
   * بنموذج ما قبل S10 يفتح في الحاسبة بنطاقه الأصلي دون إعادة تفسير،
   * ووجوده = حساب تخطيط T01 مصدره مدخلات التخطيط (المجموعات/الأسعار/
   * الإضافات) ونتيجته التاريخية لحظة الحفظ. الحقول القديمة أعلاه تبقى
   * الإسقاط المسطح المشتق بالنواة الواحدة عند حفظ حساب تخطيط جديد فلا
   * ينكسر أي قارئ قائم. لا يخزن الحساب أي أثر بيع/مصروف/طلب/مخزون. */
  planning?: PlanningCalculationFields | null;
  /* S10 (UNIT-032): مفتاح نية الحفظ — نفس الأمر (الضغط المتكرر/إعادة
   * المحاولة) لا ينشئ حسابًا ثانيًا (نمط createdOperationKey في الكتالوج
   * S09). غيابه = سجل قديم قبل S10. */
  createdOperationKey?: string | null;
  /* ق7 (أمر المالك 27/12/2026 — المرحلة 3 المالية): علامة وحدة المال في
   * هذا السجل. 1000 = الفلس (كل حقول *Minor هنا أدناه تُخزن ×1000 كباقي
   * التطبيق). غيابها = سجل قديم بالقرش (×100) يُقرأ مضروباً بـ10 مرة
   * واحدة عند القراءة في طبقة الخدمة (بلا إعادة كتابة للمخزن ولا ترحيل)
   * — فتقدير قديم بسعر 12.50 يفتح 12.500 ونتيجته كما كانت، والاستيراد
   * القديم يعطي النتيجة نفسها. حقل اختياري متوافق رجعيًا نمط planning
   * أعلاه. */
  moneyScale?: 1000;
};

export type LocalStoreSnapshot = {
  profile: ActivityProfile | null;
  ownerProfile?: OwnerProfile | null;
  preferences: LocalPreferences | null;
  costEstimates?: readonly CostEstimate[];
  /* S14 (DOC-023 / UNIT-002 + العقد المشترك §7.1/§14.1): ملخصات الفترة —
   * سجلات تاريخية ذو نوع بأبعاد معرفة مستقلة وتغطية يملك معناها صاحبها؛
   * لا دفتر 002 موازٍ ولا عملية وهمية بتاريخ اليوم. والإيصالات — دليل
   * استرداد نتيجة المعاملة المنسقة؛ الاستعادة لا تعيد تنفيذ أثر مالي.
   * الغياب في التصدير القديم = قائمة فارغة بلا اختراع. */
  commandReceipts?: readonly CommandReceipt[];
};
export type LocalExportFile = {
  format: typeof localExportFormat;
  version: typeof localExportVersion;
  schemaVersion: typeof localSchemaVersion;
  exportedAt: string;
  data: LocalStoreSnapshot;
  /* المجموعة ٥: تكامل الملف — اختيارية كلها فتبقى ملفات ٢٦ وأقدم صالحة؛
   * البصمة تُتحقق عند وجودها وغيابها يعني ملفًا قديمًا يُعامل كالسابق. */
  integrity?: LocalExportIntegrity;
  counts?: LocalExportCounts;
  appVersion?: string;
};
export type StorageFailureCode =
  | "storage_unavailable"
  | "storage_error"
  | "storage_upgrade_failed"
  | "storage_blocked"
  | "storage_stale"
  /* S02-A (SH-03): سياج الاستبدال داخل حد الكتابة — الحالة الحية داخل معاملة
   * الاستبدال خالفت البصمة المرجوة (كاتب آخر سبق المعاملة) فأُحبطت المعاملة
   * بلا أي كتابة؛ ليس قدم إصدار (storage_stale) بل تعارض سياق الاستبدال. */
  | "replacement_context_stale"
  /* S02-A (SH-02): نية استبدال قائمة لم تُحسم بعد — لا تبدأ نية ثانية فوقها
   * (سياج النية الواحدة داخل معاملة البدء نفسها؛ سباق نوافذ لا يعبر أبدًا). */
  | "replacement_intent_busy";
export type StorageFailure = { ok: false; code: StorageFailureCode; message: string };
type StorageSuccess<T> = { ok: true; value: T };
export type StorageResult<T> = StorageSuccess<T> | StorageFailure;

/* رقعة إغلاق المجموعة ٢ (مراجعة مستقلة): تصنيف فشل التخزين لزوج خدمات
 * التطبيق — تعارض القراءة-التعديل-الكتابة يصل المستدعي كودًا مطبوعًا
 * storage_stale (أعد الفتح ثم أعد المحاولة) والفشل التخزيني الحقيقي يظل
 * storage_error؛ الرسالة تبقى نص المتجر الصادق. يُعرَّف هنا بجوار مفردة
 * الأكواد نفسها فلا تُكرر حرفية الكود في خدمات الشاشات. */
export const storageFailureCode = (code: StorageFailureCode): "storage_error" | "storage_stale" =>
  code === "storage_stale" ? "storage_stale" : "storage_error";

export interface PrototypeLocalStore {
  getProfile(): Promise<StorageResult<ActivityProfile | null>>;
  saveProfile(profile: ActivityProfile): Promise<StorageResult<ActivityProfile>>;
  /* U001-IR-002 (مراجعة مستقلة 2026-10-18): إنشاء ملف الهوية كتابةً أولى فقط
   * ذرّيًا عند حد الكتابة — القراءة والكتابة في معاملة واحدة (IndexedDB) أو
   * خطوة متزامنة واحدة (الذاكرة)؛ وجوده سلفًا إعادة استخدام بلا كتابة فوقه
   * (نفس عقد commitScheduleCreate) فلا يطمس استدعاءان متزامنان أول هوية
   * منشأة (الخدمة تُحوِّل reused إلى created:false الصادق). */
  commitProfileCreate(
    profile: ActivityProfile,
  ): Promise<StorageResult<{ profile: ActivityProfile; reused: boolean }>>;
  /* S03 (UNIT-039 B2/عقد §17 «نافذتان تعدلان المصدر»): تعديل اسم الهوية
   * القائمة كتابة محروسة عند حد الكتابة — فحص حي للنسخة داخل المعاملة نفسها
   * (CAS على updatedAt المخزن مقابل المتوقع): تطابقت النسخة تُكتب التسمية
   * الجديدة بنفس المعرف وcreatedAt، واختلفت (أو غاب الملف) تُعاد الحالة
   * الحالية كتعارض صادق بلا كتابة — لا lost update ولا سحق للاسم الأحدث،
   * ولا إنشاء ملف من مسار التعديل أبدًا. النتيجة مميّزة النوع: renamed
   * ⟹ الملف المُعاد موجود دائمًا، وconflict ⟹ قد يغيب (null). */
  commitProfileRename(
    profile: ActivityProfile,
    expectedUpdatedAt: string,
  ): Promise<StorageResult<ProfileRenameCommitOutcome>>;
  /** ملف المالك (المجموعة ١): هوية محلية مستقلة — سجل واحد بمعرّف ثابت. */
  getOwnerProfile(): Promise<StorageResult<OwnerProfile | null>>;
  saveOwnerProfile(profile: OwnerProfile): Promise<StorageResult<OwnerProfile>>;
  getPreferences(): Promise<StorageResult<LocalPreferences | null>>;
  savePreferences(preferences: LocalPreferences): Promise<StorageResult<LocalPreferences>>;
  /* S03 revalidation (00-S03-REVALIDATION-S04-EXECUTION-PROMPT-2026-10-28 §A2):
   * كتابة التفضيلات المحروسة عند حد الكتابة — القراءة والدمج والكتابة
   * معًا (معاملة IndexedDB واحدة / خطوة متزامنة واحدة في الذاكرة)، فالرقعة
   * تُطبَّق فوق السجل الحي داخل الحد لا فوق لقطة المتصل: كاتبان متزامنان
   * على حقول مختلفة لا يفقد أحدهما تحديثه أبدًا (العيب المُثبت في بوابة
   * read-merge-full-write المتقاعدة كمصدر حقيقة). expectedUpdatedAt=null
   * لا توقع نسخة (مساركتّاب الحقول)؛ وقيمة نصية فحص CAS حي: الغياب أو
   * اختلاف الطابع تعارض صادق بلا كتابة (نمط commitProfileRename). */
  commitPreferencesUpdate(
    patch: LocalPreferencesPatch,
    expectedUpdatedAt: string | null,
    timestamp: string,
  ): Promise<StorageResult<PreferencesCommitOutcome>>;
  listCostEstimates(): Promise<StorageResult<readonly CostEstimate[]>>;
  getCostEstimate(id: string): Promise<StorageResult<CostEstimate | null>>;
  saveCostEstimate(estimate: CostEstimate): Promise<StorageResult<CostEstimate>>;
  /* S10-MR-001 (أمر S11 — القسم ٥): التزام إنشاء حساب التخطيط المحروس
   * بمفتاح النية — البحث بالمفتاح والقرار والكتابة داخل حد كتابة واحد
   * (معاملة readwrite واحدة على مخزن التقديرات في IndexedDB، وخطوة
   * متزامنة واحدة في الذاكرة) عبر نواة القرار المشتركة
   * decideCostEstimateCreate: نداءان متزامنان بمفتاح النية نفسه لا
   * ينشئان حسابين — الأول يُكتب والثاني يعيد المحفوظ نفسه (reused)،
   * ومدخلات مختلفة بمفتاح مقيم تُرفض بـ storage_stale بلا أي كتابة. */
  commitCostEstimateCreate(
    estimate: CostEstimate,
  ): Promise<StorageResult<{ estimate: CostEstimate; reused: boolean }>>;
  /** حذف تقدير حر: أداة تفكير لا سجل مالي — يحذف بلا أثر على أي رصيد. */
  deleteCostEstimate(id: string): Promise<StorageResult<null>>;
  readSnapshot(): Promise<StorageResult<LocalStoreSnapshot>>;
  /* S02-A (SH-03 — عقد ٠٤٤ §16.5): الاستبدال حد واحد يشمل مخازن اللقطة كلها
   * **ومسح مسودات النماذج العابرة في المعاملة نفسها** (كانت تُمسك خارج الحد
   * فتبقى فوق بيانات استُبدلت)؛ والسياج الاختياري يقارن بصمة الحالة الحية
   * داخل المعاملة قبل أي مسح فلا يستبدل كاتب آخر سبقه أبدًا (ضمان مخزني).
   * قائمة الاسترداد الاختيارية تعيد مسودات معزولة مع اللقطة في الحد نفسه
   * (مسار استرجاع النسخة السابقة وحده). */
  replaceSnapshot(
    snapshot: LocalStoreSnapshot,
    guard?: ReplacementGuard,
  ): Promise<StorageResult<LocalStoreSnapshot>>;
  /* المجموعة ٥ (عقد المسودة النصية): مسودات النماذج الطويلة — مخزن مستقل خارج
   * اللقطة؛ لا حدث مالي ولا مخزون ولا تغيير رصيد يحدث عبر هذه المسارات أبدًا.
   * الاستعادة عرضٌ صريح يقبله المستخدم؛ التعارض مع سجل نهائي يرفض التطبيق الصامت. */
  getFormDraft(id: string): Promise<StorageResult<FormDraftEnvelope | null>>;
  saveFormDraft(draft: FormDraftEnvelope): Promise<StorageResult<FormDraftEnvelope>>;
  deleteFormDraft(id: string): Promise<StorageResult<null>>;
  /* المجموعة ٥ (التحصين الكامل): تعداد المسودات العابرة ومسحها الذرّي —
   * للسياسة المعلنة في إعادة التعيين ولملاحظة الاستيراد الصادقة؛ المخزن
   * نفسه يبقى خارج اللقطة والتصدير كما كان. */
  listFormDrafts(): Promise<StorageResult<readonly FormDraftEnvelope[]>>;
  clearFormDrafts(): Promise<StorageResult<null>>;
  /* الملحق §10.2-7-2 (قرار المالك 2026-11-22 — DOC-041/WS-251): سجل اسأل
   * المحلي النصي عند حد التخزين — القراءة والحفظ يقلمان معًا إلى ٢١ يومًا
   * وحد العناصر داخل المهايئ نفسه (اللحظة تُمرَّر صريحة؛ لا ساعة محيطية في
   * طبقة التخزين)؛ المخزن خارج اللقطة والتصدير كما المسودات، ولا يغادر
   * الجهاز أبدًا. الحفظ بفعل save* المفردات المحروسة (القارئ لا يكتب — R5). */
  listAskHistory(now: number, account?: string): Promise<StorageResult<readonly AskHistoryEntry[]>>;
  saveAskHistoryEntry(entry: AskHistoryEntry, now: number): Promise<StorageResult<AskHistoryEntry>>;
  /* ح7 (أمر «شاشة اسأل مايكرو» 31/12/2026): حذف محادثة واحدة، وحذف كل
   * محادثات حساب (بلا حساب = كل المخزن، للاختبار والتطهير). لا يغيران مخطط
   * قاعدة البيانات (بلا مخزن ولا فهرس جديد) فلا ترقية نسخة. */
  deleteAskHistoryEntry(id: string): Promise<StorageResult<null>>;
  clearAskHistory(account?: string): Promise<StorageResult<null>>;
  /* المجموعة ٥ (القفل المحلي): سجل أمان واحد بمعرّف ثابت — خارج اللقطة والتصدير
   * والأسرار؛ تخزين الرمز نفسه ممنوع، البصمة فقط. */
  getLocalSecurity(): Promise<StorageResult<LocalSecurityRecord | null>>;
  saveLocalSecurity(security: LocalSecurityRecord): Promise<StorageResult<LocalSecurityRecord>>;
  /** تعطيل القفل يحذف سجل الأمان نهائيًا — لا أثر يبقى في الجهاز. */
  deleteLocalSecurity(): Promise<StorageResult<null>>;
  /* S02-A (SH-02/SH-03): حماية الاستبدال الدائمة — قاعدة منفصلة خارج نطاق
   * الاستبدال؛ القراءات الأربعة في حد قراءة واحد، والعمليات الثلاث ذرّية
   * داخل قاعدة الحماية نفسها (لا نية بلا نسخة رجوع معلقة، ولا ترقية نسخة
   * نشطة إلا مع التزام الاستبدال وصك الجيل معًا). */
  getDataGeneration(): Promise<StorageResult<number>>;
  readRestoreProtection(): Promise<StorageResult<RestoreProtectionState>>;
  /** بدء نية استبدال: النسخة الرجوع المعلقة + النية في معاملة واحدة، ويرفض
   * (replacement_intent_busy) إن وُجدت نية قائمة لم تُحسم — لا نيتان متزامنتان
   * أبدًا مهما تعددت النوافذ. */
  beginReplacementIntent(
    pending: RestoreRollbackRecord,
    intent: ReplacementIntentRecord,
  ): Promise<StorageResult<null>>;
  /** التزام الاستبدال: ترقية النسخة المعلقة إلى نشطة + صك الجيل + كتابة
   * الإيصال + حذف النية — معاملة واحدة، لا نصف ترقية أبدًا. */
  commitReplacementIntent(
    generation: number,
    receipt: ReplacementReceiptRecord,
    resolvedAt: string,
  ): Promise<StorageResult<null>>;
  /** إحباط نية: حذف المعلقة + حذف النية معًا — الإيصال والنسخة النشطة
   * والجيل لا يُمسّان أبدًا بمحاولة فاشلة (عقد ٠٤٤ B4.3). */
  abortReplacementIntent(): Promise<StorageResult<null>>;
  /* S14 (DOC-023 / UNIT-002 + العقد المشترك §14.1): إيصالات الأوامر — دليل
   * استرداد نتيجة المعاملة المنسقة؛ القراءة وحدها عند حد التخزين لا تعيد
   * تنفيذ أي أثر (فحص الجيل الحي عند صاحب البروتوكول). */
  listCommandReceipts(): Promise<StorageResult<readonly CommandReceipt[]>>;
  getCommandReceipt(commandId: string): Promise<StorageResult<CommandReceipt | null>>;
}
