/**
 * S-05 — محرر الإعلان بثلاث خطوات ومعاينة (سوق Micro — الموجة 4، أمر
 * wave-4.md الخطوة 4؛ S-05/S-06/S-03/S-07/S-08 و§16/§17/§20): على
 * /market/vendor/new و/market/vendor/listing/:id/edit (عمق يخفي الشريط).
 * الرأس والتقدم والأفعال والتحقق ثم الحفظ ثم الانتقال والانقطاء
 * والملاحظة الإدارية هنا؛ الحالة في marketEditorState.ts والخطوات في
 * ملفاتها (فصل DOC-034 بعد شريط WATCH).
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { fetchAccountSetup, type AccountSetupBasics } from "@/application/network";
import { useLocation, useParams, useSearch } from "wouter";
import { claimPageTitle } from "@/app/navigation";
import { t, tf } from "@/application/market/strings";
import { useNetworkSession } from "@/app/useNetworkSession";
import { ConnectionFailedState, SessionCheckLoading } from "@/components/network/ConnectionFailedState";
import { Notice } from "@/components/primitives";
import { StepProgress } from "@/components/market/EditorControls";
import {
  browseV2Categories,
  marketCategoryProperties,
  marketCities,
  fetchVendorProfile,
  buildEditorCategoryRefs,
  validateListingEditorStep,
  validateListingForSubmitClient,
  type BrowseCategoryNodeDto,
  type MarketCityDto,
  type MarketPropertyRefDto,
  type VendorProfileViewDto,
  type EditorCategoryRefClient,
  type EditorFieldError,
} from "@/application/market";
import {
  buildPreviewCard,
  EditorPreview,
  EditorPublishBar,
  EditorUnavailableView,
} from "./marketEditorPreview";
import { stepOfField } from "./marketEditorMessages";
import { MarketEditorApiError } from "@/application/market";
import { EditorGuestGate, EditorProfileSheet } from "./marketEditorProfile";
import { useBeforeUnloadGuard } from "@/components/forms/useBeforeUnloadGuard";
import { EditorExitSheets, s8Duplicate, s8Limit, type S8SheetState } from "./marketEditorSheets";
import { useMarketEditorState, type SubmitOutcome } from "./marketEditorState";
import { EditorStepOne, effectiveKind } from "./marketEditorFields";
import { EditorStepTwo } from "./marketEditorPricing";
import { EditorStepThree } from "./marketEditorContact";
import { resolveReturnPath } from "@/app/navigationContract";
import { categoryIconByName } from "@/components/market/marketIcons";
import type { ListingEditorInput } from "@/application/market";

/** سوق-79 (إضافة معتمدة 27/12/2026): الشريحة الناقصة النصف — كمية بلا سعر
 * أو سعر بلا كمية — يحذفها الخادم عند حفظ المسودة بصمت (pruneChildrenInput
 * في worker/domain/marketEditorDraft.ts) فلا يعلم المورد. هذا الوسم يعيد
 * لقطة الشرائح إن وُجدت شريحة ناقصة النصف (الفارغة تماماً لا تُنذّر) —
 * اللقطة نفسها تميّز «الضغط الثاني بلا تغيير» فيُنفَّذ كالمعتاد. مُصدَّرة
 * لاختبار حالتها النقية (الفارغة تماماً لا مسار لها من الواجهة). */
export function incompleteTierSnapshot(input: ListingEditorInput): string | null {
  if (!Array.isArray(input.tiers)) return null;
  const incomplete = input.tiers.some(tier => {
    const hasQty = String(tier?.fromQty ?? "").trim() !== "";
    const hasPrice = String(tier?.unitPrice ?? "").trim() !== "";
    return hasQty !== hasPrice;
  });
  return incomplete ? JSON.stringify(input.tiers) : null;
}

