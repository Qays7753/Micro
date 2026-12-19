# Micro Manage v2 — جرد الحذف (DELETION-MANIFEST)

> **M1.9 (قرار المالك D-10، 26/11/2026):** كل مسار يُخطَّط لحذفه يُعلَن هنا **قبل** حذفه — لا يعود كود ميت بصمت. الحارس `scripts/check-deleted-imports.mjs` (مسجَّل في `guards`) يقرأ هذا الجرد ويفشل البناء إذا استورد أي ملف إنتاج مسارًا موسومًا `deleted` (بالمستعار أو بالنسبي)، وإذا عاد مسار محذوف إلى الشجرة.
>
> **المصدر:** مسارات IMPACT.md §1 (جدول المناطق المالية المحذوفة + مستوردوها) و§13 (حالات الفصل وحذف شاشة تسليم الطلب). المسارات أدناه بصيغها الفعلية في المستودع (`apps/prototype-web/…` حيث يقع العميل). الحالة: `planned` (معلَن، لا يُفرض بعد) أو `deleted` (مُنفَّذ، يُفرض فورًا). المراحل من لوحة `TRACKER.md` — الحذف الكامل في المرحلة ٦، وقد يسبقه فصل منفَّذ في مرحلة سابقة.
>
> **إثبات تنفيذ M6.1 (المرحلة ٦ — جرد الحذف، تنفيذ مستمر 28/11/2026):** أُنفِّذت الصفوف العشرون أدناه وحُوِّلت حالتها إلى `deleted` في نفس التزام الحذف (قاعدة M1.9). إثبات صفر مستورد: الحارس `check-deleted-imports` أخضر بعد التفعيل (صفر استيراد لمسار محذوف وصفر إحياء في مسح الملفات الإنتاجية الثلاثة والستين بعد الحذف — كان 367) + مسح `@micro-domain/{المجالات المحذوفة}` على العميل والعامل والمجال والاختبارات = صفر نتائج إنتاجية. صف `src/domain/planning/` وحده بقي `planned`: شرطه الذاتي «الحذف بعد اكتمال النقل» لم يتحقق بعد (مستهلكوه الأحياء: أربع صفحات أدواتي + خدمتا التخطيط والتقدير + مخزن cost-estimates) — النقل عمل بنيوي خارج نطاق هذه المرحلة ويحتاج تحديث جرد بقرار مالك منفصل؛ الشرح الكامل في `docs/manage-v2/reports/M6.1-evidence.md` §التأجيل.

