# «اسأل مايكرو»: خريطة الوثائق

**الحالة:** 31/12/2026. قيد التنفيذ على جولتين. المساعد الذكي والصوت يُبنيان الآن، ويبقيان مطفأين حتى يجرّبهما المالك.

| الملف | ما فيه |
|---|---|
| `spec-2026-12-31/1-TEXTS.md` | كل النصوص المعتمدة: أجوبة الأسئلة الـ92، والتسجيل، والحالات الخاصة، والأعطال، والإذن |
| `spec-2026-12-31/2-UNDERSTANDING.md` و`ask-test-sentences.json` | قواعد الفهم والمعجم، و200 جملة اختبار |
| `spec-2026-12-31/3-CALCULATIONS.md` | مصدر كل رقم ومعادلة الجديد منها |
| `spec-2026-12-31/4-AI-INSTRUCTIONS.md` | تعليمات المساعد، وما يُرسل، وفحص الجواب، والنموذج وتجربته |
| `spec-2026-12-31/5-DATABASE.md` | الترحيل `0060` وقواعد الحفظ والحذف |
| `src/domain/ask/` | العقد المشترك بين الهاتف والخادم والمساعد. ومنه يُصدَّر ما يلي |
| `src/domain/ask/understanding/` | فهم الجملة على الهاتف بلا ذكاء ولا شبكة: تنظيف النص والأرقام، والفترات، والقصد وبطاقة العملية، وقواعد الأسئلة الـ92، وتحويل الفهم إلى طلبات (`planRequests`) |
| `src/domain/ask/answers/` | تركيب الجواب من النصوص المعتمدة فقط (`composeAnswer`)، وما لا نص له لا يُختلق |
| `apps/prototype-web/client/src/application/ask/recording/` | من بطاقة العملية إلى مدخلات دوال الحفظ، حفظاً واحداً بعد الآخر بمفتاح ثابت. لم تُربط بدوال الحفظ بعد؛ الربط ينتظر قرار المالك (انظر تقرير الوكيل الثاني) |

القواعد المشتركة للأوامر كلها: `docs/system/orders/ask-round-2026-12-31.md`.

| الأمر | الفرع | الوكيل |
|---|---|---|
| `docs/system/orders/ask-figures-2026-12-31.md` | `feat/ask-figures` | الأول |
| `docs/system/orders/ask-understanding-2026-12-31.md` | `feat/ask-understanding` | الثاني |
| `docs/system/orders/ask-assistant-2026-12-31.md` | `feat/ask-assistant` | الثالث |
| `docs/system/orders/ask-screen-2026-12-31.md` | `feat/ask-screen` | الرابع، بعد دمج الثلاثة |

## خطة التنفيذ

| # | العمل | من | يبدأ |
|---|---|---|---|
| 1 | الأرقام، والفهم والصياغة، وخادم الذكاء والصوت | الوكلاء 1 و2 و3 معاً | الآن |
| 2 | المراجعة والدمج: الأول والثاني، ثم الثالث | المراجع | مع كل PR |
| 3 | تطبيق الترحيل `0060` على الإنتاج، بعد فحص جاف | Manus | قبل دمج الثالث |
| 4 | الشاشة الأولى بمكونات مايكرو الحالية، وربط الثلاثة بها | الوكيل 4 | بعد دمج الثلاثة |
| 5 | ربط Workers AI في إعدادات Cloudflare باسم `AI` | Manus | بعد 4 |
| 6 | تجربة النموذج الأرخص ثم الصوت، والتشغيل من لوحة الإدارة | المالك والمراجع | بعد 5 |
| 7 | تبديل مكونات الشاشة بمكونات المكتبة. ما تحتها لا يتغير | أمر لاحق | بعد اكتمال المكتبة |

بعد الخطوة 4 تعمل أسئلة الأرقام والتسجيل للمستخدمين، ولو بقي الذكاء مطفأً. وبعدها لا بناء جديداً للذكاء ولا للصوت: ربط، وتجربة، وضبط للتعليمات حسب النتيجة.

## ما بناه خادم المساعد (الوكيل الثالث — 01/01/2027)

