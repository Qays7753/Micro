# أمر: المرحلة 1 (1-ب) — قسم «السوق» (25/12/2026)

**المنفّذ:** ZAI. **المراجع:** Manus. **القرار:** المالك 25/12/2026.
**الشرط:** لا تبدأ قبل دمج 1-أ في main (يرسله لك Manus). **المرجع:** `MICRO-MASTER-PLAN.md` عند Manus (قسم «المرحلة 1: عاجل ← السوق»)، ونقلته هنا كاملاً. `AGENTS.md` في المستودع حاكم: إن تعارض بند مع عقد فيه، توقف واسأل.

**الفرع:** `fix/phase1-market` من `origin/main` بعد دمج 1-أ. commit لكل بند أو لكل بند يشير إليه غيره (سوق-4 أساس سوق-6 و12). PR واحد في النهاية إلى main. **لا تدمج.**

**خارج نطاقك تماماً:** أي بند من المرحلة 2 (سوق-12 وما بعدها)، و«راجع فلوسك»، وكل ما بعدها. لا تحذف بيانات ولا جداول. لا تدمج.

## قواعد السوق
- المرجع: `docs/market/spec/` ثم `docs/market/decisions-log.md`.
- ممنوع: تغيير تبويبات الشريط السفلي، أو الألوان أو الخطوط، أو إضافة ميزة أو شاشة أو حقل غير مذكور، أو صفحة متجر للمورد، أو «قابل للتفاوض»، أو إعلانات «مطلوب»، أو SMS، أو نموذج ربحي.
- البنود [تشغيل] تُختبر على العامل الحقيقي وPostgreSQL حقيقية، لا بمحاكاة الشبكة.
- كل نص جديد في كتالوج `mk.*`.
- انحرافات معتمدة لا تُلمس: MK-02، 06، 08، 09، 11، 13، 15، 16، 19، 20، 23، 24، 25، 35، 37، 38، 39.
- **[تشغيل]** ظهرت فعلاً. **[كود]** من القراءة: اكتب اختباراً يفشل أولاً، وإن نجح فاكتب «لم تتكرر» واترك الكود.
- «شاشة المواصفة M-xx» اسم شاشة في مواصفة السوق، وليست مشكلة `M-xx` من ملف الإصلاحات.
- قواعد التنفيذ العامة: تأكد أولاً أن المشكلة موجودة على main (Manus تحقق من معظمها على `233039a9`، 25/12/2026)؛ اختبار يفشل ثم إصلاح؛ لا تحذف اختباراً ولا تخففه؛ منفّذ واحد لكل قسم من الكود؛ لا ترحيل متوقع (لو احتجته: الرقم التالي وقت التنفيذ، وتوقف وبلّغ Manus قبل الرفع)؛ لا `@micro/ds`؛ `pnpm check` كامل قبل التسليم.
- الأرقام من قراءة Manus على `233039a9`. إن تحركت، ابحث باسم الدالة.

## الترتيب
1. سوق-25.
2. سوق-1، سوق-2، سوق-3.
3. سوق-4، ثم سوق-6.
4. سوق-5، سوق-7، سوق-8، سوق-9.
5. سوق-10، سوق-11.

---

## سوق-25. طبقة سوداء تغطي صفحة الإعلان دائماً [تشغيل]

> **ملاحظة تنسيق:** مكرر مع ع1. الكود نفسه كان على `main` و`f6ebd0a5`. تظهر للزائر والمسجّل، بصورة أو بدونها، وزر الإغلاق لا يغلقها. نفّذها قبل باقي السوق.

- **السبب:** `client/src/components/market/GalleryViewer.tsx:28` لا يفحص `open` قبل الرسم.
- **الحل:** بعد كل الخطافات، وقبل `return` الأخير: `if (!open) return null;`. لا تضعه قبل `useEffect`.
- **القبول:** `open={false}` لا يرسم `role="dialog"`. وصفحة الإعلان في متصفح: الضغط على صورة يفتح، والرجوع يغلق ويبقى في الصفحة.

