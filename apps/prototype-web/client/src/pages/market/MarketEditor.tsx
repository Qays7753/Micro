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
  readLocalEditorDraft,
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
import { EditorGuestGate, EditorProfileStep } from "./marketEditorProfile";
import { useBeforeUnloadGuard } from "@/components/forms/useBeforeUnloadGuard";
import { EditorExitSheets, s8Duplicate, s8Limit, type S8SheetState } from "./marketEditorSheets";
import { TermsSheet } from "@/components/market/EditorSheets";
import { MarketRowsSkeleton } from "@/components/market/MarketSkeleton";
import { ProfileExitSheet } from "./marketEditorProfileExit";
import { useMarketEditorProfileStep } from "./useMarketEditorProfileStep";
import { classifySaveFailure } from "./marketEditorAutosave";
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
  const [profileArrived, setProfileArrived] = useState(editMode);
  const [termsOpen, setTermsOpen] = useState(false);
  const [profileExitOpen, setProfileExitOpen] = useState(false);
  /* ف33 (أمر «أقسام خارج نماذج المال» 2/1/2027): ملف المورد يكتمل أولاً —
   * الخطوة الأولى (الاسم والهاتف والموافقة) حين يكون الملف ناقصاً، أو
   * الشروط أحدث من الموافقة، أو المورد مُزال الدور فيعود بموافقة جديدة.
   * في وضع التعديل لا يُسأل. وقبل اكتماله لا حفظ ذاتي ولا صور. */
  const needsProfile =
    !editMode &&
    profile !== null &&
    (profile.vendor === null ||
      profile.vendor.termsVersion !== profile.terms.version ||
      (profile.vendor.removedAt ?? null) !== null);
  const editor = useMarketEditorState(listingId, {
    vendorReady: editMode || (profile !== null && !needsProfile),
  });
  /* الخطوة المعروضة: الأولى حتماً حين يجب إكمال الملف، وإلا خطوة المحرر. */
  const step = needsProfile ? 0 : editor.step;

  /* ثم التعبئة نفسها مرة واحدة — بعد وصول المدن وتحميل ملف المورد (وقالبه
   * المحفوظ) وبيانات الحساب؛ للحقول الفارغة وحدها، والمدينة والمنطقة
   * بمطابقة الاسم مع مدن السوق ومناطقها (بلا تطابق يبقى الحقل فارغاً)،
   * وfillFromAccount لا تغيّر dirty فالخروج بعد التعبئة لا يسأل عن الحفظ. */
  const accountFillDone = useRef(false);
  useEffect(() => {
    if (accountFillDone.current) return;
    if (editMode || !accountSetup.arrived || profile === null || cities.length === 0 || needsProfile) return;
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
  }, [editMode, accountSetup, profile, cities, editor, needsProfile]);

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
  /* ص8 (أمر 29/12/2026): تحديث الصفحة في محرر مملوء يمسح المكتوب كلّه
   * بلا تنبيه (المشكلة 8 في تقرير التجربة الحية) — الحارس المشترك نفسه
   * الذي أضافه PR 485 لنماذج مانج: يسجّل beforeunload فقط مع إدخال
   * لم يُحفظ، ويزول بعد الحفظ؛ لا يمس التنقل الداخلي (حارس سوق-55). */
  const profileStep = useMarketEditorProfileStep({
    active: needsProfile && accountSetup.arrived,
    profile,
    accountName: accountSetup.basics?.projectName ?? accountSetup.basics?.ownerName ?? null,
    accountPhone: accountSetup.basics?.ownerPhone ?? null,
    listingPhone: editor.input.contactPhone ?? null,
    patch: editor.patch,
    onSaved: setProfile,
    onComplete: () => editor.setStep(1),
  });
  /* ما كُتب في الخطوة الأولى لم يُحفظ على الخادم بعد — الحارسان (تحديث
   * الصفحة ورجوع النظام) يعدّانه تغييرات غير محفوظة. */
  const unsaved = editor.dirty || (step === 0 && profileStep.typed);
  dirtyRef.current = unsaved;
  useBeforeUnloadGuard(unsaved);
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
    const loadProfile = () =>
      fetchVendorProfile()
        .then(next => {
          setProfile(next);
          setProfileArrived(true);
        })
        .catch(() => {
          setProfile(null);
          /* أثناء الانقطاع تبقى حالة التحميل وعودة الاتصال تعيد القراءة —
           * إلا وكان على الجهاز ما كُتب: يُعرض محفوظاً بشعاع الانقطاع حتى
           * لا يخفى على كاتبه (ف33: لا يضيع ما كُتب). */
          if (navigator.onLine || readLocalEditorDraft() !== null) setProfileArrived(true);
        });
    loadProfile();
    window.addEventListener("online", loadProfile);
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
    return () => window.removeEventListener("online", loadProfile);
  }, [session.authenticated]);

  /* عند البدء: عند الحد → S-08 حد (الخطوة الأولى تُعرض من needsProfile). */
  useEffect(() => {
    if (profile === null || editMode || needsProfile) return;
    if (profile.activeListings >= profile.activeListingsLimit) {
      setS8({
        open: true,
        kind: "limit",
        activeListings: profile.activeListings,
        duplicateTitle: null,
        duplicateId: null,
      });
    }
  }, [needsProfile, profile?.activeListings, profile?.activeListingsLimit, editMode, profile]);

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
    if (editor.step === 0 || editor.step === 1) target.delete("step");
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
    if (editor.info === null || refs.size === 0 || needsProfile) return;
    completeJumpDone.current = true;
    for (const step of [1, 2, 3] as const) {
      if (validateListingEditorStep(editor.input, refs, donePhotos, step).length > 0) {
        editor.setStep(step);
        return;
      }
    }
  }, [editor.info, refs, editor.input, editor, donePhotos, search, needsProfile]);

  /* «التالي»: تحقق الخطوة الحالية ← حفظ ← انتقال (الأخطاء تحت الحقول). */
  /* فشل الحفظ (ف33): سبب الملف يعيد إلى الخطوة الأولى حيث حقوله؛ وانقطاع
   * أو فشل آخر يُعلن فوق شريط الأزرار — لا رسالة عامة لسبب معروف. */
  const announceSaveError = (error: unknown) => {
    const failure = classifySaveFailure(error);
    if (failure === "vendor_profile" || failure === "terms_outdated" || failure === "vendor_removed") {
      /* الملف المحلي قديم — اقرأه من جديد فتُفتح الخطوة الأولى حيث الحقول. */
      fetchVendorProfile()
        .then(setProfile)
        .catch(() => undefined);
      setActionNotice(null);
      return;
    }
    setActionNotice(failure === "offline" ? "offline" : "save-failed");
  };
  /* الحفظ الذاتي فشل لسبب الملف نفسه — الملف يُقرأ من جديد (مرة لكل فشل). */
  const lastAutoFailure = useRef<string | null>(null);
  useEffect(() => {
    if (editor.saveFailed === null) return;
    const key = `${editor.saveFailed}`;
    if (lastAutoFailure.current === key) return;
    lastAutoFailure.current = key;
    if (["vendor_profile", "terms_outdated", "vendor_removed"].includes(key)) {
      fetchVendorProfile()
        .then(setProfile)
        .catch(() => undefined);
      return;
    }
    setActionNotice(key === "offline" ? "offline" : "save-failed");
  }, [editor.saveFailed]);

  const next = async () => {
    if (editor.step === 4 || editor.step === 0) return;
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
        announceSaveError(error);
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
        announceSaveError(error);
      }
      return;
    } finally {
      setSaving(false);
    }
    editor.closeEditor();
    navigate("/market/vendor?tab=drafts");
  };

  /* رجوع رأس الصفحة: خطوة سابقة أو خروج (بتغييرات → S-07). */
  /* إغلاق الخطوة الأولى (ف33): ما كُتب فيها محفوظ على الجهاز (بعد كل
   * تغيير) — فيُقال ذلك وما ينقص في ورقة الخروج؛ ولم يُكتب شيء فيُخرج. */
  const leaveProfileStep = () => {
    if (profileStep.typed) {
      setProfileExitOpen(true);
      return;
    }
    navigate(backTarget);
  };
  const back = () => {
    if (step === 0) {
      leaveProfileStep();
      return;
    }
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
      /* سوق-24: إصدار الشروط تغيّر — الملف يُقرأ من جديد فتُفتح الخطوة
       * الأولى وفيها الموافقة. */
      fetchVendorProfile()
        .then(setProfile)
        .catch(() => undefined);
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

  /* ف33: إعلان جديد ينتظر ملف المورد — مكان المحتوى محجوز بهيكل رمادي
   * هادئ، فلا تمرّ الخطوة الأولى ثم تُستبدل. */
  if (!editMode && !profileArrived) {
    return (
      <div className="micro-route-loading" role="status" data-testid="market-editor-loading">
        <MarketRowsSkeleton rows={3} />
      </div>
    );
  }
  /* الملف لم يصل والاتصال قائم ولا مسودة على الجهاز: يُقال ذلك مع إعادة
   * المحاولة — لا محرر بلا ملف يفشل حفظه. */
  if (!editMode && profile === null && navigator.onLine) {
    return (
      <ConnectionFailedState
        title={t("mk.ed.h1_new")}
        testId="market-editor-profile-failed"
        onRetry={() => {
          setProfileArrived(false);
          fetchVendorProfile()
            .then(next => {
              setProfile(next);
              setProfileArrived(true);
            })
            .catch(() => setProfileArrived(true));
        }}
      />
    );
  }
  /* «لم يعد متاحاً للتعديل» (S-06) — العرض في marketEditorPreview.tsx. */
  if (unavailable) {
    return <EditorUnavailableView onBack={() => navigate("/market/vendor")} />;
  }

  const stepTitleKey =
    /* سوق-85 (إصلاح مراجعة الكود): سطر الخطوة «الخطوة X من 3» وحده في
     * الوضعين — «عدّل الإعلان» في h1 لا يتكرر تحته. */
    step === 4 ? "mk.ed.preview" : "mk.ed.step_title";
  const stepNumber = step === 4 ? "3" : String(step);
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
    step === 4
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
        announceSaveError(error);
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
        <p className="market-editor__step">
          {step === 0 ? t("mk.ed.s3.title") : tf(stepTitleKey, { العدد: stepNumber })}
        </p>
        <button
          type="button"
          className="market-editor__close"
          onClick={() =>
            step === 0
              ? leaveProfileStep()
              : editor.dirty
                ? setExitOpen(true)
                : (editor.closeEditor(), navigate(backTarget))
          }
          aria-label={t("mk.ed.close")}
        >
          {t("mk.ed.close")}
        </button>
        <StepProgress current={step === 0 ? 0 : step} />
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
      {rejectionReason !== null && step === 1 ? (
        <Notice tone="info" className="market-editor__admin-note">
          {tf("mk.ed.admin_note", { السبب: rejectionReason })}
        </Notice>
      ) : null}
      {pendingRevision && step === 1 ? (
        <Notice tone="info" className="market-editor__revision-note">
          {t("mk.ed.published_stays")}
        </Notice>
      ) : null}
      {editor.saved ? <p className="market-editor__saved">{t("mk.ed.saved")}</p> : null}
      {step === 0 && profileStep.restored ? (
        <Notice
          tone="info"
          className="market-editor__profile-restored"
          data-testid="market-editor-profile-restored"
        >
          {t("mk.ed.s3.exit_title")}
          {profileStep.missingLine !== null ? ` ${profileStep.missingLine}` : ""}
        </Notice>
      ) : null}
      {step === 0 && (profile?.vendor?.removedAt ?? null) !== null ? (
        <Notice
          tone="info"
          className="market-editor__profile-restored"
          data-testid="market-editor-vendor-removed"
        >
          {t("mk.ed.vendor_removed")}
        </Notice>
      ) : null}

      <div className="market-editor__body">
        {step === 0 && profile !== null ? (
          <EditorProfileStep
            profile={profile}
            values={profileStep.values}
            phone={profileStep.phone}
            errors={profileStep.errors}
            onChange={profileStep.setValues}
            onPhoneChange={profileStep.setPhone}
            onOpenTerms={() => setTermsOpen(true)}
          />
        ) : null}
        {profileStep.saveError !== null && step === 0 ? (
          <Notice
            tone="error"
            data-testid="market-editor-profile-save-error"
            className="market-editor__action-notice"
          >
            {profileStep.saveError}
          </Notice>
        ) : null}
        {step === 1 ? (
          <EditorStepOne
            input={editor.input}
            patch={editor.patch}
            errors={errors}
            photos={editor.photos}
            onPickFiles={files => void editor.pickFiles(files)}
            onRetryPhoto={tileId => void editor.retryPhoto(tileId)}
            onRemovePhoto={tileId => void editor.removePhoto(tileId)}
            onMovePhoto={(tileId, direction) => void editor.movePhoto(tileId, direction)}
            onOpenVendorProfile={() => {
              fetchVendorProfile()
                .then(setProfile)
                .catch(() => undefined);
            }}
            categories={categories}
          />
        ) : null}
        {step === 2 ? (
          <EditorStepTwo input={editor.input} patch={editor.patch} errors={errors} kind={kind} />
        ) : null}
        {step === 3 ? (
          <EditorStepThree
            input={editor.input}
            patch={editor.patch}
            errors={errors}
            kind={kind}
            cities={cities}
            summaryMode={(profile?.lastListingTemplate ?? null) !== null && !editMode}
          />
        ) : null}
        {step === 4 && previewCard !== null ? (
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
        {step === 0 ? (
          /* الخطوة الأولى (ف33): زر واحد «تابع» في مكان الزر الرئيسي نفسه —
           * يتحقق ثم يحفظ الملف ثم ينقل إلى الإعلان. */
          <button
            type="button"
            className="market-editor__next"
            onClick={() => void profileStep.submit()}
            disabled={profileStep.saving}
            data-testid="market-editor-profile-continue"
          >
            {t("mk.ed.s3.continue")}
          </button>
        ) : (
          <button
            type="button"
            className="market-editor__save-draft"
            onClick={() => void saveDraftAndClose()}
            disabled={saving}
            data-testid="market-editor-save-draft"
          >
            {t("mk.ed.save_draft")}
          </button>
        )}
        {step === 4 ? (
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
        <TermsSheet
          open={termsOpen}
          version={profile.terms.version}
          sections={profile.terms.sections}
          onDismiss={() => setTermsOpen(false)}
        />
      ) : null}
      <ProfileExitSheet
        open={profileExitOpen}
        missingLine={profileStep.missingLine}
        onFinishNow={() => setProfileExitOpen(false)}
        onLeave={() => {
          setProfileExitOpen(false);
          navigate(backTarget);
        }}
      />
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