كله مطفأ افتراضياً، ولا يصل إلى نموذج حقيقي حتى يربط المالك `AI` ويشغّله من لوحة الإدارة. التفاصيل والأدلة في `docs/system/reports/ask-assistant-2026-12-31.md`.

| المسار | ما يعمله |
|---|---|
| `GET /api/ask/assistant` | الحالة كما هي: `enabled` و`voiceEnabled` لا تصحّان إلا والمفتاح يعمل وربط `AI` موجود |
| `POST /api/ask/consent` (القديم، بتعديل واحد) | يقبل `version` ويحدّث نسخة الإذن ووقته |
| `POST /api/ask/understand` | تنظيف الخصوصية (حذف الهواتف، والأسماء المسجّلة رموزاً) ثم الطلب، ثم فحص كل مبلغ واسم ونوع وتاريخ قبل العرض |
| `POST /api/ask/explain` | حزمة أرقام برموزها، ثم الطلب، ثم الفحوص الأحد عشر، ثم وضع الأرقام والأسماء؛ ومحاولة ثانية بسبب الرفض |
| `GET/POST/DELETE /api/ask/memory` | ذاكرة صاحب المشروع (حتى 50 سطراً و200 حرفاً)، وتدخل في تصدير المشروع (نسخة الملف 5) |
| `POST /api/ask/improve` | أسئلة التحسين، 5 في الساعة |
| `POST /api/ask/transcribe` | الصوت إلى نص ليراجعه المستخدم؛ والصوت والنص لا يُحفظان |
| `GET/PUT /api/admin/ask` | صفحة الإدارة: المفتاحان، والنموذج لكل مهمة، والحدود، والاستهلاك 30 يوماً، وأسئلة التحسين |
| `scripts/ask-eval.mjs` (تحت `apps/prototype-web`) | تجربة نموذج على 200 جملة و40 استشارة وهمية و20 محاولة خداع عبر Cloudflare REST |

مصدر الأرقام للشرح هو دالة العقد `AskFigureSource`؛ إن لم يكن مصدر الوكيل الأول مدموجاً يعيد «غير متاح»، ويظهر «نقص البيانات» في الجواب.

`spec-2026-12/` مرجع شكل المحادثة ومكوناتها فقط. وأمر `tasks/ask-micro-logic-order-2026-12.md` استُبدل ولا يُنفَّذ (القرار D-044 في `decisions-log.md`).

## ما بنته الشاشة الأولى (الوكيل الرابع — 01/01/2027)

أمر `docs/system/orders/ask-screen-2026-12-31.md`، وسجله وأدلته في `docs/system/reports/ask-screen-2026-12-31.md`. الشاشة تربط المحرّكات الثلاثة بمستخدم واحد: رقم صحيح من سؤال، وعملية محفوظة من جملة بضغطة «تأكيد» وحدها، وشرح وصوت يعملان فور تشغيل المساعد. والمساعد مطفأ افتراضياً كما كان.

### المنطق — كله في `apps/prototype-web/client/src/application/ask/`

لا شبكة ولا تخزين ولا حساب في المكونات؛ كلها هنا، والمحركات تُستدعى من العقد المشترك `@micro-domain/ask` ولا تُعاد كتابتها.

