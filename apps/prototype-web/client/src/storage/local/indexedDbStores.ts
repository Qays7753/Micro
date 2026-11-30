/** IndexedDB store names and the database identity — one pure constants module so the
 * schema-upgrade path and the adapter share a single source (Group 10, Phase 10-B).
 *
 * M6.3 (المرحلة ٦ — جرد الحذف، قرار المالك D-7، 2026-11-28): قاعدة مانج
 * المالية القديمة سقطت — الترقية 42→43 تحذف مخازنها الـ34 فيزيائيًا
 * (deleteObjectStore — قائمة الأسماء في indexedDbMigrations.ts) وتبقي
 * المخازن الثمانية المحفوظة بقرار المالك (IMPACT §3.3: سجل اسأل ومخازن
 * التطبيق) وcost-estimates لأدواتي. لا ترحيل بيانات (D-1: التخزين المحلي
 * لم يعد مصدر بيانات ماليًا). الثوابت أدناه للأسماء الباقية فقط؛ الأسماء
 * المحذوفة تاريخ موثق في جرد الحذف وقائمة الإسقاط.
 */
export const databaseName = "micro-prototype-local";
export const profileStore = "activity-profile";
/* مخزن ٣٠ (المجموعة ١): هوية المالك المحلية — سجل واحد بلا فهارس. */
export const ownerProfileStore = "owner-profile";
export const preferencesStore = "local-preferences";
export const costEstimateStore = "cost-estimates";
/* المجموعة ٥ (الاستمرارية): مسودات النماذج الطويلة وسجل القفل المحلي — مخزنان
 * خارج اللقطة عمدًا (مسودة عابرة/سر محلي)؛ المُنشئ محروس فيُفتح القديم بلا فقدان. */
export const formDraftStore = "form-drafts";
export const securityStore = "local-security";
/* S14 (DOC-023 / العقد المشترك §14.1 — نمط D-037): إيصالات الأوامر — استرداد
 * النتيجة والحتمية عبر المعاملة المنسقة متعددة المصادر؛ commandId وحيد داخل
 * المشروع/الجيل (مفتاح السجل)، ولا يُحذف دوريًا بما يعيد قبول قصد قديم.
 * المُنشئ محروس بالترقية نفسها؛ فهرس commandType للتصفح؛ لا فهرس فريد ثانٍ —
 * المفتاح نفسه هو الهوية. */
export const commandReceiptStore = "command-receipts";
/* Owner supplement §10.2-7-2 (WS-251/DOC-041 — الترقية 41→42، 2026-11-22): سجل
 * اسأل Micro المحلي — نص الأسئلة والأجوبة فقط، بلا أي صوت خام في أي مكان.
 * خارج اللقطة المؤثرة عمدًا (بيانات راحة عابرة مثل مسودات النماذج وسجل
 * القفل — لا تدخل النسخ الاحتياطي ولا الاستيراد الافتتاحي). المُنشئ محروس
 * في الترقية؛ القاعدة القديمة تفتح وتجده فارغًا. المهايئ (askHistory.ts)
 * ينقّي ما تجاوز ٢١ يومًا عند كل قراءة/كتابة — لا يُخزَّن شيء أقدم أبدًا. */
export const askHistoryStore = "ask-history";