## سوق-1. لا مورد يستطيع حفظ أي شيء: بياناته، وإعلانه، وصوره، وكل أزرار «إعلاناتي» [تشغيل]

- **المشكلة:** كل كتابة من المحرر **ومن «إعلاناتي»** (أكّد التوفر، وتحديث سريع، وأوقف، وأعد الإظهار، وأعد النشر، واحذف) تعود 403 `missing_api_header`، وتظهر الشاشة بلا أي رسالة.
- **السبب:** `worker/auth/csrf.ts:43` يشترط الترويسة `x-micro-api: 1`. وهذه الدوال تستعمل `fetch` خاماً بلا الترويسة:
  - `client/src/application/market/marketEditor.ts:169` `editorFetch`
  - `client/src/application/market/marketEditor.ts` `uploadEditorImage` (حوالي 251)
  - `client/src/application/market/marketVerification.ts:17` `uploadVendorDocument`
  - `client/src/application/market/marketMyListings.ts:62` `myListingsFetch`
- **الحل:**
  1. في `editorFetch`:
     ```ts
     const response = await fetch(path, {
       ...init,
       credentials: "same-origin",
       headers: {
         ...(init.body === undefined ? {} : { "content-type": "application/json" }),
         ...(init.headers ?? {}),
         ...(idempotency ? { "idempotency-key": newIdempotencyKey() } : {}),
         "x-micro-api": "1",
       },
     });
     ```
  2. أضف الترويسة نفسها و`credentials: "same-origin"` في `uploadEditorImage` و`uploadVendorDocument`، أو استعمل `apiUpload` من `application/network/apiClient.ts`. **أبقِ تحويل الخطأ إلى `MarketEditorApiError`** لأن المحرر يعتمد عليه.
  3. في `myListingsFetch` الترويسة نفسها و`credentials: "same-origin"`، **مع إبقاء `MyListingsApiError`.**
  4. ابحث في `client/src` عن كل `fetch(` خام يكتب إلى `/api/`، وأضف الترويسة إن غابت.
- **ممنوع:** إضعاف حارس CSRF أو استثناء مسارات السوق منه.
- **القبول:** اختبار وحدة يؤكد الترويسة في كل دالة كتابة في السوق. واختبار على العامل الحقيقي: بيانات مورد، ثم مسودة، ثم صورة، ثم إرسال، ثم كل أفعال «إعلاناتي» الستة، وكلها 2xx.

## سوق-2. السوق يرسل طلبات بلا توقف حتى يُحظر [تشغيل]

- **المشكلة:** صفحة القسم والنتائج ترسل نحو 6 طلبات في الثانية **والمستخدم لا يلمس شيئاً** (158 طلباً في 26 ثانية). الحد 120 طلباً في الدقيقة لكل عنوان IP، فيعود 429 وتظهر «تعذّر تحميل السوق.»، ويُحظر معه كل من يشاركه الشبكة نفسها.
- **السبب:** `client/src/components/market/useDeferredListingCount.ts:61` التأثير يعتمد على `[params]`، و`AllFiltersSheet.tsx` (حوالي 101) و`FilterSheet.tsx` (حوالي 88) يمرران كائناً جديداً في كل رسم. كل رد يغيّر الحالة، فيُعاد الرسم، فيبدأ طلب جديد. ويعمل حتى والورقة مغلقة.
- **الحل:**
  1. داخل الخطاف:
     ```ts
     const key = params === null ? null : JSON.stringify(params);
     const paramsRef = useRef(params);
     paramsRef.current = params;
     useEffect(() => {
       const active = paramsRef.current;
       if (key === null || active === null) return;
       /* الجسم كما هو، مع active بدل params */
     }, [key]);
     ```
  2. في `AllFiltersSheet` و`FilterSheet` و`LocationSheet`: مرر `null` حين `open` يساوي `false`.
  3. الحد نفسه (`enforceGuestReadLimit` في `worker/ratelimit.ts:153`) يُحسب بعنوان IP حتى للمسجل، وشبكات الهاتف تضع مستخدمين كثيرين خلف عنوان واحد. للمسجل: دلو بـ`identityBucketKey` بالحد نفسه. وللزائر يبقى IP، بحد 600 في الدقيقة من `rate.limits`.
  4. عند 429 اعرض «أعد المحاولة» كما اليوم، ولا تُعد الطلب تلقائياً.
