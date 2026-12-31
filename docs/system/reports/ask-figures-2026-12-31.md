# سجل العمل: أرقام «اسأل مايكرو» (الوكيل 1 — `feat/ask-figures`)

**الأمر:** `docs/system/orders/ask-figures-2026-12-31.md` · **القواعد:** `docs/system/orders/ask-round-2026-12-31.md` · **المتابعة:** `WS-274`، `DOC-076` · **الأساس:** `main` عند `b15d4699`.

هذا السجل ذاكرة الوكيل: سطر لكل بند بحالته (`لم يبدأ` / `يعمل` / `منتهٍ` مع الـcommit / `متوقف` مع السبب). إن انقطع العمل يُكمل منه.

## البنود

| البند | الحالة | الاختبار | الـcommit | ملاحظات |
|---|---|---|---|---|
| أ1. أي فترة | لم يبدأ | `worker/tests/ask.figures.period.test.ts` | — | نتائج الفترات الأربع كما كانت بالفلس؛ الشهر الماضي، 1–10، 29 شباط، آخر يوم في الشهر محسوبة يدوياً |
| أ2. دالة الأرقام الواحدة | لم يبدأ | `worker/tests/ask.figures.measures.test.ts` | — | `answerAskRequests` في `worker/application/ask/figures/`؛ قراءة واحدة لكل نداء |
| أ3. التقارير | لم يبدأ | `worker/tests/ask.figures.reports.test.ts` | — | التقارير الـ31 بمعادلات `3-CALCULATIONS.md` §4–5 |
| أ4. المسارات | لم يبدأ | `worker/tests/ask.figures.routes.test.ts` | — | `POST /api/ask/figures`، `GET /api/ask/names`، `POST /api/ask/draft-check` |
| أ5. الأسئلة الـ92 | لم يبدأ | `worker/tests/ask.figures.questions.test.ts` | — | 92 × 4 مشاريع؛ زمن 6 طلبات على 5,000 عملية |
| أ6. ثبات الاختبارات | لم يبدأ | الإعداد العام في `vitest.config.ts` | — | `testTimeout`/`hookTimeout` مرة واحدة |

## قرارات مؤقتة وأسئلة للمالك

(تُجمع هنا وتُنقل إلى التقرير النهائي في القسم 9.)

## ما وجد خارج الأمر

(الملف والسطر والأثر — لا يُصلح إن لم يكن ملكي.)
