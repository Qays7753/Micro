# Micro — العامل المجدول المنفصل (Cron كل 10 دقائق)

عامل Cloudflare **مستقل** عن عامل التطبيق (Pages) يشغّل نبضة ديليفري v2 المجدولة كل عشر دقائق.
سبب الاستقلال: Cron Triggers ميزة في Workers لا في Pages ( المطابقة الحالية)، وباب التشغيل الداخلي موجود في عامل الإنتاج.

## الباب الذي يستدعيه

```
POST {SCHEDULED_TARGET_URL}/api/internal/delivery-v2/scheduled/run
X-Scheduled-Token: <قيمة SCHEDULED_RUN_TOKEN>
x-micro-api: 1
```

- لا جلسة ولا مفتاح `idempotency-key`: الباب نفسه idempotent، والنبض المتكرر لا يكرر أي أثر (الاختبارات تثبت ذلك).
- سوق-72 (أمر phase4-final): النبضة تشغّل أيضاً مهمة حداثة السوق (تبقي الإعلانات ظاهرة بتحديث تأكيدها الدوري — §17.2). المهمة تسجّل وقت آخر تشغيل ناجح في `mk_settings` بمفتاح `market.freshness.last_run_at`، وإن مضى على السابق أكثر من 48 ساعة كتبت `console.error` واضحاً بالمدة (فحص تعطّل هذا العامل).
- الرأس يُقارن بـ`SCHEDULED_RUN_TOKEN` بمقارنة ثابتة الزمن.
- بلا المِسرّ الصحيح: 401 (رأس ناقص) أو 403 (قيمة خاطئة). وإن لم يكن المِسرّ مضبوطًا في عامل الإنتاج: 503.

## النشر (مسؤولية المنسق Manus — لا قيم في المستودع)

من مجلد العامل:

```bash
cd apps/prototype-web/scheduled-worker
npx wrangler deploy
```

ثم إضافة المِسرّ مرة واحدة (لن يُطلب إلا القيمة، ولا تُطبع ولا تُحفظ في المستودع):

```bash
npx wrangler secret put SCHEDULED_RUN_TOKEN
```

ويجب أن يكون **المِسرّ نفسه** مضبوطًا في عامل الإنتاج (Pages) باسم `SCHEDULED_RUN_TOKEN` — وإلا أجاب الباب 503 `scheduled_run_not_configured`.

## الإعدادات المطلوبة بالضبط

| الاسم                  | النوع                                 | أين                       | ملاحظة                                                             |
| ---------------------- | ------------------------------------- | ------------------------- | ------------------------------------------------------------------ |
| `SCHEDULED_RUN_TOKEN`  | سر (secret)                           | عامل الإنتاج + هذا العامل | القيمة واحدة مشتركة، خارج المستودع تمامًا                          |
| `SCHEDULED_TARGET_URL` | متغير عادي (var)                      | هذا العامل                | أصل عامل الإنتاج بلا مسار، مثل `https://micro-prototype.pages.dev` |
| Cron                   | `[triggers] crons = ["*/10 * * * *"]` | `wrangler.toml`           | كل 10 دقائق                                                        |

## الاختبارات

- `apps/prototype-web/worker/tests/scheduledRun.test.ts`: رفض بلا رأس، رفض بقيمة خاطئة، قبول بالقيمة الصحيحة، والنبض المتكرر لا يكرر شيئًا — فوق PostgreSQL حقيقية.
- `apps/prototype-web/worker/tests/scheduledWorker.test.ts`: العامل المنفصل يرسل الرأس الصحيح ولا يرسل شيئًا بلا مِسرّ، ولا يضع المِسرّ في أي رسالة خطأ.

لا workflow في GitHub Actions: النشر والسر عند المنسق.