- **القبول:** في متصفح: صفحة قسم ساكنة 10 ثوانٍ ترسل صفر طلبات `limit=1`. وورقة مفتوحة بلا لمس ترسل طلباً واحداً على الأكثر، وكل تغيير اختيار يرسل طلباً واحداً.

## سوق-3. كل ورقة تُفتح من ورقة أخرى تغلق نفسها فوراً [تشغيل]

> **ملاحظة تنسيق:** سلوك داخل المكوّن. يجب أن تحمله مكتبة الـ UI أيضاً، وإلا عادت المشكلة بعد النقل. اكتب الملاحظة في تقريرك.

- **المشكلة:** تظهر الورقة الثانية لحظة ثم تختفي. أُكّد في:
  - إعلاناتي ← «⋯» ← «أوقف»، و«احذف»: **لا يمكن إيقاف إعلان ولا حذفه.**
  - صفحة الإعلان ← «المزيد» ← «أبلغ عن الإعلان»: **لا يمكن الإبلاغ.**
  - «كل الفلاتر» ← «الموقع».
- **السبب:** `client/src/components/market/MarketSheet.tsx:57-74`. إغلاق الأولى يستدعي `history.back()` (السطر 74)، وهو غير فوري. فتضيف الثانية سجلها، ثم يصل الرجوع فيزيل سجل الثانية ويغلقها.
- **الحل:** (جُرّب المنطق في Chromium: التبديل، والرجوع، وورقة فوق ورقة، والإغلاق بـ«✕».)
  1. على مستوى الوحدة: `let orphanMarker: string | null = null;`
  2. عند الفتح، بدل `pushState` مباشرة:
     ```ts
     if (orphanMarker !== null && window.history.state?.mkSheet === orphanMarker) {
       orphanMarker = null;
       window.history.replaceState({ mkSheet: marker }, "");
     } else {
       window.history.pushState({ mkSheet: marker }, "");
     }
     ```
  3. أول سطر في `onPopState`: `if (window.history.state?.mkSheet === marker) return;` حتى لا يغلق الرجوع الورقتين معاً حين تكون واحدة فوق أخرى.
  4. في التنظيف، بدل `window.history.back()`:
     ```ts
     orphanMarker = marker;
     window.setTimeout(() => {
       if (orphanMarker !== marker) return;
       orphanMarker = null;
       if (window.history.state?.mkSheet === marker) window.history.back();
     }, 0);
     ```
- **القبول:** في متصفح حقيقي لا في jsdom: كل مسار أعلاه يُبقي الورقة الثانية بعد ثانية، وزر الرجوع يغلقها وحدها ويبقى في الصفحة. (إن لم يتوفر متصفح في بيئتك: اختبار وحدة يحاكي تسلسل `pushState`/`popState` المؤجل، واذكر في التقرير أن التحقق في المتصفح لم يُنفّذ ليتم على الموقع بعد النشر.)

## سوق-4. نشر المورد الموثوق يحذف الشرائح والخيارات والخصائص [تشغيل]