| المسار | السبب | البديل | الحالة | المرحلة |
|---|---|---|---|---|
| `src/domain/craft-order/policies.ts` | منطق الطلبات القديم (IMPACT §1.1) | كيان «بيع أو طلب» الجديد (§5) | deleted | المرحلة ٦ |
| `src/domain/craft-order/types.ts` | أنواع الطلبات القديمة (IMPACT §1.1) | أنواع البيع/الطلب الجديدة (§3) | deleted | المرحلة ٦ |
| `src/domain/craft-order/deliveryContribution.ts` | مساهمة التسليم في الطلب القديم (IMPACT §1.1) | قيود التسليم في Q1–Q20 (§4) | deleted | المرحلة ٦ |
| `src/domain/financial-event/policies.ts` | الأحداث المالية الـ19 (`DELTA_TABLE`) (IMPACT §1.1) | القيود المحاسبية Q1–Q20 (§4) | deleted | المرحلة ٦ |
| `src/domain/cash-continuity/` | النقد والمحافظ (IMPACT §1.1) | صندوقان (نقد/حساب) + المطابقة (§7.1) | deleted | المرحلة ٦ |
| `src/domain/inventory-material/` | المخزون والمواد (IMPACT §1.1) | لا مخزون في النظام الجديد (R-14) | deleted | المرحلة ٦ |
| `src/domain/supplier-purchase/` | المشتريات والموردون (IMPACT §1.1) | «كل شراء مصروف» (§8، D-12) | deleted | المرحلة ٦ |
| `src/domain/direct-sale/` | البيع المباشر (IMPACT §1.1) | يُدمج في كيان «بيع أو طلب» (§5) | deleted | المرحلة ٦ |
| `src/domain/owner-entitlement/` | حق المالك القديم (IMPACT §1.1) | إيداع/سحب شخصي (Q1–Q20) | deleted | المرحلة ٦ |
| `src/domain/asset/` | الأصول (IMPACT §1.1) | لا أصول — المعدات مصروف معروض (S2، §8) | deleted | المرحلة ٦ |
| `src/domain/loan/` | القروض الممنوحة (IMPACT §1.1) | سلفة لشخص (سطر التزامات) | deleted | المرحلة ٦ |
| `src/domain/received-loan/` | القروض المستدانة (IMPACT §1.1) | مبلغ مستدان من شخص (Q1–Q20) | deleted | المرحلة ٦ |
| `src/domain/budget/` | الميزانيات (IMPACT §1.1) | لا ميزانيات — صرف من العمليات | deleted | المرحلة ٦ |
| `src/domain/recurring-expense/` | المصاريف المتكررة (IMPACT §1.1) | تسجيل المصروف يدويًا عند وقوعه | deleted | المرحلة ٦ |
| `src/domain/recurring-margin/` | الهامش المتكرر (IMPACT §1.1) | ربح §8 من القيود وحدها | deleted | المرحلة ٦ |
| `src/domain/financial-analysis/` | التحليل المالي القديم (IMPACT §1.1) | يعاد بناؤه على معادلات §8/§8.2 | deleted | المرحلة ٦ |
| `src/domain/planning/` | التخطيط/التقديرات (IMPACT §1.1) | ينتقل إلى أدواتي (استقلال نواته نُفِّذ في M1.1) — الحذف بعد اكتمال النقل | planned | المرحلة ٦ |
| `src/domain/catalog/` | الكتالوج (IMPACT §1.1) | «منتجاتي» تُبنى من الصفر (§3.3) | deleted | المرحلة ٦ |
| `src/domain/party/` | الأطراف (IMPACT §1.1) | الاسم نص حر (R-17، §3.4) | deleted | المرحلة ٦ |
| `src/domain/actual-time/` | الوقت الفعلي (IMPACT §1.1) | أعمار الالتزامات من القيود (§8) | deleted | المرحلة ٦ |
| `apps/prototype-web/client/src/pages/DeliveryReview.tsx` | شاشة تسليم طلب مانج (مسار `/orders/:id/deliver`) — ليست مكوّن التوصيل (IMPACT §13/§7) | شاشات المبيعات الجديدة (P-60 وما جاورها) | deleted | المرحلة ٦ |
| `apps/prototype-web/client/src/components/ask/AskDraftCard.tsx` | مسودة «اسأل Micro» المالية — كتابة `financialEvents` (فصل S3 المعتمد) | إعادة تصميم على النظام الجديد بقرار لاحق | deleted | المرحلة ١ (M1.3) |
| `apps/prototype-web/scripts/db-repair-neon.mjs` | سكربت إصلاح قاعدة Neon لمرة واحدة (OPS-010 — مُلغى بأمر المالك: «ما بدنا أداتين»)؛ منطقه (بوابة المتغير وحجب الرابط ولقطة/مقارنة الحالة والفحص الاختياري للنشر) نُقل حرفيًا إلى أداة التحديثات الدائمة | أداة التحديثات الدائمة `apps/prototype-web/scripts/db-migrate.mjs` (`pnpm db:migrate`) — نفس المنطق مع سجل schema_migrations الدائم (OPS-012، 01/12/2026) | deleted | الدفعة الأخيرة (OPS-012) |
| `apps/prototype-web/scripts/db-repair-neon.expected.mjs` | بيانات الحالات المتوقعة الثلاث (A/A2/B) لسكربت الإصلاح الملغى؛ بيانات الحالة الكاملة (B) نُقلت إلى ملف بيانات أداة التحديثات | `apps/prototype-web/scripts/db-migrate.expected.mjs` (الحالة الكاملة وحدها — لا حالات إصلاح بعد الآن) | deleted | الدفعة الأخيرة (OPS-012) |
| `apps/prototype-web/scripts/db-repair-neon.test.mjs` | اختبار سكربت الإصلاح الملغى (12 سيناريو)؛ تغطيته خلفها اختبارات أداة التحديثات الدائمة | `apps/prototype-web/scripts/db-migrate.test.mjs` (11 سيناريو فوق PostgreSQL 17 و18 معًا) | deleted | الدفعة الأخيرة (OPS-012) |
| `apps/prototype-web/client/src/application/transfers/guidedOpeningImportService.openFindings.test.ts` | اختبار انحدار وصل حديثًا من `main` (WS-254/DOC-044 — MNG-LOCAL-05/06) لوحدة حذفها الفرع بقرار المالك (guidedOpeningImportService — M6.1/M6.5)؛ وصل بدمج `origin/main` (G5) ولو بقيت لفشل فحص الأنواع باستيراد وحدة غير موجودة | الوحدة نفسها محذوفة بقرار المالك (M6.1/M6.5) فلا موضوع لاختبارها على هذا الفرع؛ غطاؤها السلوكي عند العودة للاستيراد المفتوح الموجه إذا أُعيدت الوحدة بقرار لاحق | deleted | الدفعة الأخيرة (G5 — قرار المالك رقم 3، 30/11/2026) |
| `apps/prototype-web/client/src/pages/Setup.tsx` | شاشة إعداد الإقلاع القديمة (`/setup`) — كانت تظهر للمستخدم الجديد قبل بوابة الدخول وبتسأل اسم المشروع مرتين وتعرض «تأسيس محلي» و«استعادة نسخة احتياطية» ضد قرار التطبيق أونلاين (R-23)؛ حُذفت بقرار المالك (2026-12-01: «ما لازم تطلع للمستخدم أبدًا لا قبل الدخول ولا بعده») | المشروع المحلي يُنشأ صامتًا بالخلفية بقيم افتراضية في بوابة الإقلاع (StartupGate.tsx — الاسم من مشروع مانج إن وُجد وإلا «مشروعي»)؛ مسار `/setup` يحوّل إلى `/`؛ الاستعادة بابها القائم في الإعدادات (UNIT-044) | deleted | إصلاح الإنتاج 2026-12-01 (زر الدخول/إزالة /setup) |
| `apps/prototype-web/client/src/pages/Setup.ui.test.tsx` | اختبار شاشة الإعداد المحذوفة | سلوك ما بعد الإزالة مغطى بـ StartupGate.silentBootstrap.dom.test.tsx + MicroRouter.setupRedirect.dom.test.tsx | deleted | إصلاح الإنتاج 2026-12-01 (زر الدخول/إزالة /setup) |
| `apps/prototype-web/client/src/pages/Setup.v3Gates.test.tsx` | اختبار بوابات شاشة الإعداد المحذوفة | سلوك ما بعد الإزالة مغطى بـ StartupGate.silentBootstrap.dom.test.tsx + MicroRouter.setupRedirect.dom.test.tsx | deleted | إصلاح الإنتاج 2026-12-01 (زر الدخول/إزالة /setup) |