export default function MarketEditor() {
  const params = useParams<{ id?: string }>();
  const listingId = params.id ?? null;
  const editMode = listingId !== null;
  const search = useSearch();
  const [location, navigate] = useLocation();
  const { session, loading: sessionLoading, failed, refresh, signIn } = useNetworkSession();
  const editor = useMarketEditorState(listingId);
  const [categories, setCategories] = useState<BrowseCategoryNodeDto[]>([]);
  const [cities, setCities] = useState<MarketCityDto[]>([]);

  /* تعبئة السوق من بيانات الحساب (تكملة M-12 — أمر phase4-final): تُقرأ
   * مرة واحدة للجلسة (لا تعمل للزائر ولا في وضع التعديل) — والقراءة
   * الصامتة الفاشلة تُثبت «وصلت بلا قيم» فلا تنتظر إلى الأبد. */
  const [accountSetup, setAccountSetup] = useState<{ arrived: boolean; basics: AccountSetupBasics | null }>({
    arrived: false,
    basics: null,
  });
  useEffect(() => {
    if (editMode || !session.authenticated) {
      setAccountSetup({ arrived: true, basics: null });
      return;
    }
    fetchAccountSetup()
      .then(setup => setAccountSetup({ arrived: true, basics: setup === null ? null : setup.basics }))
      .catch(() => setAccountSetup({ arrived: true, basics: null }));
  }, [editMode, session.authenticated]);

  const [propertiesByMain, setPropertiesByMain] = useState<Map<number, MarketPropertyRefDto[]>>(new Map());
  const [profile, setProfile] = useState<VendorProfileViewDto | null>(null);
  const [profileSheet, setProfileSheet] = useState(false);

  /* ثم التعبئة نفسها مرة واحدة — بعد وصول المدن وتحميل ملف المورد (وقالبه
   * المحفوظ) وبيانات الحساب؛ للحقول الفارغة وحدها، والمدينة والمنطقة
   * بمطابقة الاسم مع مدن السوق ومناطقها (بلا تطابق يبقى الحقل فارغاً)،
   * وfillFromAccount لا تغيّر dirty فالخروج بعد التعبئة لا يسأل عن الحفظ. */
  const accountFillDone = useRef(false);
  useEffect(() => {
    if (accountFillDone.current) return;
    if (editMode || !accountSetup.arrived || profile === null || cities.length === 0) return;
    accountFillDone.current = true;
    const phone = accountSetup.basics?.ownerPhone ?? "";
    const cityName = accountSetup.basics?.cityName ?? "";
    const areaName = accountSetup.basics?.areaName ?? "";
    const matchCity =
      cityName === ""
        ? undefined
        : cities.find(city => city.nameAr === cityName || city.nameLatin === cityName);
    const matchArea =
      matchCity === undefined || areaName === ""
        ? undefined
        : matchCity.areas.find(area => area.nameAr === areaName || area.nameLatin === areaName);
    editor.fillFromAccount({
      ...(phone !== "" ? { contactPhone: phone } : {}),
      ...(matchCity !== undefined ? { cityId: matchCity.id } : {}),
      ...(matchArea !== undefined ? { areaId: matchArea.id } : {}),
    });
  }, [editMode, accountSetup, profile, cities, editor]);

  const [exitOpen, setExitOpen] = useState(false);
  const [s8, setS8] = useState<S8SheetState | null>(null);
  const [errors, setErrors] = useState<EditorFieldError[]>([]);
  const [publishDone, setPublishDone] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [saving, setSaving] = useState(false);
  /* سوق-10 (المرحلة 1-ب): إعلان فشل الفعل فوق شريط الأزرار — يظهر عند فشل
   * الحفظ/الإرسال غير الخدمي (400 أخطاء حقول تحت الحقول لا هنا) ويُمسح
   * عند كل محاولة جديدة. سوق-79 (إضافة معتمدة 27/12/2026): باب رابع
   * لتنبيه الشريحة الناقصة — إرشاد (المسودة حُفظت) لا فشل فعل. */
  const [actionNotice, setActionNotice] = useState<
    "save-failed" | "publish-failed" | "offline" | "draft-tier" | null
  >(null);
  /* سوق-79: لقطة الشرائح وقت آخر تنبيه — الضغط الثاني بلا تغيير يُنفَّذ. */
  const tierWarned = useRef<string | null>(null);
  const guardArmed = useRef(false);
  const dirtyRef = useRef(false);
  dirtyRef.current = editor.dirty;
  /* ص8 (أمر 29/12/2026): تحديث الصفحة في محرر مملوء يمسح المكتوب كلّه
   * بلا تنبيه (المشكلة 8 في تقرير التجربة الحية) — الحارس المشترك نفسه
   * الذي أضافه PR #485 لنماذج مانج: يسجّل beforeunload فقط مع إدخال
   * لم يُحفظ، ويزول بعد الحفظ؛ لا يمس التنقل الداخلي (حارس سوق-55). */
  useBeforeUnloadGuard(editor.dirty);
  /* سوق-55: المستمع الوحيد يقرأ المراجع — لا يعاد تركيبه أبداً. */
  const exitOpenRef = useRef(false);
  exitOpenRef.current = exitOpen;
  const backTarget = resolveReturnPath(search, "/market/vendor");

  /* الموجة 8 (أمر wave-8.md الخطوة 5 — الوصولية «عنوان صفحة واحد لكل
   * شاشة»): عنوان S-05 الثابت — عناوين الخطوات المتغيرة في h1 نفسها. */
  useEffect(() => {
    claimPageTitle(location, t("mk.doc.editor"));
  }, []);

  /* التحميل: الملف والأقسام والمدن وخصائص كل رئيسي — مرة واحدة للجلسة. */
  useEffect(() => {
    if (!session.authenticated) return;
    fetchVendorProfile()
      .then(setProfile)
      .catch(() => setProfile(null));
    browseV2Categories()
      .then(response => {
        setCategories(response.categories);
        const mains = response.categories.filter(category => category.parentId === null);
        return Promise.all(
          mains.map(main => marketCategoryProperties(main.id).then(list => ({ main, list }))),
        ).then(pairs => {
          const map = new Map<number, MarketPropertyRefDto[]>();
          for (const pair of pairs) map.set(pair.main.id, pair.list);
          setPropertiesByMain(map);
          return null;
        });
      })
      .catch(() => undefined);
    marketCities()
      .then(setCities)
      .catch(() => undefined);
  }, [session.authenticated]);

  /* عند البدء: بلا مورد → ورقة S-03 (وضع البداية)؛ وعند الحد → S-08 حد. */
  useEffect(() => {
    if (profile === null) return;
    if (profile.vendor === null && !editMode) {
      /* تعبئة السوق (أمر phase4-final): انتظر بيانات الحساب أولاً — الاسم
       * المقترح (المشروع ثم المالك ثم اقتراح الخادم) يُدمج قبل فتح ورقة
       * S-03؛ تغييره بعد الفتح يمسح ما اختاره المستخدم فيها. */
      if (!accountSetup.arrived) return;
      if ((profile.suggestedDisplayName ?? "") === "") {
        const suggested = accountSetup.basics?.projectName ?? accountSetup.basics?.ownerName ?? "";
        if (suggested !== "") {
          setProfile(current =>
            current === null ? current : { ...current, suggestedDisplayName: suggested },
          );
          return; /* الورقة تفتح في الدورة التالية والاسم مدموج */
        }
      }
      setProfileSheet(true);
    }
    /* سوق-24 (أمر market-part1): مورد بإصدار شروط قديم والإعلان جديد —
     * ورقة S-03 للموافقة (تعديل المنشور أو إيقافه لا يفتحها). */
    else if (
      !editMode &&
      profile.vendor !== null &&
      /* M-15: المورد المُزال يعود بموافقة جديدة — ورقة S-03 تُعرض له
       * (الخانة داخلها دائماً) وإلا لم يرَ خانة الموافقة قط. */
      (profile.vendor.termsVersion !== profile.terms.version || (profile.vendor.removedAt ?? null) !== null)
    ) {
      setProfileSheet(true);
    } else if (!editMode && profile.activeListings >= profile.activeListingsLimit) {
      setS8({
        open: true,
        kind: "limit",
        activeListings: profile.activeListings,
        duplicateTitle: null,
        duplicateId: null,
      });
    }
  }, [profile, editMode, accountSetup]);

  /* قالب آخر إعلان (قرار 10/§8.5): يُعبأ مرة في حالة المحرر عند أول ملف. */
  useEffect(() => {
    if (profile === null || editMode || editor.info !== null) return;
    editor.seedFromTemplate(profile.lastListingTemplate);
  }, [profile, editMode, editor.info, editor.seedFromTemplate]);

  const refs = useMemo<Map<number, EditorCategoryRefClient>>(
    () => buildEditorCategoryRefs(categories, propertiesByMain),
    [categories, propertiesByMain],
  );
  const kind = effectiveKind(categories, editor.input.categoryId ?? null, editor.input.kind ?? null);
  const donePhotos = editor.photos.filter(photo => photo.status === "done").length;

  /* حارس رجوع النظام بتغييرات غير محفوظة → S-07 (شعاع تاريخ واحد).
   * سوق-55 (أمر باقي السوق): مستمع واحد مدى حياة المحرر يقرأ dirtyRef
   * وexitOpenRef — كان الأثر يعتمد على exitOpen فتغيّره («أكمل التعديل»)
   * يزيل المستمع ولا يعيد تركيبه بسبب guardArmed، فلا يظهر التحذير إلا
   * مرة واحدة. وتسليح الحارس في أثر مستقل عند أول dirty، ويُسلَّم عند
   * الحفظ أو الخروج المقصود (dirty عاد صفراً) فلا يُدفع أثر ثانٍ فوق
   * أثر الحارس القائم. */
  useEffect(() => {
    const onPop = () => {
      /* سوق-3/2.1.12 (تصليح محطة CI): رجوعٌ وصل لأثر الحارس نفسه ليس
       * رجوع المستخدم — إنما ورقة داخل المحرر استهلكت أثر تاريخها عند
       * إغلاقها البرمجي (الرجوع المؤجل في MarketSheet يسقط على أثرنا)،
       * ففتح حوار «لديك تغييرات لم تُحفظ.» بعده يجعل حفظ أي ورقة (شريحة
       * أو خيار) يفجّر الحوار فور إغلاقها. رجوع المستخدم الحقيقي يعبر
       * أثر الحارس إلى ما تحته — وحده يفتح الحوار. */
      if (window.history.state?.marketEditorGuard === true) return;
      if (dirtyRef.current && !exitOpenRef.current) {
        window.history.pushState({ marketEditorGuard: true }, "");
        setExitOpen(true);
      }
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  /* تسليح الحارس عند أول تغييرات — وتسليمه عند الحفظ أو الخروج المقصود. */
  useEffect(() => {
    if (!editor.dirty) {
      guardArmed.current = false;
      return;
    }
    if (guardArmed.current) return;
    guardArmed.current = true;
    if (window.history.state?.marketEditorGuard !== true) {
      window.history.pushState({ marketEditorGuard: true }, "");
    }
  }, [editor.dirty]);

  /* سوق-56 (أمر باقي السوق): الخطوة في الرابط (?step=) — تُقرأ عند الفتح
   * (نص أو خارج 1-4 → الخطوة 1) وتُكتب عند تغيرها بreplace، فالرجوع من
   * المعاينة يعيد إلى الخطوة نفسها وكل البيانات (المحرر يعيد تحميلها من
   * مسودة الخادم). */
  useEffect(() => {
    const parsed = Number(new URLSearchParams(search).get("step"));
    editor.setStep(parsed === 4 ? 4 : parsed === 2 || parsed === 3 ? parsed : 1);
  }, []);
  useEffect(() => {
    const target = new URLSearchParams(search);
    if (editor.step === 1) target.delete("step");
    else target.set("step", String(editor.step));
    const qs = target.toString();
    /* المسار بلا استعلامه القديم (قد يضمه location في بعض البيئات)
     * فلا يتكدس ?step= فوق ?step=. */
    const basePath = location.split("?")[0]!;
    const nextUrl = qs === "" ? basePath : `${basePath}?${qs}`;
    if (nextUrl !== `${basePath}${window.location.search}`) {
      navigate(nextUrl, { replace: true });
    }
  }, [editor.step]);

  /* سوق-57: فتح من «أكمل الإعلان» (?complete=1) — أول خطوة ناقصة تُفتح
   * تلقائياً بعد جاهزية المسودة والمراجع (مرة واحدة). */
  const completeJumpDone = useRef(false);
  useEffect(() => {
    if (completeJumpDone.current || new URLSearchParams(search).get("complete") !== "1") return;
    if (editor.info === null || refs.size === 0) return;
    completeJumpDone.current = true;
    for (const step of [1, 2, 3] as const) {
      if (validateListingEditorStep(editor.input, refs, donePhotos, step).length > 0) {
        editor.setStep(step);
        return;
      }
    }
  }, [editor.info, refs, editor.input, editor, donePhotos, search]);

  /* «التالي»: تحقق الخطوة الحالية ← حفظ ← انتقال (الأخطاء تحت الحقول). */
  const next = async () => {
    if (editor.step === 4) return;
    const stepErrors = validateListingEditorStep(editor.input, refs, donePhotos, editor.step);
    if (stepErrors.length > 0) {
      setErrors(stepErrors);
      requestScrollToFirstError();
      return;
    }
    setErrors([]);
    setActionNotice(null);
    setSaving(true);
    try {
      await editor.saveDraft();
      /* سوق-79: شريحة ناقصة النصف لأول مرة في حالتها — المسودة حُفظت
       * (الخادم حذف الشريحة الناقصة وحدها) والشاشة تبقى مفتوحة بتنبيه
       * الكتالوج؛ الضغط الثاني بلا تغيير يمر كالمعتاد. */
      const snapshot = incompleteTierSnapshot(editor.input);
      if (snapshot !== null && snapshot !== tierWarned.current) {
        tierWarned.current = snapshot;
        setActionNotice("draft-tier");
        return;
      }
      editor.setStep(current => (current === 4 ? 4 : ((current + 1) as 1 | 2 | 3 | 4)));
    } catch (error) {
      /* سوق-10: فشل الحفظ لم يعد صامتاً ولا ينتقل — 400 أخطاء حقول تحت
       * الحقول، وغيره إعلان فوق شريط الأزرار (الانقطاع نصه الخاص). */
      if (error instanceof MarketEditorApiError && error.status === 400) {
        setErrors(error.errors);
        requestScrollToFirstError();
      } else {
        setActionNotice(!navigator.onLine ? "offline" : "save-failed");
      }
    } finally {
      setSaving(false);
    }
  };

  const requestScrollToFirstError = () => {
    window.setTimeout(() => {
      const first = document.querySelector<HTMLElement>('[data-testid^="market-field-error"]');
      first?.scrollIntoView({ block: "center" });
      first?.focus?.();
    }, 0);
  };

  /* «احفظ كمسودة»: بلا تحقق (✓ ثم الإغلاق إلى مساحة المورد) — سوق-10:
   * الفشل يُعلن ولا يُغلق المحرر ولا يُنتقل (كان بلا catch أصلاً). */
  const saveDraftAndClose = async () => {
    setActionNotice(null);
    setSaving(true);
    try {
      await editor.saveDraft();
      /* سوق-79: الشاشة تبقى مفتوحة بتنبيه الشريحة الناقصة (المسودة حُفظت
       * وباقيها سليم) — والضغط الثاني بلا تغيير يحفظ ويخرج. */
      const snapshot = incompleteTierSnapshot(editor.input);
      if (snapshot !== null && snapshot !== tierWarned.current) {
        tierWarned.current = snapshot;
        setActionNotice("draft-tier");
        return;
      }
    } catch (error) {
      if (error instanceof MarketEditorApiError && error.status === 400) {
        setErrors(error.errors);
        requestScrollToFirstError();
      } else {
        setActionNotice(!navigator.onLine ? "offline" : "save-failed");
      }
      return;
    } finally {
      setSaving(false);
    }
    editor.closeEditor();
    navigate("/market/vendor?tab=drafts");
  };

  /* رجوع رأس الصفحة: خطوة سابقة أو خروج (بتغييرات → S-07). */
  const back = () => {
    if (editor.step > 1) {
      editor.setStep(current => (current - 1) as 1 | 2 | 3 | 4);
      setErrors([]);
      return;
    }
    if (editor.dirty) {
      setExitOpen(true);
      return;
    }
    editor.closeEditor();
    navigate(backTarget);
  };

  /* الإرسال (S-06): تحقق كامل (نقص خطوة سابقة ينتقل إليها) ثم الحالات. */
  const publish = async () => {
    const allErrors = validateListingForSubmitClient(editor.input, refs, donePhotos);
    if (allErrors.length > 0) {
      setErrors(allErrors);
      /* نقص خطوة سابقة: ينتقل إليها والأخطاء ظاهرة (S-06). */
      editor.setStep(stepOfField(allErrors[0].field));
      requestScrollToFirstError();
      return;
    }
    setSaving(true);
    setActionNotice(null);
    const outcome: SubmitOutcome = await editor.publish();
    setSaving(false);
    if (outcome.kind === "ok") {
      setPublishDone(true);
      /* الموجة 5 + سوق-14: الإغلاق إلى S-01 على تبويب الحالة الجديدة —
       * الموثوق برقم متحقق «منشورة» وغيره «قيد المراجعة». */
      window.setTimeout(() => navigate(`/market/vendor?tab=${canPublishNow ? "published" : "review"}`), 600);
    } else if (outcome.kind === "validation") {
      /* سوق-10: رد 400 عند الإرسال — أخطاء الحقول تحت الحقول والانتقال إلى
       * خطوة أولها (كما نقص خطوة سابقة في S-06). */
      setErrors(outcome.errors);
      editor.setStep(stepOfField(outcome.errors[0]?.field ?? "title"));
      requestScrollToFirstError();
    } else if (outcome.kind === "duplicate") {
      setS8(s8Duplicate(outcome.title, outcome.id));
    } else if (outcome.kind === "limit") {
      setS8(s8Limit(profile?.activeListings ?? 0));
    } else if (outcome.kind === "terms") {
      /* سوق-24: إصدار الشروط تغيّر — افتح ورقة الموافقة. */
      setProfileSheet(true);
    } else if (outcome.kind === "unavailable") {
      setUnavailable(true);
    } else if (outcome.kind === "failed" || outcome.kind === "offline") {
      /* سوق-10: الفشل والانقطاع يُعلنان فوق شريط الأزرار — لا صمت. */
      setActionNotice(outcome.kind === "offline" ? "offline" : "publish-failed");
    }
  };

  /* الضيف: بوابة الدخول (في marketEditorProfile.tsx) ثم العودة للمكان.
   *
   * المرحلة 1 (M-01 — أمر 25/12/2026): فحص الجلسة الفاشل ليس «غير مسجل» —
   * شاشة الاتصال قبل بوابة الدخول وفقط بلا جلسة معروفة: انقطاع مؤقت أثناء
   * التحرير لا يضيع النموذج المفتوح؛ وأثناء الفحص حالة تحميل لا بوابة. */
  if (failed && !session.authenticated) {
    return <ConnectionFailedState onRetry={() => void refresh()} />;
  }
  if (sessionLoading) {
    return <SessionCheckLoading />;
  }
  if (!session.authenticated) {
    /* سوق-65: الزائر يعود إلى المسار الذي طلبه (جديد أو تعديل) لا إلى
     * /market/vendor/new دائماً. */
    return <EditorGuestGate onSignIn={() => signIn(location)} />;
  }

  /* «لم يعد متاحاً للتعديل» (S-06) — العرض في marketEditorPreview.tsx. */
  if (unavailable) {
    return <EditorUnavailableView onBack={() => navigate("/market/vendor")} />;
  }

  const stepTitleKey =
    /* سوق-85 (إصلاح مراجعة الكود): سطر الخطوة «الخطوة X من 3» وحده في
     * الوضعين — «عدّل الإعلان» في h1 لا يتكرر تحته. */
    editor.step === 4 ? "mk.ed.preview" : "mk.ed.step_title";
  const stepNumber = editor.step === 4 ? "3" : String(editor.step);
  /* سوق-14 (أمر market-part1 — المواصفة 3.3): النشر الفوري للموثوق
   * «ورقم متحقق منه» — أرقام الإعلان الحالية مقابل متحققات المورد من
   * رد الملف؛ أي رقم جديد يعرض «أرسل للمراجعة» مع سطر الاتصال للتحقق. */
  const trustedVendor = profile?.vendor?.trustLevel === "trusted";
  const verifiedPhones = profile?.verifiedPhones ?? [];
  const listingPhoneList: string[] = [];
  if (typeof editor.input.contactPhone === "string" && editor.input.contactPhone !== "") {
    listingPhoneList.push(editor.input.contactPhone);
  }
  if (editor.input.whatsappMode === "other" && typeof editor.input.whatsappPhone === "string") {
    if (editor.input.whatsappPhone !== "" && !listingPhoneList.includes(editor.input.whatsappPhone)) {
      listingPhoneList.push(editor.input.whatsappPhone);
    }
  }
  const unverifiedPhone = listingPhoneList.find(phone => !verifiedPhones.includes(phone)) ?? null;
  const canPublishNow = trustedVendor && unverifiedPhone === null;
  /* تعديل إعلان ظاهر (منشور/يحتاج تأكيداً): «احفظ التعديل»/«أرسل التعديل» (3.3). */
  const publishedEdit =
    editMode && (editor.info?.status === "published" || editor.info?.status === "needs_confirm");
  const rejectionReason = editor.info?.rejectionReason ?? null;
  const pendingRevision = editMode && (editor.info?.hasPendingRevision ?? false);

  /* بطاقة المعاينة (S-06) — تُبنى من حالة المحرر نفسها (marketEditorPreview). */
  const previewCard =
    editor.step === 4
      ? buildPreviewCard({
          input: editor.input,
          photos: editor.photos,
          categories,
          cities,
          kind,
          verified: profile?.vendor?.verifiedStatus === "verified",
          listingId: editor.info?.listingId ?? null,
        })
      : null;

  const openPreviewFull = async () => {
    /* سوق-56: المعاينة تحفظ دائماً قبل الفتح وتستعمل المعرّف الراجع من
     * ensureDraft لا editor.info القديم — فتفتح من أول ضغطة على آخر تعديل
     * حتى لإعلان جديد. وفشل الحفظ: رسالة ولا انتقال. وإعلان جديد حُفظت
     * مسودته يُستبدل مساره بمسار التعديل فلا يفتح الرجوع محرراً فارغاً
     * ولا ينشئ إعلاناً ثانياً. */
    setActionNotice(null);
    setSaving(true);
    try {
      const id = await editor.ensureDraft();
      if (!editMode) {
        navigate(`/market/vendor/listing/${id}/edit?step=4`, { replace: true });
      }
      navigate(`/market/listing/${id}?preview=1`);
    } catch (error) {
      if (error instanceof MarketEditorApiError && error.status === 400) {
        setErrors(error.errors);
        requestScrollToFirstError();
      } else {
        setActionNotice(!navigator.onLine ? "offline" : "save-failed");
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="market-editor" data-testid="market-editor">
      <header className="market-editor__head">
        <button type="button" className="market-editor__back" onClick={back} aria-label={t("mk.ed.back")}>
          {t("mk.ed.back")}
        </button>
        <h1 className="market-editor__title">{editMode ? t("mk.ed.h1_edit") : t("mk.ed.h1_new")}</h1>
        {/* سوق-85 (أمر phase4-final): الخطوة نصاً بجانب العنوان بالشكل نفسه. */}
        <p className="market-editor__step">{tf(stepTitleKey, { العدد: stepNumber })}</p>
        <button
          type="button"
          className="market-editor__close"
          onClick={() => (editor.dirty ? setExitOpen(true) : (editor.closeEditor(), navigate(backTarget)))}
          aria-label={t("mk.ed.close")}
        >
          {t("mk.ed.close")}
        </button>
        <StepProgress current={editor.step} />
      </header>

      {editor.offline ? (
        <Notice tone="info" className="market-editor__offline">
          {t("mk.ed.offline_banner")}
        </Notice>
      ) : null}
      {/* سوق-24: شريط تحديث الشروط بجانب ورقة الموافقة. */}
      {profile !== null &&
      !editMode &&
      profile.vendor !== null &&
      profile.vendor.termsVersion !== profile.terms.version ? (
        <Notice tone="info" className="market-editor__terms-note" data-testid="market-editor-terms-banner">
          {t("mk.ed.terms_updated")}
        </Notice>
      ) : null}
      {rejectionReason !== null && editor.step === 1 ? (
        <Notice tone="info" className="market-editor__admin-note">
          {tf("mk.ed.admin_note", { السبب: rejectionReason })}
        </Notice>
      ) : null}
      {pendingRevision && editor.step === 1 ? (
        <Notice tone="info" className="market-editor__revision-note">
          {t("mk.ed.published_stays")}
        </Notice>
      ) : null}
      {editor.saved ? <p className="market-editor__saved">{t("mk.ed.saved")}</p> : null}

      <div className="market-editor__body">
        {editor.step === 1 ? (
          <EditorStepOne
            input={editor.input}
            patch={editor.patch}
            errors={errors}
            photos={editor.photos}
            onPickFiles={files => void editor.pickFiles(files)}
            onRetryPhoto={tileId => void editor.retryPhoto(tileId)}
            onRemovePhoto={tileId => void editor.removePhoto(tileId)}
            onMovePhoto={(tileId, direction) => void editor.movePhoto(tileId, direction)}
            onOpenVendorProfile={() => setProfileSheet(true)}
            categories={categories}
          />
        ) : null}
        {editor.step === 2 ? (
          <EditorStepTwo input={editor.input} patch={editor.patch} errors={errors} kind={kind} />
        ) : null}
        {editor.step === 3 ? (
          <EditorStepThree
            input={editor.input}
            patch={editor.patch}
            errors={errors}
            kind={kind}
            cities={cities}
            summaryMode={(profile?.lastListingTemplate ?? null) !== null && !editMode}
          />
        ) : null}
        {editor.step === 4 && previewCard !== null ? (
          <EditorPreview card={previewCard} onOpenFull={() => void openPreviewFull()} />
        ) : null}
      </div>

      <footer className="market-editor__actions">
        {actionNotice !== null ? (
          /* سوق-10: إعلان فشل الفعل فوق شريط الأزرار — role="alert" من
           * Notice بنبرة الخطأ (R10-B4/F-017). سوق-79: تنبيه الشريحة
           * الناقصة إرشاد (المسودة حُفظت) — نبرة معلومة ونص الكتالوج. */
          <Notice
            tone={actionNotice === "draft-tier" ? "info" : "error"}
            className="market-editor__action-notice"
            data-testid="market-editor-action-notice"
          >
            {actionNotice === "offline"
              ? t("mk.ed.offline_banner")
              : actionNotice === "save-failed"
                ? t("mk.ed.save_failed")
                : actionNotice === "draft-tier"
                  ? t("mk.ed.draft_tier_notice")
                  : t("mk.ed.publish_failed")}
          </Notice>
        ) : null}
        <button
          type="button"
          className="market-editor__save-draft"
          onClick={() => void saveDraftAndClose()}
          disabled={saving}
          data-testid="market-editor-save-draft"
        >
          {t("mk.ed.save_draft")}
        </button>
        {editor.step === 4 ? (
          <EditorPublishBar
            onPublish={() => void publish()}
            publishNow={canPublishNow}
            unverifiedPhone={unverifiedPhone}
            publishedEdit={publishedEdit}
            offline={editor.offline}
            saving={saving}
            publishDone={publishDone}
          />
        ) : (
          <button
            type="button"
            className="market-editor__next"
            onClick={() => void next()}
            disabled={saving}
            data-testid="market-editor-next"
          >
            {t("mk.ed.next")}
          </button>
        )}
      </footer>

      {profile !== null ? (
        <EditorProfileSheet
          profile={profile}
          open={profileSheet}
          onDismiss={() => setProfileSheet(false)}
          onSaved={next => {
            setProfileSheet(false);
            setProfile(next);
          }}
        />
      ) : null}
      <EditorExitSheets
        exitOpen={exitOpen}
        onExitDismiss={() => setExitOpen(false)}
        onExitSaveDraft={() => {
          setExitOpen(false);
          void saveDraftAndClose();
        }}
        onExitDiscard={() => {
          setExitOpen(false);
          editor.closeEditor();
          navigate(backTarget);
        }}
        s8={s8}
        onS8Dismiss={() => setS8(null)}
        onOpenMine={() => {
          setS8(null);
          editor.closeEditor();
          navigate("/market/vendor");
        }}
        onOpenDuplicate={duplicate => {
          setS8(null);
          navigate(`/market/listing/${duplicate}`);
        }}
      />
    </section>
  );
}