- **المشكلة:** إعلان بشريحتين وخيار وخصائص نُشر وفيه 0 منها كلها.
- **السبب:** `worker/domain/marketEditorSubmit.ts:214` (وكذلك 248) يمرر `content` من أعمدة الصف إلى `applyContentStatements`. وهذه تقرأ `content.tiers` و`content.options` و`content.property_value_ids` (`marketEditorApply.ts:103,123` وما حولهما)، وتعامل الغائب كقائمة فارغة، فتحذف ولا تضيف.
- **الحل:**
  1. غيّر توقيع `applyContentStatements` و`applyContent` بحيث يأخذان الأبناء وسيطاً إلزامياً منفصلاً:
     ```ts
     export interface ContentChildren {
       tiers: { fromQty: string; unitPrice: string }[];
       options: { name: string; price: string | null; minQty: string | null; availability: string | null }[];
       propertyValueIds: number[];
     }
     ```
     واحذف القراءة من `content.tiers/options/property_value_ids` داخلهما.
  2. في `marketEditorSubmit.ts` مرر `revisionChildren` (محسوب حوالي السطر 131) في المسارين 214 و248.
  3. استخرج حساب `revisionChildren` إلى دالة مشتركة `readEffectiveChildren(db, listingId, revision)`: قيمة النسخة إن كان المفتاح **موجوداً**، وإلا القيمة الحية من الجداول.
  4. استعملها في قبول الإدارة `marketAdminDecision.ts` (استدعاء `applyContent`). تعديل صور فقط لا يحمل مفاتيح الأبناء، فالقبول اليوم يحذفها.
- **القبول:** نشر موثوق بشريحتين وخيار وخاصية ثم عدّها في الجداول. وقبول تعديل صورة فقط على إعلان بشرائح دون أن تتغير.

## سوق-6. تعديل إعلان منشور يعرض القيم القديمة [تشغيل]

> **ملاحظة تنسيق:** بعد سوق-4 (يستعمل `readEffectiveChildren`).

- **السبب:** `worker/domain/marketEditorRead.ts:30-31` يقرأ الشرائح والخيارات والخصائص من الجداول الحية، ويتجاهل ما في `revision_copy`. فيرى المورد القديم ويعيد حفظه فوق تعديله.
- **الحل:** استعمل `readEffectiveChildren` من سوق-4 بدل `readTiers` و`readOptions` و`readPropertyValueIds`.
- **القبول:** عدّل شرائح إعلان منشور، ثم اقرأ المسودة: تعود الشرائح الجديدة، والجدول الحي لم يتغير.

## سوق-5. ساعات التواصل تضيع وتظهر «في أي وقت» دائماً [تشغيل]

- **المشكلة:** إعلان بساعات 9:00 إلى 10:00 يعود `always: true`. والتعديل الثاني عليه يُرفض بـ`contactHours required`.
- **السبب:** القيمة تُحوَّل بـ`JSON.stringify` ثم يحوّلها مشغّل PostgreSQL مرة ثانية، فتُخزن نص jsonb لا كائناً. وعند النشر تتكرر. المواضع: `marketEditorDraft.ts:195` (وحوالي 193-204)، و`marketEditorApply.ts:54,63`، والقراءة `marketDetail.ts` (حوالي 177).
- **الحل:**
  1. في كل كتابة لعمود `contact_hours` استعمل في SQL `(?::text)::jsonb` مع `JSON.stringify(hours)` **مرة واحدة**.
  2. قبل التحويل مرّر القيمة على قارئ واحد، لأن القادم من الصف قد يكون نصاً قديماً:
     ```ts
     export function normalizeHours(raw: unknown): Record<string, unknown> | null {
       let value = raw;
       for (let i = 0; i < 3 && typeof value === "string"; i += 1) {
         try { value = JSON.parse(value); } catch { return null; }
       }
       return value !== null && typeof value === "object" && !Array.isArray(value)
         ? (value as Record<string, unknown>) : null;
     }
     ```
  3. استعمل `normalizeHours` في `readContactHours`، و`readHours` في `marketEditorRead.ts`، و`contentInputOf` (`marketEditorContent.ts` حوالي 134)، و`marketEditorApply.ts:54`.
  4. داخل `revision_copy` ضع الساعات **كائناً** لا نصاً.
  5. ترحيل يصلح الصفوف القائمة، ويُنفَّذ مرتين لأن بعضها مرمّز مرتين:
     ```sql
     UPDATE mk_listing SET contact_hours = (contact_hours #>> '{}')::jsonb
     WHERE jsonb_typeof(contact_hours) = 'string';
     ```
     ملف جديد بالرقم التالي المتاح وقت التنفيذ في `worker/db/migrations-pg/` مع تحديث `scripts/db-migrate.expected.mjs` واختباراتها. **قبل الرفع:** أرسل لـManus الرقم وملف الترحيل في المحادثة (يطبّقه على الإنتاج بعد dry-run، وقاعدة المستودع: لا دمج لـPR فيه ترحيل غير مطبّق).