| الملف | ما فيه |
|---|---|
| `askController.ts` و`askState.ts` | يحوّل أحداث المكونات إلى استدعاءات الأبواب، ويحمل الحالة الواحدة التي تعرض منها الشاشة (`AskViewState`) |
| `askConversation.ts` و`askQuestion.ts` و`askGuidance.ts` و`askOutcome.ts` | رسالة المستخدم ← فهم (`understandMessage`) ← أرقام أو تسجيل أو شرح أو حالة خاصة، ثم عرضها في الخيط، وطريق بلا إنترنت |
| `askStart.ts` | البداية و«كل الأسئلة» (السطر المهم والأمثلة والبحث) |
| `askRecording.ts` و`askCard.ts` و`askCardChecks.ts` و`askCardAnswers.ts` | البطاقة: من فهم التسجيل إلى «تم الحفظ» بعد «تأكيد» فقط، وأسئلة الناقص، وفحص ما قبل الحفظ (تكرار، صندوق سالب، أكثر من المستحق، اسم جديد، موعد)، والحفظ الجزئي |
| `askAssistant.ts` و`askAssistantRules.ts` و`askAssistantTurns.ts` و`askAssistantTexts.ts` | الإذن، ثم الفهم والشرح والاستشارة وذاكرة المساعد والحد اليومي، بنصوص الأقسام 5 و6 و7 المعتمدة |
| `askVoice.ts` و`askVoicePort.ts` و`askVoiceTexts.ts` | الميكروفون والتسجيل حتى 60 ثانية وتحويل الصوت إلى نص في الخانة للمراجعة (باب المتصفح وحده يعرف `MediaRecorder`) |
| `askHistory.ts` و`askHistoryService.ts` و`askHistoryTexts.ts` | المحادثات على الهاتف في مخزن «اسأل» المحلي، مقسّمة بالحساب، و«حدّث الجواب» |
| `askSettings.ts` و`askSettingsTexts.ts` | قسم «المساعد الذكي» في الإعدادات: حالة الإذن وإيقافه، وذاكرة المساعد، وحذف المحادثات |
| `askApi.ts` | باب الشبكة: كل نداء إلى `/api/ask/*` (ورفع الصوت الخام) |
| `askTexts.ts` و`askButtons.ts` و`askTurns.ts` | النصوص المعتمدة وأسماء الأزرار وشكل الخيط |

### المكونات — `apps/prototype-web/client/src/components/ask/` (تُستبدل لاحقاً بمكونات المكتبة)

كل مكوّن يستقبل حالة جاهزة ويعيد حدثاً باسمه؛ ولا يعرف شيئاً من الذي خلفه. عند التبديل بمكونات المكتبة تبقى هذه الأسماء وتوقيعاتها كما هي، فلا يتغير ما تحتها. الشكل في `client/src/styles/ask.css` وحده.

| المكوّن | الـprops | الأحداث |
|---|---|---|
| `AskScreen` | `session`, `state` (`AskViewState`), `amountsHidden`, `voiceAvailable` | كل أحداث الجدول، وزائد: `back`, `retry`, `refreshSession`, `signIn`, `createProject`, `composerChange`, `send`, `choose`, `retryMessage`, `button`, `toggleOperations`, `openOperation`, `showAmounts` |
| `AskStartSection` | `start` (`StartView`), `amountsHidden` | `example`, `important`, `startAction`, `toggleAllQuestions`, `searchChange`, `askQuestion` |
| `AskAllQuestions` | `state` (`AskViewState`) | `toggleAllQuestions`, `searchChange`, `askQuestion` |
| `AskCardView` | `turn` (بطاقة), `amountsHidden` | `cardAnswer`, `cardReview`, `cardNotice`, `cardEdit`, `cardConfirm`, `cardRetry`, `cardRecheck`, `cardCancel` |
| `AskConsentCard` | `turn` (إذن) | `assistantConsent` |
| `AskAssistantView` | `turn` (مساعد), `amountsHidden` | `assistantConsent`, `assistantAsk`, `assistantRemember` |
| `AskVoiceButton` و`AskVoiceStatus` | `voice` (`AskVoiceState`)، و`available` للزر | `voiceToggle`, `voiceCancel` |
| `AskHistoryList` | `history` (`AskHistoryState`), `amountsHidden` | `historyToggle`, `historyOpen`, `historyDelete`, `historyDeleteAll`, `historyConfirmAll`, `historyCancelAll` |

### التجربة الكاملة

`apps/prototype-web/scripts/ask-screen-e2e.mjs` مع حامله `ask-screen-e2e.harness.mjs`: سكربت Playwright يرفع التطبيق الفعلي (العامل الحقيقي فوق قاعدة اختبار مدمجة، وربط `AI` وهمي — لا نموذج حقيقي) بمشروع فيه ثلاثة أشهر من العمليات، ويمرّ على المواقف الـ25 (أسئلة أرقام وتسجيلات ومواقف الحفظ والمساعد مطفأً ويعمل)، ويصوّر الشاشة على 320 و360 وبخط 200%. التشغيل من `apps/prototype-web`: `ASK_E2E_OUTPUT=<مجلد الصور> node scripts/ask-screen-e2e.mjs` (Playwright مثبَّت خارج المستودع).
