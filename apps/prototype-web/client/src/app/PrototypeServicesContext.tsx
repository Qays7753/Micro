/**
 * Composition root: React receives application services, never the IndexedDB adapter itself.
 *
 * M6.1 (المرحلة ٦ — جرد الحذف): أُزيلت خدمات مانج المالية القديمة كلها من
 * جذر التركيب مع مجالاتها (قرار D-1/D-7 — التخزين المحلي لم يعد مصدر بيانات
 * ماليًا). الباقي: خدمات التطبيق المحفوظة (المالك والتفضيلات ومسودات النماذج
 * وسجل اسأل) وبيت تقديرات أدواتي (T01) وخدمة النقل المحروسة على العائلات
 * الخمس الباقية.
 */
import {
  createContext,
  useCallback,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
/* المجموعة ٥ (عقد ٣٦): مسودات النماذج الطويلة — خارج اللقطة، بلا أثر مالي. */
import { FormDraftService } from "@/application/drafts/formDraftService";
import { AskHistoryService } from "@/application/ask";
/* EXE-014 (D-034 — أمانة الحزمة): خدمات النقل والاستعادة تُحمَّل عند الحاجة
 * فقط — النوع هنا فقط (import type) فلا يسحب الوحدة إلى حزمة الدخول. */
import type { LocalTransferService } from "@/application/transfers/localTransferService";
import { PreferenceService } from "@/application/preferences/preferenceService";
import { ProfileService } from "@/application/profile/profileService";
import { OwnerProfileService } from "@/application/owner/ownerProfileService";
import { CostEstimateService } from "@/application/estimates/costEstimateService";
import type { PlanningCalculationLifecycleService } from "@/application/estimates/planningCalculationLifecycle";
import { createBrowserLocalStore } from "@/storage/local/createBrowserLocalStore";
/* EX-D23 (M6 — 2026-11-14): حارس الوضع المتصل-فقط حول المخزن الوحيد — معطل
 * بنيويًا حتى قرار المشغل؛ كتابة/تصدير/استرداد اليوم كما هي حرفيًا. */
import { guardLocalStoreForOnlineMode, refreshManageOnlineMode } from "@/app/manageOnlineGuard";
import type { PrototypeLocalStore } from "@/storage/local/types";

type PrototypeServices = {
  profiles: ProfileService;
  /* المجموعة ١ (ملف المالك): هوية محلية مستقلة — لا مزود خارجي ولا مزامنة. */
  ownerProfile: OwnerProfileService;
  preferences: PreferenceService;
  /* المجموعة ٥ (عقد ٣٦): مسودات النماذج الطويلة. */
  formDrafts: FormDraftService;
  /* الملحق §10.2-7-2 (قرار المالك 2026-11-22 — DOC-041/WS-251): سجل اسأل
   * المحلي النصي عند منفذ التخزين (نمط مسودات النماذج) — الخدمة تُركّب
   * هنا كالمعتاد والصفحة تستهلكها من مفسر الخدمات. */
  askHistory: AskHistoryService;
  /* EXE-014: تُوفَّر عند اكتمال التحميل الخامل — null يعني «جارٍ التجهيز»،
   * ومستهلكها الوحيد (الإعدادات) يعلن ذلك بصدق لا بفشل صامت. */
  transfers: LocalTransferService | null;
  costEstimates: CostEstimateService;
  /* S10 (DOC-019 / UNIT-031/032): دورة حساب T01 المحفوظ كسولة — التحميل
   * الديناميكي يخرج دومين التخطيط من كومة الإقلاع؛ null تعني «جارٍ
   * التجهيز» (نمط transfers نفسه) لا فشلًا صامتًا — مستهلكها الوحيد
   * (الحاسبة الكسولة) يعلن ذلك بصدق ويعيد المحاولة عند اكتماله. */
  planningCalculations: PlanningCalculationLifecycleService | null;
  dataVersion: number;
  notifyDataChanged: () => void;
};

const PrototypeServicesContext = createContext<PrototypeServices | undefined>(undefined);

const CROSS_TAB_CHANNEL = "micro-data-changed";

export function PrototypeServicesProvider({ children }: { children: ReactNode }) {
  const [dataVersion, setDataVersion] = useState(0);
  /* S5-12: نافذة أخرى كتبت بيانات؟ BroadcastChannel ينبّه هذه النافذة فتُحدّث
   * قراءاتها بدل أن تظل تعرض حالة قديمة حتى إعادة التحميل. */
  const channelRef = useRef<BroadcastChannel | null>(null);
  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;
    const channel = new BroadcastChannel(CROSS_TAB_CHANNEL);
    channelRef.current = channel;
    channel.onmessage = () => setDataVersion(version => version + 1);
    return () => {
      channel.close();
      channelRef.current = null;
    };
  }, []);
  /* S02-B (SH-04 — UNIT-042): تقاعد سجل القفل المحلي مرة واحدة عند أول تركيب —
   * بيئة فُعِّل فيها القفل سابقًا تفتح دون غطاء (البوابة حُذفت مع مكوّنها)
   * وتُنظَّف مادة PIN بمعروف؛ فشل التنظيف حادثة تشخيصية آمنة لا يحبس
   * المستخدم ولا يمحو بياناته ولا يوقف الإقلاع. التحميل كسول كخدمات الإقلاع
   * كلها (بروتوكول FIN-001/OPS-003 للميزانية: لا ينام في كومة الإقلاع). */
  useEffect(() => {
    void import("@/application/security").then(module => {
      void module.retireLocalLockRecord(singletonStore);
    });
    /* EX-D23 (M6): قراءة وضع القطع مرة عند الإقلاع — فشل القراءة يعني
     * «محلي» (الواقع الحالي)؛ لا أثر إطلاقًا قبل قرار المشغل. */
    void refreshManageOnlineMode();
  }, []);
  const notifyDataChanged = useCallback(() => {
    setDataVersion(version => version + 1);
    channelRef.current?.postMessage("changed");
  }, []);
  /* EXE-014 (D-034): خدمات النقل والاستعادة تُحمَّل ديناميكيًا بعد الإقلاع —
   * كومة الترحيل والتحقق كبيرة ولا يحتاجها مسار الإقلاع؛ تُبنى فوق المخزن
   * نفسه فور جاهزيتها ولا يُعاد بناؤها عند تحديث dataVersion. */
  const [transferService, setTransferService] = useState<LocalTransferService | null>(null);
  useEffect(() => {
    let active = true;
    void import("@/application/transfers/localTransferService").then(module => {
      if (!active) return;
      setTransferService(new module.LocalTransferService(singletonStore));
    });
    return () => {
      active = false;
    };
  }, []);
  /* S10 (DOC-019 / UNIT-031/032 — ميزانية الحزمة): دورة حساب T01 المحفوظ
   * تُحمّل ديناميكيًا بعد الإقلاع فوق المخزن الوحيد؛ تُبنى مرة ولا تُعاد
   * عند تحديث dataVersion. دومين التخطيط وحفظ الحاسبة يخرجان من كومة
   * الإقلاع (سقف gzip المحروس لا يُرفع). */
  const [planningCalculationService, setPlanningCalculationService] =
    useState<PlanningCalculationLifecycleService | null>(null);
  useEffect(() => {
    let active = true;
    void import("@/application/estimates/planningCalculationLifecycle").then(module => {
      if (!active) return;
      setPlanningCalculationService(new module.PlanningCalculationLifecycleService(singletonStore));
    });
    return () => {
      active = false;
    };
  }, []);
  /* S5-08 (المجموعة ٦ — البند ٦): الخدمات والمخزن عناصر بلا حالة — تُنشأ مرة
   * واحدة على مستوى الوحدة (singleton)، وdataVersion يعيد تركيب غلاف السياق
   * الرخيص فقط: هوية السياق تتغير فيلتقط التأثيرات المفتاحة على dataVersion
   * التحديث، وهويات الخدمات الداخلية تبقى مستقرة فلا يُعاد بناء الخدمات عند
   * كل كتابة، ويبقى المخزن واحدًا فوق الاتصال المخزَّن (S5-07). */
  const services = useMemo<PrototypeServices>(
    () => ({
      ...singletonServices,
      transfers: transferService,
      /* R1-F2 (مراجعة S10): الخدمة الكسولة داخل الاعتماديات — بدونه يظل
       * قيمة السياق مخزنة مؤقتًا عند null بعد اكتمال التحميل الديناميكي
       * فلا ترى الحاسبة خدمتها أبدًا. */
      planningCalculations: planningCalculationService,
      dataVersion,
      notifyDataChanged,
    }),
    [transferService, planningCalculationService, dataVersion, notifyDataChanged],
  );
  return <PrototypeServicesContext.Provider value={services}>{children}</PrototypeServicesContext.Provider>;
}