- **القبول:** على PostgreSQL حقيقي: احفظ ساعات محددة، وانشر، وعدّل، وانشر ثانية. بعد كل خطوة `jsonb_typeof = 'object'`، والتفاصيل تعيد الساعات نفسها.

## سوق-7. صور الإعلان المنشور: الإضافة لا تظهر، والحذف لا يحذف، والترتيب يفشل [تشغيل]

- **السبب:** في `worker/domain/marketEditorMedia.ts`:
  - الإلحاق (حوالي 46، الآن `pending_media_ids` عند 80) يكتب في `pending_media_ids` ثم يعيد المعرض الحي وحده.
  - الحذف (حوالي 101، الآن عند 111) يزيل من `pending_media_ids` فقط، فصورة حية لا تُحذف.
  - الترتيب (حوالي 129، الآن `media_order_mismatch` عند 140) يقارن بالمعرض الحي فقط.
- **الحل:**
  1. دالة واحدة `effectiveGalleryIds(liveIds, revision)`:
     - ابدأ بالحية، ثم `pending_media_ids` غير المكررة.
     - احذف ما في `removed_media_ids` (مفتاح جديد في النسخة).
     - رتّب بـ`media_order` إن وُجد، وما ليس فيه في الآخر.
  2. **الحذف في حالة النسخة:** أزل المعرّف من `pending_media_ids` و`media_order`، وإن كان حياً فأضفه إلى `removed_media_ids`. **والإلحاق** يزيله من `removed_media_ids`.
  3. **الترتيب:** قارن بالمعرض الفعلي. **وحد الست صور** على المعرض الفعلي.
  4. الدوال الثلاث و`readListingDraft` تعيد المعرض الفعلي بروابطه.
  5. استعمل الدالة نفسها في `marketEditorSubmit.ts` (حوالي 92-109)، و`effectiveMediaIdsOf` عند قبول الإدارة، و`revisionDiffersFromLive`.
  6. اجعل القراءة والكتابة في معاملة واحدة مع `SELECT ... FOR UPDATE` على صف الإعلان، حتى لا يضيع رفع متزامن.
- **القبول:** إعلان منشور بصورتين: أضف واحدة، واحذف الأولى، وأعد الترتيب. المحرر يعرض الناتج، والعام لا يتغير حتى القبول، وبعده يطابق.

## سوق-8. رفع عدة صور معاً ينشئ مسودة لكل صورة [تشغيل]

- **المشكلة:** اختيار 3 صور لإعلان جديد أنشأ 3 مسودات، في كل منها صورة، والمحرر يعرض صورة واحدة.
- **السبب:** `client/src/pages/market/marketEditorState.ts:201` `ensureDraft` يقرأ `info` من إغلاق قديم داخل حلقة `pickFiles` (حوالي 256).
- **الحل:**
  ```ts
  const draftId = useRef<string | null>(null);
  const creating = useRef<Promise<string> | null>(null);
  const inputRef = useRef(input);
  inputRef.current = input;

  const ensureDraft = useCallback((): Promise<string> => {
    if (draftId.current !== null) return Promise.resolve(draftId.current);
    creating.current ??= createEditorDraft(inputRef.current)
      .then(created => {
        draftId.current = created.listing.id;
        setInfo(/* الحقول نفسها كما اليوم */);
        return created.listing.id;
      })
      .finally(() => { creating.current = null; });
    return creating.current;
  }, []);
  ```
  - عبّئ `draftId.current` أيضاً عند تحميل إعلان للتعديل.
  - `removePhoto` و`movePhoto` يستعملان `draftId.current` لا `info`.
  - أعطِ كل بلاطة مفتاحاً فريداً (`crypto.randomUUID()`) بدل اسم الملف، لأن هواتف كثيرة تسمي كل الصور `image.jpg`.