| `apps/prototype-web/client/src/pages/MarketListingDetail.tsx` | صفحة تفاصيل الإعلان القديمة (`/market/listing/:id` — عالم ما قبل السوق v2: عرض مانج ونموذج عالم القديم) | صفحة M-09 الجديدة `apps/prototype-web/client/src/pages/market/MarketListing.tsx` على المواصفة الجديدة كاملة (المعرض M-10 والشرائح والحاسبة وشريط التواصل الثابت والأوراق) — الموجة 3 من سوق Micro | deleted | الموجة 3 (سوق Micro) 16/12/2026 |
| `apps/prototype-web/client/src/pages/Market.journeys.dom.test.tsx` | اختبارات DOM لصفحة التفاصيل القديمة | تغطية صفحة M-09 الجديدة في market.pages.dom.test.tsx وموجات اختبار الموجة 3 | deleted | الموجة 3 (سوق Micro) 16/12/2026 |
| `apps/prototype-web/client/src/pages/MarketVendorWorkspace.tsx` | مساحة المورد القديمة (`/market/vendor` — عالم ما قبل السوق v2: نموذج الملف والتحديث الرقمي المباشر OD-09 وحالات العرض القديمة) | شاشة S-01 الجديدة «إعلاناتي» `apps/prototype-web/client/src/pages/market/MarketMyListings.tsx` على المواصفة الجديدة كاملة (التبويبات الخمسة والبحث وأزرار الصف 3.1 والتحديث السريع S-02) — الموجة 5 من سوق Micro؛ فحوص OD-09 للصفحة القديمة حُذفت معها (سلوكها الخادمي محروس بفحوص العامل) | deleted | الموجة 5 (سوق Micro) 18/12/2026 |

## ملاحظات الحارس

- الصفوف `planned` تعريفية حتى تاريخ حذفها: عند الحذف الفعلي تُغيَّر حالتها إلى `deleted` **في نفس الـPR الذي يحذف المسار** — فيمنع الحارس عودة أي مستورد لها فورًا (بالمستعار `@micro-domain/…` و`@/…` وبالنسبي).
- الاستثناء: مستوردو الملفات **المتبقية** من عائلة قيد الفصل (مثل إعادة تصدير `craft-order` التوافقية لـ`src/domain/costing/` بعد M1.1) لا يُعدّون مخالفة ما دام صفهم `planned`.
- مسح الحارس: ملفات الإنتاج تحت `src/` و`apps/prototype-web/client/src/` و`apps/prototype-web/worker/` (بلا اختبارات) — استيراد من خارج هذه الجذور خارج نطاق الرصد الموثَّق.
- **إغلاق عائلي موثق (M6.1):** مجالا `craft-order` و`financial-event` كانا مذكورين بملفات بعينها (الصفوف أعلاه) بينما شمل كلٌّ منهما ملفات شقيقة داخلية (`index.ts` و`types.ts` و`deliveryAttribution.ts` وغيرها) لا مستورد خارجيًا لها إطلاقًا (مسح مستقل قبل الحذف) — حُذفت المجلدان كاملين لأن بقاء الشقيق الواحد يعني ملفًا مكسورًا يستورد مسارًا محذوفًا؛ هذا إغلاق عائلي ميكانيكي لتنفيذ الصفوف المعتمدة لا توسيع نطاق، ومستهلكو البرميلين (طبقة التخزين والخدمات القديمة) حُذفوا في الالتزام نفسه.