/* مجموعة الخدمات الواحدة — تُبنى مرة عند تحميل الوحدة. الخدمات كلها بلا حالة
 * (حقول قراءة فقط في منشئاتها) فلا حالة مشتركة تُفسد بين الأسطح.
 * EXE-014: المخزن نفسه عنصر وحيد معلن — خدمات النقل الخاملة تُبنى فوقه
 * لاحقًا فترى البيانات نفسها لا نسخة ثانية. */
const singletonStore = guardLocalStoreForOnlineMode(createBrowserLocalStore());
function createServices(): Omit<
  PrototypeServices,
  "dataVersion" | "notifyDataChanged" | "transfers" | "planningCalculations"
> {
  const store = singletonStore;
  return {
    profiles: new ProfileService(store),
    ownerProfile: new OwnerProfileService(store),
    preferences: new PreferenceService(store),
    formDrafts: new FormDraftService(store),
    askHistory: new AskHistoryService(store),
    costEstimates: new CostEstimateService(store),
  };
}

const singletonServices = createServices();

/* FIN-002 (WS-174 — Wave 2، سابقة EXE-014/D-034): موّرد المخزن الوحيد للأسطح
 * التي تبني خدمةً محمّلة ديناميكيًا بمعرّفها الخاص عند أول فتح — الخدمة نفسها
 * لا تُسجَّل في هذا السياق أبدًا (لا تضاف إلى PrototypeServices ولا تُبنى هنا)
 * فلا تدخل كومة الإقلاع؛ الصفحة تستورد النوع فقط وتستدعي الوحدة بـimport().
 * الصفحات لا تلمس التخزين مباشرة (حدود الطبقات) — تطلبها من جذر التركيب. */
export function getPrototypeLocalStore(): PrototypeLocalStore {
  return singletonStore;
}

export function usePrototypeServices() {
  const context = useContext(PrototypeServicesContext);
  if (!context) throw new Error("usePrototypeServices must be used inside PrototypeServicesProvider");
  return context;
}