- **القبول:** 3 ملفات بالاسم نفسه: طلب إنشاء واحد، وثلاث إلحاقات للإعلان نفسه، وثلاث بلاطات.

## سوق-9. التسعير «حسب الكمية» لا يمكن إكماله [تشغيل]

- **المشكلة:** «أضف شريحة» يرمي `Cannot read properties of undefined (reading 'fromQty')`. وتفتح الورقة وحقل «من كمية» فارغ ومعطّل، فلا يمكن حفظ شريحة أولى صحيحة.
- **السبب:** `client/src/components/market/PriceTierBuilder.tsx:148-151`: يستدعي `onChange` ثم `openTier(tiers.length)` والمصفوفة لم تتحدث بعد. والشريحة الأولى معطلة (حوالي 178) ولا تُملأ من `firstFrom`.
- **الحل:**
  1. **لا تضف صفاً فارغاً إلى القيمة.** «أضف شريحة» يفتح الورقة بمسودة محلية: `index = tiers.length`، و`fromQty = index === 0 ? firstFrom : ""`، و`unitPrice = ""`. الإضافة إلى `onChange` عند «احفظ الشريحة» فقط. والإغلاق لا يترك أثراً.
  2. **الشريحة الأولى تساوي أقل طلب دائماً:** عند تغيير «أقل طلب» في `marketEditorPricing.tsx` حدّث `tiers[0].fromQty`. وإن كان «أقل طلب» فارغاً فزر «أضف شريحة» معطّل وتحته النص الموجود «تبدأ من أقل طلب.»
  3. `saveSheet` لا يحفظ مع وجود `sheetErrors`، ويعرض الأخطاء تحت الحقول.
  4. أضف إلى `marketEditorMessages.ts` (حوالي 52-54) رموز الخادم: `first_not_min_qty`، و`not_increasing`، و`not_decreasing`، و`max_items` للشرائح، و`invalid` و`required` للخيارات، و`invalid` لأقل طلب. النصوص من المواصفة 2.1.11 وS-05.2، وفي كتالوج `mk.*`.
- **القبول:** متصفح: أقل طلب 10، ثم شريحتان، ثم التالي، ثم تغيير أقل طلب إلى 20 فتتغير الشريحة الأولى. بلا أي خطأ في وحدة التحكم.

## سوق-10. فشل الحفظ أو النشر صامت [تشغيل]

- **المشكلة:** رد الخادم 400 عند النشر لا يظهر منه شيء، ويبقى المورد أمام زر لا يستجيب. وكذلك «احفظ كمسودة».
- **السبب:** `marketEditorState.ts` (حوالي 343-359) يحوّل كل خطأ إلى `{kind:"offline"}` (النوع عند السطر 42). و`MarketEditor.tsx` (حوالي 215-226) بلا فرع له. و`next()` فيه `catch {}` فارغ (حوالي 160). و`saveDraftAndClose` (حوالي 176) بلا `catch`.
- **الحل:**
  1. أضف إلى `SubmitOutcome`: `{ kind: "validation"; errors: EditorFieldError[] }` لحالة 400، و`{ kind: "failed" }` لغيرها. و`offline` فقط حين `!navigator.onLine` أو فشل الشبكة نفسها.
  2. في `publish`: `validation` يضع الأخطاء، وينتقل إلى `stepOfField(errors[0].field)`، ويمرر إلى أولها. و`failed` و`offline` يعرضان `Notice` فوق شريط الأزرار.
  3. `next` و`saveDraftAndClose`: عند 400 اعرض أخطاء الحقول، وعند غيره `Notice`. **ولا تغلق المحرر ولا تنتقل إن فشل الحفظ.**
  4. `Notice` بـ`role="alert"`. النص من جدول الأخطاء في المواصفة.
  5. طبّق القاعدة نفسها على كل فعل صامت: إعلاناتي (`MarketMyListings.tsx` حوالي 125-182، **أُكّد بالتشغيل** لزر «أكّد التوفر»)، وبيانات المورد، والتوثيق (`marketMyListingsQuick.tsx` حوالي 97)، والبلاغ، و«هل وصلت للمورد؟».
- **القبول:** لكل فعل: رد 400 و500 يُظهر رسالة، ولا تنتقل الشاشة.

## سوق-11. قيم ناقصة أو خاطئة في المسودة تعطي خطأ 500 [تشغيل]

- **المشكلة:** 500 مع: سعر `"12,5"`، وشريحة فارغة `{fromQty:"",unitPrice:""}`، وقسم غير موجود.
- **الحل:** في `createListingDraft` (`marketEditorDraft.ts:212`) و`updateListingDraft` (`:242`) قبل أي كتابة:
  - احذف الشرائح والخيارات **الفارغة كلياً**.
  - أي رقم غير فارغ لا يطابق `^\d+(\.\d{1,3})?$` بعد تحويل الأرقام العربية: 400 `draft_field_invalid` مع `errors: [{ field, code: "invalid" }]`.
  - تحقق من وجود القسم والفرعي والمدينة والمنطقة وقيم الخصائص، وإلا 400 بالحقل نفسه.
  - في `translateDomainError` أعد `field` دائماً.
- **ممنوع:** رفض المسودة بسبب حقل **ناقص**. المسودة تقبل النقص.
- **القبول:** الحالات الثلاث تعيد 400 باسم الحقل، ومسودة ناقصة تعيد 201.

---

## طقوس الرفع بين البنود
- لا تنتظر CI بين البنود (CI يعمل على PR وعلى main فقط). لكل بند: اختباره المحدد وtypecheck، ثم رفع، ثم البند التالي مباشرة، مع مزامنة `origin/main` قبل كل بند. لا تنتقل إلى بند قبل رفعه و`git status` نظيف. في النهاية: `pnpm check` كامل ثم PR واحد، وCI أخضر مرة واحدة قبل الدمج.

## التقرير الختامي (في المحادثة وفي `docs/system/reports/phase1-b-market-2026-12-25.md`)
جدول: البند | الحالة (منفّذ / محلولة سابقاً / لم تتكرر / متوقف بسؤال) | الـ commit | اسم اختباره | ملاحظات (وملاحظة مكتبة الـ UI في سوق-3). ثم: رقم الترحيل وملفه (سوق-5) إن وُجد، ما لم يكتمل ولماذا، نتيجة `pnpm check` **حرفياً**، رابط CI، آخر commit، والتزام صريح: «لم أعدّل شيئاً خارج هذه القائمة، ولم أدمج، ولم أحذف بيانات، ولم ألمس docs/ask/ ولا مواصفات أحد».

## قواعد الرفع (إلزامية)

- ارفع بعد كل ملف أو ملفين تعدّلهم، أو بعد كل جزء صغير تخلصه، أيهما أسبق، وبحد أقصى 15 دقيقة. لا رفع لكل سطر.
- لا تنتقل إلى الجزء التالي قبل أن ترفع الجزء الحالي وترى git status نظيفاً. هذه بوابة، لا نصيحة.
- قبل الرفع: typecheck ← manifest-build ← fetch ودمج ← الرفع. البناء والاختبارات الكاملة في المحطات فقط، ولا تؤخر الرفع.
- الدمج وحده لا يستدعي إعادة الجولات. ادمج، وابنِ، وارفع.
- الملف الجديد يُرفع قبل ربطه. العمل الكبير يُقسَّم إلى ملفات صغيرة.
- تعارض في ملف مولّد أو dist: خذ نسخة origin ثم أعد التوليد أو البناء.
- أضف الملفات بأسمائها. لا git add -A ولا force-push.
