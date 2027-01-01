import {
  ArrowRight,
  ChevronLeft,
  CircleUserRound,
  SlidersHorizontal,
  WalletCards,
  Wrench,
} from "lucide-react";
import { type ChangeEvent, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useLocation } from "wouter";
import { useReturnPath } from "@/app/useReturnNavigation";
import { withReturnTo } from "@/app/navigationContract";
import { getPrototypeLocalStore, usePrototypeServices } from "@/app/PrototypeServicesContext";
import { businessDateFromTimestamp, formatLocalDate } from "@/presentation/formatters";
/* M6.1 (المرحلة ٦ — جرد الحذف): بيت «طريقة العمل» انتقل مع مجال الوقت
 * الفعلي المحذوف إلى application/preferences/operatingMode فوق مخزن
 * التفضيلات المحفوظ — نفس سلوك القراءة والحفظ حرفيًا. */
import {
  readOperatingMode,
  saveOperatingMode as saveOperatingModeInPreferencesHouse,
} from "@/application/preferences/operatingMode";
import type { BoundRestoreIntent, TransferSummary } from "@/application/transfers";
/* S17 (DOC-026 / UNIT-044 — SDF-048): بوابة حجم ملف الاستعادة قبل قراءته —
 * من باب النقل العام (نفس البيت المملوك للعقد). */
import { IMPORT_FILE_BYTES_LIMIT_MESSAGE, isWithinImportFileBytes } from "@/application/transfers";
import { DecisionPanel } from "@/components/presentation/DecisionPanel";
import { DateTimeValue, IntegerValue } from "@/components/presentation/DisplayValue";
import { useTheme } from "@/contexts/ThemeContext";
import type { BrowserPersistenceReading } from "@/application/preferences";
import type { OperatingWorkMode } from "@/storage/local/types";
import { localDiagnostics } from "@/application/diagnostics";
/* 4ج — شرط الإطلاق: وجه الخادم لبوابة «ابدأ من جديد» (تصدير بيانات
 * مانج الخادمية ثم مسحها) — نفس باب الشبكة، بلا أي كتابة محلية. */
import { exportAccountMange, resetAccountMange } from "@/application/network";
import { useProjectRestore } from "@/components/settings/useProjectRestore";
/* M-32 (أمر حماية البيانات والتوصيل 26/12/2026): زر مستقل «نزّل نسخة من
 * بيانات مشروعك» في قسم البيانات — قراءة خادمية صرفة تُظهر الزر فقط لمن
 * له مشروع مانج على الخادم (fetchManageProject: 404 = لا مشروع). */
import { fetchManageProject } from "@/application/manage/api";
/* ش4 (أمر المالك 31/12/2026 — DOC-074): مرساة مكان زر «نزّل نسخة من
 * بيانات مشروعك» — رابط صفحة الحساب يفتح مجموعة البيانات ويصل إليها. */
import { SETTINGS_DOWNLOAD_PROJECT_COPY_ANCHOR } from "@/lib/settingsAnchors";

import {
  PHONE_WIPE_CONFIRM_PHRASE,
  SettingsDataProtectionSection,
} from "@/components/settings/SettingsDataProtectionSection";
import {
  SettingsOperatingModeSection,
  modeOptions,
  type OperatingModeState,
} from "@/components/settings/SettingsOperatingModeSection";
import { SettingsAppearanceSection } from "@/components/settings/SettingsAppearanceSection";
import { SettingsAmountVisibilitySection } from "@/components/settings/SettingsAmountVisibilitySection";
/* S03 (UNIT-038/UNIT-039): قسما «ما يقدّمه مشروعك» (تفضيل العرض من مصدره
 * الواحد) و«بيانات المشروع» (محرر الاسم المحروس داخل الإعدادات بعد قرار
 * دمج 038/039). */
import {
  SettingsUsagePreferencesSection,
  type OfferingSelection,
  type OfferingState,
} from "@/components/settings/SettingsUsagePreferencesSection";
import {
  SettingsProjectDataSection,
  type ProjectDataState,
} from "@/components/settings/SettingsProjectDataSection";
import type { OfferingPreference } from "@/application/preferences";

import { Button, type FeedbackKind } from "@/components/primitives";
import { t } from "@/application/profile/strings";
/* أمر «أبلغ عن مشكلة» (30/12/2026): سطر الفهرس (للمسجل وحده) وقسم النموذج. */
import { SettingsProblemReportEntry } from "@/components/settings/SettingsProblemReportEntry";
import { SettingsProblemReportSection } from "@/components/settings/SettingsProblemReportSection";
/* أمر «شاشة اسأل مايكرو» ح7 (31/12/2026 — DOC-079/WS-277): قسم «المساعد الذكي»
 * في مجموعة البيانات — الحالة والأحداث من بيت التطبيق (askSettings). */
import { SettingsAssistantSection } from "@/components/settings/SettingsAssistantSection";
import { AskSettings, askApi } from "@/application/ask";
import { useNetworkSession } from "@/app/useNetworkSession";

/* M6.1 (المرحلة ٦): قسما «فحص البيانات» و«القدرات» أُزيلا مع مانج
 * المالية القديمة (جرد الحذف) — الفهرس ثلاث مجموعات الآن.
 *
 * UXR-06 (F-011): فهرس المجموعات — وصول لا فئات تخزين؛ ثلاث مجموعات
 * تغطي كل إعداد قائم (المشروع/الاستخدام/البيانات والنسخ الاحتياطي)
 * بلا فئة فارغة. */
type SettingsGroupKey = "project" | "usage" | "data" | "problem";
const SETTINGS_GROUPS: ReadonlyArray<{
  key: SettingsGroupKey;
  title: string;
  description: string | null;
  icon: typeof CircleUserRound;
}> = [
  {
    key: "project",
    title: "المشروع",
    description: null,
    icon: CircleUserRound,
  },
  {
    key: "usage",
    title: "الاستخدام",
    description: null,
    icon: SlidersHorizontal,
  },
  {
    key: "data",
    title: "البيانات والنسخ الاحتياطي",
    description: null,
    icon: WalletCards,
  },
];

export default function SettingsPage() {
  const { theme, toggleTheme } = useTheme();
  /* ح7: قسم «المساعد الذكي» — شبكته باب «اسأل»، ومحادثاته مخزن «اسأل» المحلي،
   * والحساب من الجلسة (مثل علامة آخر حساب داخل). */
  const { session } = useNetworkSession();
  const { askHistory } = usePrototypeServices();
  const accountRef = useRef<string | null>(null);
  accountRef.current = session.identity?.email ?? null;
  const assistantSettings = useMemo(
    () =>
      new AskSettings({
        api: askApi,
        history: askHistory,
        account: () => accountRef.current,
      }),
    [askHistory],
  );
  const assistantState = useSyncExternalStore(
    assistantSettings.subscribe,
    assistantSettings.getState,
    assistantSettings.getState,
  );
  useEffect(() => {
    if (session.authenticated) void assistantSettings.load();
  }, [assistantSettings, session.authenticated]);
  const [, navigate] = useLocation();
  /* S1-13: زر رجوع موحد — الأساس بديل قانوني، و?from (من صفحة الأساس) يُحترم. */
  const returnPath = useReturnPath();
  const { transfers, preferences, profiles, formDrafts, dataVersion, notifyDataChanged } =
    usePrototypeServices();
  /* S02-B (SH-04 — UNIT-042، إلغاء المالك المعتمد): بوابة الرمز حُذفت كاملة
   * — لا طلب PIN للتصدير/الاستيراد/التصفير ولا فعل معلق ينتظر رمزًا. حماية
   * البيانات مستقلة عن القفل وتبقى كما هي: المعاينة المراجعة والتأكيد
   * الصريح والنسخة الرجوع الدائمة (S02-A) والتحقق من الملف وحراس المال. */
  /* المجموعة ٥ (التحصين الكامل — نسخ تشخيص محلي خصوصي): أثر
   * النسخ يظهر في موضعه دون فتح طبقة أخرى. */
  const [diagnosticCopyResult, setDiagnosticCopyResult] = useState<null | {
    kind: FeedbackKind;
    message: string;
  }>(null);
  async function copyDiagnosticReport() {
    setDiagnosticCopyResult(null);
    const clipboard = navigator.clipboard;
    if (clipboard === undefined || typeof clipboard.writeText !== "function") {
      setDiagnosticCopyResult({
        kind: "error",
        message: "لا يسمح هذا المتصفح بنسخ التقرير.",
      });
      return;
    }
    try {
      await clipboard.writeText(localDiagnostics.reportText());
      setDiagnosticCopyResult({
        kind: "completion",
        message: "تم نسخ تقرير الأعطال.",
      });
    } catch {
      setDiagnosticCopyResult({
        kind: "error",
        message: "تعذّر نسخ التقرير.",
      });
    }
  }

  /* S02-A (SH-03): حالة النسخة السابقة الدائمة — من قاعدة الحماية عبر
   * readRestoreStatus لا من ذاكرة الصفحة، فتصمد بعد الإغلاق وإعادة
   * التحميل، وتحسم أي نية استبدال معلقة أولًا بصدق. */
  const [rollbackStatus, setRollbackStatus] = useState<{ createdAt: string } | null>(null);
  /* UXR-06 (F-011): الإعدادات فهرس قصير — الاختيار يفتح مجموعته ويعود
   * للفهرس؛ تجمع الوظائف القائمة فقط بلا فئة فارغة ولا إعداد مالي جديد.
   * «الدقة والإعدادات المالية» لا مجموعة لها عمدًا: لا وظيفة قائمة تسكنها،
   * والقائمة تمنع الفئة الفارغة (عقد SET). */
  /* ش4 (أمر المالك 31/12/2026 — DOC-074): فتح الإعدادات بمرساة زر «نزّل
   * نسخة من بيانات مشروعك» (من رابط جلسات الأجهزة) يفتح مجموعة البيانات
   * مباشرة بلا ضغط على الفهرس. */
  const [activeGroup, setActiveGroup] = useState<SettingsGroupKey | null>(() =>
    window.location.hash === `#${SETTINGS_DOWNLOAD_PROJECT_COPY_ANCHOR}` ? "data" : null,
  );
  /* Wave 4.2 — P-4.2-3 (T2): القسم الموحد «البيانات والنسخ الاحتياطي» —
   * الطبقتان القديمتان دُمجتا في قسم واحد مفتوح افتراضيًا؛ إشعارات التخزين
   * تفتحه ليُرى أثرها (السلوك القائم محفوظ). القيمة المجهولة تُهمل. */
  const [dataSectionOpen, setDataSectionOpen] = useState(true);
  /* ش4: المرساة نفسها — حين تكون مجموعة البيانات مفتوحة والرابط يحمل
   * المرساة يُومض التمرير إلى مكان الزر (بلا قفزة إن لم يوجد العنصر بعد). */
  useEffect(() => {
    if (activeGroup !== "data" || window.location.hash !== `#${SETTINGS_DOWNLOAD_PROJECT_COPY_ANCHOR}`) {
      return;
    }
    document.getElementById(SETTINGS_DOWNLOAD_PROJECT_COPY_ANCHOR)?.scrollIntoView?.({ block: "start" });
  }, [activeGroup]);
  const [persistence, setPersistence] = useState<BrowserPersistenceReading | null>(null);
  /* ٥.٧: حالة النسخة المُتحققة وبوابة «ابدأ من جديد». */
  const [lastExport, setLastExport] = useState<string | null>(null);
  /* O-001: مفتاح تذكير النسخة الدوري — مفعّل افتراضيًا وقابل للإطفاء بهدوء. */
  const [backupReminder, setBackupReminder] = useState<boolean | null>(null);
  const [currentSummary, setCurrentSummary] = useState<TransferSummary | null>(null);
  /* س1 (أمر دفعة السيرفر 30/12/2026): مرحلة phonePending — مسح الخادم نجح
   * وفشل تنظيف هذا الهاتف؛ إعادة المحاولة تعيد تنظيف الهاتف وحده ولا يُعاد
   * مسح الخادم (الرسالة تقول ذلك بصراحة). */
  const [resetFlow, setResetFlow] = useState<
    | { phase: "idle" }
    | { phase: "exporting" }
    | { phase: "confirm" }
    | { phase: "phonePending" }
    | { phase: "done" }
  >({ phase: "idle" });
  const [resetNameConfirmation, setResetNameConfirmation] = useState("");
  /* 4ج: هضم تصدير بيانات مانج الخادمية — يملؤه المسار عند بدء البوابة
   * (null = لا مشروع مانج على الخادم فالمسح محلي فقط)، ويقفل مسح الخادم
   * على الحالة نفسها التي رآها المستخدم (هضم مُتحقق داخل معاملة الحذف). */
  const [mangeResetDigest, setMangeResetDigest] = useState<string | null>(null);
  /* M-32: هل للجلسة مشروع مانج على الخادم؟ unknown = لم يُحسم بعد أو بلا
   * اتصال — الزر لا يظهر إلا لمن له مشروع فعلاً (القراءة عند فتح الصفحة).
   * لا تخزين محلي هنا (قراءة شبكة صرفة كما هي). */
  const [serverManageProject, setServerManageProject] = useState<"unknown" | "yes" | "no">("unknown");
  useEffect(() => {
    let active = true;
    setServerManageProject("unknown");
    fetchManageProject()
      .then(() => {
        if (active) setServerManageProject("yes");
      })
      .catch(() => {
        /* 404 = لا مشروع مانج؛ 401 = غير موثق؛ الفشل الشبكي كذلك — كلها
         * «لا زر» بلا رسالة (القراءة استطلاعية خلف الصفحة لا فعل مستخدم). */
        if (active) setServerManageProject("no");
      });
    return () => {
      active = false;
    };
  }, [dataVersion]);
  useEffect(() => {
    let active = true;
    void preferences.readBrowserPersistence().then(value => {
      if (active) setPersistence(value);
    });
    void preferences.readLastVerifiedExport().then(value => {
      if (active && value.ok) setLastExport(value.exportedAt);
    });
    void preferences.readBackupReminderEnabled().then(value => {
      if (active && value.ok) setBackupReminder(value.enabled);
    });
    /* EXE-014 (D-034): خدمات النقل تُحمَّل خاملًا — يُنتظر جاهزيتها قبل
     * قراءة ملخص البيانات الحالية. */
    if (!transfers) return;
    void transfers.createExport().then(value => {
      if (active && value.ok) {
        const serialized = JSON.stringify(value.value, null, 2);
        const prepared = transfers.prepareImport(serialized);
        if (prepared.ok) setCurrentSummary(prepared.value.summary);
      }
    });
    /* S02-A: النسخة السابقة الدائمة تُقرأ من قاعدة الحماية — بعد أي إعادة
     * تحميل تظل ظاهرة، وأي نية معلقة تُحسم أولًا بصدق. */
    void transfers.readRestoreStatus().then(value => {
      if (active && value.ok) {
        setRollbackStatus(
          value.value.rollbackCreatedAt ? { createdAt: value.value.rollbackCreatedAt } : null,
        );
      }
    });
    return () => {
      active = false;
    };
  }, [preferences, transfers, dataVersion]);
  const inputRef = useRef<HTMLInputElement>(null);
  /* أمر «استرجاع المشروع» (1/1/2027): اختيار ملف نسخة بيانات المشروع ثم
   * معاينته واسترجاعه — الحالة في useProjectRestore، والشاشة في قسم البيانات. */
  const restoreInputRef = useRef<HTMLInputElement>(null);
  const projectRestore = useProjectRestore(notifyDataChanged);
  const [preview, setPreview] = useState<BoundRestoreIntent | null>(null);
  /* S3-11: الإشعار يُعرض داخل القسم الذي أنتجه — لا في أسفل صفحة بطول ٨٤١ سطرًا. */
  const [notice, setNotice] = useState<{
    kind: FeedbackKind;
    text: string;
    section: "storage" | "mode";
  } | null>(null);
  /* جولة الاستئناف (استدلال QA حي): إشعارات التخزين (نجاح التصدير، رفض التلاعب،
   * معاينة الاستيراد) تُعرض داخل طبقة «البيانات والنسخ الاحتياطي» المطوية أصلًا —
   * فتُفتح الطبقة مع كل إشعار تخزين حتى لا يبقى الأثر غير مرئي للمستخدم. */
  const toggleBackupReminder = () => {
    const next = !backupReminder;
    setBackupReminder(next);
    void preferences.saveBackupReminderEnabled(next).then(result => {
      if (!result.ok) {
        setBackupReminder(!next);
        setStorageNotice("error", result.message);
        return;
      }
      notifyDataChanged();
    });
  };
  const setStorageNotice = (kind: FeedbackKind, text: string) => {
    setNotice({ kind, text, section: "storage" });
    /* جولة الاستئناف: إشعار التخزين يفتح طبقة البيانات المطوية أصلًا —
     * فلا يبقى الأثر غير مرئي للمستخدم. */
    setDataSectionOpen(true);
  };
  const setModeNotice = (kind: FeedbackKind, text: string) => setNotice({ kind, text, section: "mode" });
  const [isWorking, setIsWorking] = useState(false);
  const [operatingMode, setOperatingMode] = useState<OperatingModeState>({ phase: "loading" });
  const [selectedMode, setSelectedMode] = useState<"" | OperatingWorkMode>("");
  const [trackingEnabled, setTrackingEnabled] = useState(false);
  const [isSavingOperatingMode, setIsSavingOperatingMode] = useState(false);

  useEffect(() => {
    let active = true;
    setOperatingMode({ phase: "loading" });
    /* M6.1 (المرحلة ٦): القراءة من بيت التفضيلات فوق المخزن الوحيد —
     * نفس السلوك القائم (قراءة عند التركيب ومع كل دورة بيانات). */
    readOperatingMode(getPrototypeLocalStore()).then(result => {
      if (!active) return;
      if (!result.ok) {
        setOperatingMode({ phase: "error", message: result.message });
        return;
      }
      setSelectedMode(result.value.workMode ?? "");
      setTrackingEnabled(result.value.actualTimeTrackingEnabled);
      setOperatingMode({ phase: "ready", value: result.value });
    });
    return () => {
      active = false;
    };
  }, [dataVersion]);

  /* ── S03 (UNIT-039 P3.1/P3.2 — عقد §17): بيانات المشروع — الحالة المستقلة
   * (تحميل/غياب/تعذر/جاهز) من مصدر الهوية الواحد، وأساس النسخة المتوقع من
   * قراءة المحرر نفسه لحد التعديل المحروس (CAS)؛ إعادة القراءة مع كل دورة
   * بيانات (dataVersion) بعد الاستعادة أو التعديل من نافذة أخرى. ── */
  const [projectData, setProjectData] = useState<ProjectDataState>({ phase: "loading" });
  const [isEditingName, setIsEditingName] = useState(false);
  const [editingName, setEditingName] = useState("");
  const [expectedProfileUpdatedAt, setExpectedProfileUpdatedAt] = useState<string | null>(null);
  const [nameError, setNameError] = useState(false);
  const [renameConflict, setRenameConflict] = useState<{
    message: string;
    currentName: string | null;
  } | null>(null);
  const [renameFailed, setRenameFailed] = useState(false);
  const [isRenaming, setIsRenaming] = useState(false);
  const projectNameInputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    let active = true;
    setProjectData(current => (current.phase === "ready" ? current : { phase: "loading" }));
    profiles.load().then(result => {
      if (!active) return;
      if (!result.ok) {
        setProjectData({ phase: "error", message: result.message });
        return;
      }
      if (result.value === null) {
        setProjectData({ phase: "absent" });
        return;
      }
      setProjectData({ phase: "ready", profile: result.value });
    });
    return () => {
      active = false;
    };
    /* dataVersion: إعادة القراءة بعد أي تغيير بيانات موثّق (استعادة/تعديل) —
     * حالة المحرر المفتوح لا تُطمس من تحديث خلفي (stale-while-revalidate). */
  }, [profiles, dataVersion]);

  function beginRename() {
    if (projectData.phase !== "ready") return;
    setEditingName(projectData.profile.activityName);
    setExpectedProfileUpdatedAt(projectData.profile.updatedAt);
    setNameError(false);
    setRenameConflict(null);
    setRenameFailed(false);
    setIsEditingName(true);
  }

  function cancelRename() {
    setIsEditingName(false);
    setNameError(false);
    setRenameConflict(null);
    setRenameFailed(false);
  }

  async function saveRename() {
    if (projectData.phase !== "ready" || expectedProfileUpdatedAt === null) return;
    if (!editingName.trim()) {
      setRenameConflict(null);
      setRenameFailed(false);
      setNameError(true);
      projectNameInputRef.current?.focus();
      return;
    }
    setIsRenaming(true);
    setNameError(false);
    setRenameFailed(false);
    const result = await profiles.rename(editingName, expectedProfileUpdatedAt);
    setIsRenaming(false);
    if (!result.ok) {
      if (result.code === "validation_error") {
        setNameError(true);
        projectNameInputRef.current?.focus();
      } else {
        setRenameFailed(true);
      }
      return;
    }
    if (result.outcome === "conflict") {
      /* عقد §17: الخاسر يتراجع بوعي — الحالة الحالية تُعرض كما هي وأساس
       * النسخة يُحدّث إليها؛ نص المالك يقرر: إعادة الحفظ بوعي أو الإلغاء. */
      setRenameConflict({
        message: result.message,
        currentName: result.profile ? result.profile.activityName : null,
      });
      if (result.profile) {
        setProjectData({ phase: "ready", profile: result.profile });
        setExpectedProfileUpdatedAt(result.profile.updatedAt);
      } else {
        setProjectData({ phase: "absent" });
        setExpectedProfileUpdatedAt(null);
        setIsEditingName(false);
      }
      return;
    }
    setProjectData({ phase: "ready", profile: result.profile });
    setExpectedProfileUpdatedAt(result.profile.updatedAt);
    setRenameConflict(null);
    setRenameFailed(false);
    setIsEditingName(false);
    notifyDataChanged();
  }

  /* S03 (UNIT-039 P3.1): الغياب حالة صادقة مستقلة — مدخل واحد إلى البداية
   * (بوابة الدخول ثم P-01) لا مشروع ثانٍ من الإعدادات (قرار المالك
   * 2026-12-01: شاشة /setup أُلغيت — الملف المحلي يُنشأ صامتًا بالخلفية). */
  function openSetup() {
    navigate("/");
  }

  /* ── S03 (UNIT-038 P3.2): تفضيل ما يقدّمه المشروع — قراءة المصدر الواحد
   * وحفظ الحقل المتغير وحده عبر بوابة الدمج (لا يُسقط غيره). ── */
  const [offeringState, setOfferingState] = useState<OfferingState>({ phase: "loading" });
  const [selectedOffering, setSelectedOffering] = useState<OfferingSelection>("");
  const [isSavingOffering, setIsSavingOffering] = useState(false);
  const [offeringNotice, setOfferingNotice] = useState<{ kind: FeedbackKind; text: string } | null>(null);
  useEffect(() => {
    let active = true;
    preferences.readOfferingPreference().then(result => {
      if (!active) return;
      if (!result.ok) {
        setOfferingState({ phase: "error", message: result.message });
        return;
      }
      setOfferingState({ phase: "ready", value: result.offering });
      setSelectedOffering(result.offering ?? "");
    });
    return () => {
      active = false;
    };
  }, [preferences, dataVersion]);

  async function saveOffering() {
    setIsSavingOffering(true);
    setOfferingNotice(null);
    const value: OfferingPreference = selectedOffering === "" ? null : selectedOffering;
    const result = await preferences.saveOfferingPreference(value);
    setIsSavingOffering(false);
    if (!result.ok) {
      setOfferingNotice({ kind: "error", text: result.message });
      return;
    }
    setOfferingState({ phase: "ready", value: result.offering });
    notifyDataChanged();
    setOfferingNotice({
      kind: "completion",
      text: "حُفظ التفضيل على هذا الجهاز.",
    });
  }

  async function saveOperatingMode() {
    setNotice(null);
    setIsSavingOperatingMode(true);
    /* M6.1 (المرحلة ٦): الحفظ من بيت التفضيلات فوق بوابة الدمج الموحدة —
     * نفس السلوك القائم (حفظ عند الزر بلا تسقط حقول). */
    const result = await saveOperatingModeInPreferencesHouse(getPrototypeLocalStore(), {
      workMode: selectedMode || null,
      actualTimeTrackingEnabled: trackingEnabled,
    });
    setIsSavingOperatingMode(false);
    if (!result.ok) {
      setModeNotice("error", result.message);
      return;
    }
    setOperatingMode({ phase: "ready", value: result.value });
    notifyDataChanged();
    setModeNotice("completion", "حُفظت طريقة العمل على هذا الجهاز.");
  }

  async function exportLocal() {
    await performExportLocal();
  }

  async function performExportLocal() {
    setNotice(null);
    setIsWorking(true);
    /* ٥.٧: تصدير مُتحقق منه — يُعاد تحليل الملف دورة كاملة قبل إعلان جهوزيته. */
    if (!transfers) {
      setIsWorking(false);
      setStorageNotice("error", "جارٍ تجهيز البيانات. حاول بعد قليل.");
      return;
    }
    const result = await transfers.createVerifiedExport();
    setIsWorking(false);
    if (!result.ok) {
      setStorageNotice("error", result.message);
      return;
    }
    const blob = new Blob([JSON.stringify(result.value.file, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `micro-local-${businessDateFromTimestamp(result.value.file.exportedAt)}.json`;
    link.click();
    /* S5-11: الإبطال مؤجل — الإبطال الفوري المتزامن قد يجهض التنزيل في WebKit. */
    globalThis.setTimeout(() => URL.revokeObjectURL(url), 30_000);
    await preferences.markVerifiedExport();
    setLastExport(result.value.file.exportedAt);
    setCurrentSummary(result.value.summary);
    notifyDataChanged();
    setStorageNotice(
      "completion",
      /* MNG-LOCAL-04 (Post-Group 6 Wave 5 / DOC-041): تسمية صادقة لقدر بصمة
       * SHA-256 داخل الملف — تكشف التلف العرضي (نقل/تخزين) فقط، ولا تثبت
       * الأصالة أمام طرف ثالث (لا توقيع بمفتاح مستقل في هذا الإصدار). */
      "النسخة جاهزة. احفظها في مكان آمن خارج هذا الجهاز، فهي تُفقد إن فُقد الجهاز.",
    );
  }

  /* M-32 (أمر حماية البيانات 26/12/2026): زر مستقل «نزّل نسخة من بيانات
   * مشروعك» — تصدير الخادم الموجود (exportAccountMange) بلا مسح وبلا أي
   * خطوة بعده؛ بيانات المستخدم وجلسته كما هي. الفشل (بلا إنترنت) يُظهر
   * رسالة ولا يُنزّل ملفاً فارغاً (لا Blob قبل نجاح الرد). */
  async function downloadManageServerCopy() {
    setNotice(null);
    try {
      const serverExport = await exportAccountMange();
      if (!serverExport.exists || serverExport.digest === undefined) {
        setStorageNotice("error", "لا توجد بيانات مالية محفوظة في هذا الحساب لتنزيلها.");
        return;
      }
      const envelope = serverExport.envelope ?? {};
      const exportedAt =
        typeof envelope["exportedAt"] === "string" ? (envelope["exportedAt"] as string) : null;
      const serverBlob = new Blob([JSON.stringify(envelope, null, 2)], { type: "application/json" });
      const serverUrl = URL.createObjectURL(serverBlob);
      const serverLink = document.createElement("a");
      serverLink.href = serverUrl;
      serverLink.download = `micro-manage-server-${
        (exportedAt !== null ? businessDateFromTimestamp(exportedAt) : null) ??
        businessDateFromTimestamp(new Date().toISOString())
      }.json`;
      serverLink.click();
      /* S5-11: الإبطال مؤجل — الإبطال الفوري المتزامن قد يجهض التنزيل في WebKit. */
      globalThis.setTimeout(() => URL.revokeObjectURL(serverUrl), 30_000);
      setStorageNotice("completion", t("pf.restore.downloaded_notice"));
    } catch {
      setStorageNotice("error", "تعذّر تنزيل النسخة. تحقّق من اتصالك وحاول مرة أخرى. لم تتغير بياناتك.");
    }
  }

  /* ٥.٧: بوابة «ابدأ من جديد» — لا تصفير قبل نسخة مُتحقق منها، ولا استمرار إن فشل التصدير. */
  async function startResetFlow() {
    await performResetFlow();
  }

  async function performResetFlow() {
    setNotice(null);
    if (!transfers) {
      setResetFlow({ phase: "idle" });
      setStorageNotice("error", "جارٍ تجهيز البيانات. حاول بعد قليل.");
      return;
    }
    setResetFlow({ phase: "exporting" });
    const result = await transfers.createVerifiedExport();
    if (!result.ok) {
      setResetFlow({ phase: "idle" });
      setStorageNotice("error", `${result.message} لم تتغير بياناتك. لا يبدأ المسح قبل حفظ نسخة احتياطية.`);
      return;
    }
    const blob = new Blob([JSON.stringify(result.value.file, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `micro-local-${businessDateFromTimestamp(result.value.file.exportedAt)}.json`;
    link.click();
    /* S5-11: الإبطال مؤجل — الإبطال الفوري المتزامن قد يجهض التنزيل في WebKit. */
    globalThis.setTimeout(() => URL.revokeObjectURL(url), 30_000);
    await preferences.markVerifiedExport();
    setLastExport(result.value.file.exportedAt);
    setResetNameConfirmation("");
    /* 4ج — شرط الإطلاق: بيانات مانج على الخادم تُصدَّر وتُنزّل قبل أي مسح —
     * «لا يبدأ المسح قبل نسخة احتياطية ناجحة» تشمل الوجه الخادم أيضاً.
     * لا مشروع على الخادم (exists=false) → مسح الجهاز فقط (الهضم null).
     * فشل النداء يوقف البوابة كلها — لا مسح بلا تصدير خادمي ناجح. */
    setMangeResetDigest(null);
    try {
      const serverExport = await exportAccountMange();
      if (serverExport.exists && serverExport.digest !== undefined) {
        setMangeResetDigest(serverExport.digest);
        const serverBlob = new Blob([JSON.stringify(serverExport.envelope ?? {}, null, 2)], {
          type: "application/json",
        });
        const serverUrl = URL.createObjectURL(serverBlob);
        const serverLink = document.createElement("a");
        serverLink.href = serverUrl;
        serverLink.download = `micro-manage-server-${businessDateFromTimestamp(result.value.file.exportedAt)}.json`;
        serverLink.click();
        globalThis.setTimeout(() => URL.revokeObjectURL(serverUrl), 30_000);
      }
    } catch {
      setResetFlow({ phase: "idle" });
      setStorageNotice(
        "error",
        "تعذّر حفظ نسخة من بياناتك المالية، لذلك لم يبدأ المسح. لم تتغير بياناتك. حاول بعد قليل.",
      );
      return;
    }
    setResetFlow({ phase: "confirm" });
  }

  async function confirmReset() {
    await performReset();
  }

  async function performReset() {
    setNotice(null);
    setIsWorking(true);
    if (!transfers) {
      setIsWorking(false);
      setResetFlow({ phase: "idle" });
      setStorageNotice("error", "جارٍ تجهيز البيانات. حاول بعد قليل.");
      return;
    }
    /* 4ج — شرط الإطلاق: مسح الخادم أولاً (كلمة التأكيد المكتوبة نفسها
     * + الهضم الذي قفل المسح على الحالة المُصدَّرة). فشله يوقف البوابة
     * كلها — لا يُمس الجهاز إلا بعد نظافة الخادم. alreadyClean = نظف
     * سابقاً (إعادة ضغط البوابة بعد نجاح) فمسح الجهاز يكمل. */
    /* س1 (أمر دفعة السيرفر): مسح الخادم يتأكد باسم المشروع المكتوب (يتحقق
     * منه الخادم داخل قفل الصف) + هضم النسخة إن كان للجلسة مشروع خادمي.
     * alreadyClean = نظيف سابقاً فلا يُعاد مسحه. فشل الرفض يوقف البوابة. */
    /* تصحيح ت4 (31/12/2026): لا مشروع على السيرفر — المسح محصور في هذا
     * الهاتف ولا اسم مشروع يتحقق منه الخادم، فالبوابة العبارة الثابتة
     * نفسها (زر معطّل قبلها — وهذا حارس ثانٍ لا يمس شيئاً إن تسلل نداء). */
    if (
      mangeResetDigest === null &&
      serverManageProject !== "yes" &&
      resetNameConfirmation.trim() !== PHONE_WIPE_CONFIRM_PHRASE
    ) {
      setIsWorking(false);
      setResetFlow({ phase: "idle" });
      setStorageNotice("error", `اكتب العبارة «${PHONE_WIPE_CONFIRM_PHRASE}» كما هي للتأكيد. لم يُمسح شيء.`);
      return;
    }
    let serverCleaned = false;
    if (mangeResetDigest !== null || serverManageProject === "yes") {
      try {
        await resetAccountMange({
          confirmName: resetNameConfirmation.trim(),
          exportDigest: mangeResetDigest,
        });
        serverCleaned = true;
        setMangeResetDigest(null);
      } catch (error) {
        setIsWorking(false);
        setResetFlow({ phase: "idle" });
        setStorageNotice(
          "error",
          `${error instanceof Error ? error.message : "تعذر مسح بيانات المشروع على الخادم."} لم تتغير بيانات جهازك. نزّل نسخة جديدة ثم حاول مرة أخرى.`,
        );
        return;
      }
    }
    const result = await transfers.resetAll();
    setIsWorking(false);
    if (!result.ok) {
      /* س1: الخادم مُسح وفشل تنظيف الهاتف — رسالة صادقة وزر إعادة محاولة
       * يعيد تنظيف الهاتف وحده (لا يُعاد مسح الخادم). */
      if (serverCleaned) {
        setResetFlow({ phase: "phonePending" });
        setStorageNotice("error", "مُسحت بيانات المشروع من الخادم، ولم يكتمل المسح من هذا الهاتف.");
        return;
      }
      setResetFlow({ phase: "idle" });
      setStorageNotice("error", result.message);
      return;
    }
    /* S5-03 + المجموعة ٥ (التحصين الكامل): سياسة المسودات المعلنة بعد نجاح التصفير
     * فقط — تُمسح مسودات النماذج والإعداد العابرة؛ ويبقى سجل
     * القفل المحلي كما هو (الحماية لا تُمسح بصامت). فشل مسح المسودات
     * يُعلن صادقًا ولا يرد التصفير.
     * R11 ARCH-012 (2026-10-15): مسح مفاتيح النظام القديم تقاعد مع
     * مهايئه التراثي بقرار مالك موثق (r11-arch012-20261015) — المفاتيح
     * المتروكة في المتصفح تصير خاملة لا تُقرأ أبدًا، ولا مسح تخزين
     * تخريبي وقت التشغيل (ممنوع بالعقد). */
    const cleared = await formDrafts.clearAll();
    setResetFlow({ phase: "done" });
    notifyDataChanged();
    if (!cleared.ok) {
      setNotice({
        kind: "error",
        text: "اكتمل المسح، لكن تعذّر حذف المسودات. افتح النموذج واحذف مسودته.",
        section: "storage",
      });
      setDataSectionOpen(true);
      return;
    }
    /* قرار المالك (2026-12-01 — إزالة شاشة /setup): بعد التصفير نعود إلى
     * البداية؛ الملف المحلي يُنشأ صامتًا بالخلفية عند الإقلاع التالي. */
    navigate("/");
  }

  /* س1: إعادة محاولة تنظيف الهاتف بعد نجاح مسح الخادم — لا يُعاد مسح
   * الخادم (نظيف بالفعل)، ويُكمل مسح الجهاز والمسودات والعودة للبداية. */
  async function retryPhoneCleanup() {
    setNotice(null);
    setIsWorking(true);
    if (!transfers) {
      setIsWorking(false);
      setStorageNotice("error", "جارٍ تجهيز البيانات. حاول بعد قليل.");
      return;
    }
    const result = await transfers.resetAll();
    setIsWorking(false);
    if (!result.ok) {
      setStorageNotice("error", "مُسحت بيانات المشروع من الخادم، ولم يكتمل المسح من هذا الهاتف.");
      return;
    }
    const cleared = await formDrafts.clearAll();
    setResetFlow({ phase: "done" });
    notifyDataChanged();
    if (!cleared.ok) {
      setNotice({
        kind: "error",
        text: "اكتمل المسح، لكن تعذّر حذف المسودات. افتح النموذج واحذف مسودته.",
        section: "storage",
      });
      setDataSectionOpen(true);
      return;
    }
    navigate("/");
  }

  async function chooseImport(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setNotice(null);
    setIsWorking(true);
    try {
      /* S17 (DOC-026 / UNIT-044 — SDF-048): بوابة حدود الموارد تسبق قراءة
       * الملف نفسه — الملف الأكبر من حد الفحص الآمن يُرفض قبل أن يُحمّل إلى
       * الذاكرة، برسالة محددة وبلا أي كتابة. */
      if (!isWithinImportFileBytes(file.size)) {
        setStorageNotice("error", IMPORT_FILE_BYTES_LIMIT_MESSAGE);
        return;
      }
      if (!transfers) {
        setStorageNotice("error", "جارٍ تجهيز البيانات. حاول بعد قليل.");
        return;
      }
      /* S02-A (SH-02): المعاينة مربوطة بالمراجعة — الجيل وبصمة الحالة الحية
       * لحظة العرض؛ التأكيد لا يقبل إلا أمرًا مربوطًا، وتغيّر البيانات بعده
       * يعيد المراجعة ولا يستبدل عملًا أحدث. */
      const prepared = await transfers.prepareRestore(await file.text());
      if (!prepared.ok) {
        setStorageNotice("error", prepared.message);
        return;
      }
      setPreview(prepared.value);
      /* جولة الاستئناف: معاينة الاستيراد تعرض داخل القسم الموحد — نفتحه لتُرى. */
      setDataSectionOpen(true);
    } catch {
      setStorageNotice("error", "تعذر قراءة الملف. بقيت بيانات هذا الجهاز دون تغيير.");
    } finally {
      setIsWorking(false);
    }
  }

  async function confirmImport() {
    if (!preview) return;
    /* S02-B: التأكيد الصريح بعد المراجعة + حماية ٠٤٤ التقنية (النسخة
     * الرجوع الدائمة والسياج) — بلا رمز أبدًا (قرار إلغاء ٠٤٢ المعتمد). */
    await performImport();
  }

  async function performImport() {
    if (!preview) return;
    if (!transfers) {
      setStorageNotice("error", "جارٍ تجهيز البيانات. حاول بعد قليل.");
      return;
    }
    setNotice(null);
    setIsWorking(true);
    const result = await transfers.confirmImport(preview);
    setIsWorking(false);
    if (!result.ok) {
      setStorageNotice("error", result.message);
      return;
    }
    setPreview(null);
    notifyDataChanged();
    /* S02-A (SH-03): النسخة السابقة الدائمة جاهزة — من قاعدة الحماية لا من
     * حالة الصفحة، فطريق الرجوع محفوظ بيد المالك حتى بعد إعادة التحميل. */
    if (transfers) {
      void transfers.readRestoreStatus().then(value => {
        if (value.ok) {
          setRollbackStatus(
            value.value.rollbackCreatedAt ? { createdAt: value.value.rollbackCreatedAt } : null,
          );
        }
      });
    }
    /* S02-A (عقد ٠٤٤ B6): المسودات العابرة عُزلت مع اللقطة القديمة داخل نسخة
     * الرجوع الدائمة — لا تبقى فوق بيانات استُبدلت ولا تضيع بصمت؛ تُسترد
     * مع اللقطة القديمة عند الاسترجاع. */
    setStorageNotice(
      "completion",
      "اكتملت الاستعادة. نسخة بياناتك السابقة محفوظة أدناه، ويمكنك تنزيلها أو استعادتها.",
    );
    /* قرار المالك (2026-12-01 — إزالة شاشة /setup): ملف النسخة بلا ملف
     * مشروع؟ البداية تفتح مشروعك (بوابة الدخول ثم P-01) — والملف المحلي
     * يُنشأ صامتًا بالخلفية عند الإقلاع التالي. */
    if (!result.value.profile) navigate("/");
  }

  /* S02-A (SH-03): تنزيل النسخة السابقة الدائمة — من قاعدة الحماية نفسها،
   * فتُنزَّل حتى بعد إعادة التحميل (نفس آلية التصدير: Blob + رابط مؤجل الإبطال). */
  async function downloadRestoreBackup() {
    if (!transfers) {
      setStorageNotice("error", "جارٍ تجهيز البيانات. حاول بعد قليل.");
      return;
    }
    const rollback = await transfers.readActiveRollback();
    if (!rollback.ok || rollback.value === null) {
      setStorageNotice("error", "لا توجد نسخة سابقة محفوظة على هذا الجهاز.");
      return;
    }
    const blob = new Blob([JSON.stringify(rollback.value.file, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `micro-backup-before-restore-${businessDateFromTimestamp(rollback.value.file.exportedAt)}.json`;
    link.click();
    globalThis.setTimeout(() => URL.revokeObjectURL(url), 30_000);
  }

  /* S02-A (عقد ٠٤٤ B4.4): استرجاع البيانات السابقة — نفس خدمة الاستعادة
   * نفسها: معاينة وأثر وتأكيد، وحماية كاملة للبيانات الحالية التي سيستبدلها
   * الرجوع أيضًا؛ لا استرجاع من مجرد نقرة إشعار. */
  async function startRollbackRestore() {
    if (!transfers) {
      setStorageNotice("error", "جارٍ تجهيز البيانات. حاول بعد قليل.");
      return;
    }
    setNotice(null);
    setIsWorking(true);
    const prepared = await transfers.prepareRollbackRestore();
    setIsWorking(false);
    if (!prepared.ok) {
      setStorageNotice("error", prepared.message);
      return;
    }
    setPreview(prepared.value);
    setDataSectionOpen(true);
  }

  const selectedModeDescription = modeOptions.find(option => option.value === selectedMode)?.description;

  /* مبدأ Micro: التفضيل اليومي ظاهر، أما البيانات الحساسة والاستعادة فتحتاج فتحًا مقصودًا. */
  /* UXR-06 (F-011): عنوان واحد بلا تمهيد معماري؛ الفهرس قصير والاختيار يفتح
   * مجموعته ويعود للفهرس — لا ست عشرة قسمًا مفتوحًا في الجذر. */
  return (
    <section className="micro-page">
      <button className="micro-back-button" type="button" onClick={() => navigate(returnPath)}>
        <ArrowRight aria-hidden="true" /> {returnPath === "/" ? "الرئيسية" : "رجوع"}
      </button>
      <div className="micro-page-heading">
        <h1>الإعدادات</h1>
        <p>خيارات الواجهة وحماية البيانات على هذا الجهاز.</p>
      </div>
      <DecisionPanel
        label="مكان حفظ البيانات"
        truth="بيانات مشروعك المالية محفوظة في حسابك. وتبقى حسابات الأدوات وبعض الإعدادات على هذا الجهاز."
        nextAction="تُفقد البيانات المحفوظة على الجهاز عند مسح بيانات المتصفح. احفظ نسخة منها قبل تغيير الهاتف."
        tone="warning"
      />
      {activeGroup === null ? (
        <section className="micro-settings-index" aria-label="فهرس الإعدادات">
          {SETTINGS_GROUPS.map(group => (
            <button
              key={group.key}
              type="button"
              className="micro-settings-group-row"
              data-testid={`settings-group-${group.key}`}
              onClick={() => setActiveGroup(group.key)}
            >
              <span className="micro-setting-icon">
                <group.icon aria-hidden="true" />
              </span>
              <span>
                <b>{group.title}</b>
                {group.description ? <small>{group.description}</small> : null}
              </span>
              <ChevronLeft aria-hidden="true" />
            </button>
          ))}
          {/* أمر ما قبل الإطلاق 6.4 (SYS-90): مدخل الأدوات من الإعدادات —
           * وصول من شاشة الحساب/الإعدادات بلا مقعد سادس في الشريط؛
           * الرجوع يعود إلى الإعدادات. */}
          <button
            type="button"
            className="micro-settings-group-row"
            data-testid="settings-tools-entry"
            onClick={() => navigate(withReturnTo("/tools", "/settings"))}
          >
            <span className="micro-setting-icon">
              <Wrench aria-hidden="true" />
            </span>
            <span>
              <b>الأدوات</b>
              <small>الحاسبة وقيمة ساعة العمل ومراجعة الأفكار.</small>
            </span>
            <ChevronLeft aria-hidden="true" />
          </button>
          {/* أمر «أبلغ عن مشكلة» (30/12/2026): سطر «أبلغ عن مشكلة» — للمسجل
           * وحده (الزائر لا يرى السطر) ويفتح النموذج داخل الإعدادات. */}
          <SettingsProblemReportEntry onOpen={() => setActiveGroup("problem")} />
          {/* أمر ما قبل الإطلاق 6.4 (SYS-54/SYS-53): روابط الخصوصية والدعم —
           * الدعم إلى صفحة الخصوصية الحالية (فيها قسم التواصل) كما قرر المالك. */}
          <div className="micro-settings-links">
            <button
              type="button"
              className="micro-text-action"
              data-testid="settings-link-privacy"
              onClick={() => navigate("/privacy")}
            >
              سياسة الخصوصية
            </button>
            <button
              type="button"
              className="micro-text-action"
              data-testid="settings-link-support"
              onClick={() => navigate("/privacy")}
            >
              الدعم
            </button>
          </div>
        </section>
      ) : (
        <>
          <button
            className="micro-text-action"
            type="button"
            data-testid="settings-back-to-index"
            onClick={() => setActiveGroup(null)}
          >
            <ArrowRight aria-hidden="true" /> كل الإعدادات
          </button>
          {activeGroup === "project" ? (
            /* المجموعة ١ (Scope G): مدخل ملف المالك من الإعدادات — سطر هادئ لا CTA
          منافس. S03 (دمج 038/039): محرر اسم المشروع صار في قسم «بيانات المشروع»
          أدناه؛ هذا المدخل لهوية المالك وحدها. */
            <section className="micro-settings-profile-entry">
              <CircleUserRound aria-hidden="true" />
              <div>
                <b>ملف المالك</b>
                <small>اسمك وبريدك الإلكتروني.</small>
              </div>
              <button
                className="micro-text-action"
                type="button"
                onClick={() => navigate(withReturnTo("/profile", "/settings"))}
              >
                افتح الملف
                <ChevronLeft aria-hidden="true" />
              </button>
            </section>
          ) : null}
          {/* S03 (UNIT-039 — دمج المحرر داخل 038): بيانات المشروع — تعديل الاسم
          المحروس بحد كتابة واحد مع تعارض معلن؛ الغياب حالة صادقة مستقلة. */}
          {activeGroup === "project" ? (
            <SettingsProjectDataSection
              projectData={projectData}
              isEditingName={isEditingName}
              editingName={editingName}
              setEditingName={setEditingName}
              nameError={nameError}
              clearNameError={() => setNameError(false)}
              renameConflict={renameConflict}
              renameFailed={renameFailed}
              isRenaming={isRenaming}
              beginRename={beginRename}
              saveRename={saveRename}
              cancelRename={cancelRename}
              openSetup={openSetup}
              nameInputRef={projectNameInputRef}
            />
          ) : null}
          {/* S03 (UNIT-038 P3.2): تفضيل ما يقدّمه مشروعك — نفس سؤال البداية من
          المصدر الواحد؛ حفظ الحقل المتغير وحده دون مساس ببقية التفضيلات. */}
          {/* د6 (أمر المالك 27/12/2026 — إخفاء المبالغ): مفتاح واحد على
          الجهاز يسري فوراً على كل شاشات المشروع — الحالة والتبديل من
          المزوّد مباشرة. */}
          {activeGroup === "usage" ? <SettingsAmountVisibilitySection /> : null}
          {activeGroup === "usage" ? (
            <SettingsUsagePreferencesSection
              offeringState={offeringState}
              selectedOffering={selectedOffering}
              setSelectedOffering={setSelectedOffering}
              isSavingOffering={isSavingOffering}
              offeringNotice={offeringNotice}
              saveOffering={saveOffering}
            />
          ) : null}
          {activeGroup === "data" ? (
            <SettingsDataProtectionSection
              dataSectionOpen={dataSectionOpen}
              onToggleDataSection={setDataSectionOpen}
              persistence={persistence}
              lastExport={lastExport}
              backupReminder={backupReminder}
              setBackupReminder={setBackupReminder}
              currentSummary={currentSummary}
              resetFlow={resetFlow}
              retryPhoneCleanup={retryPhoneCleanup}
              setResetFlow={setResetFlow}
              resetNameConfirmation={resetNameConfirmation}
              setResetNameConfirmation={setResetNameConfirmation}
              diagnosticCopyResult={diagnosticCopyResult}
              rollbackStatus={rollbackStatus}
              downloadRestoreBackup={() => void downloadRestoreBackup()}
              startRollbackRestore={startRollbackRestore}
              preview={preview}
              setPreview={setPreview}
              isWorking={isWorking}
              notice={notice}
              copyDiagnosticReport={copyDiagnosticReport}
              exportLocal={exportLocal}
              hasServerManageProject={serverManageProject === "yes"}
              phoneOnlyReset={mangeResetDigest === null && serverManageProject !== "yes"}
              downloadManageServerCopy={() => void downloadManageServerCopy()}
              startResetFlow={startResetFlow}
              chooseImport={chooseImport}
              confirmReset={confirmReset}
              setStorageNotice={setStorageNotice}
              notifyDataChanged={notifyDataChanged}
              onToggleBackupReminder={toggleBackupReminder}
              inputRef={inputRef}
              confirmImport={confirmImport}
              projectRestore={projectRestore}
              restoreInputRef={restoreInputRef}
            />
          ) : null}

          {activeGroup === "usage" ? (
            <SettingsOperatingModeSection
              operatingMode={operatingMode}
              selectedMode={selectedMode}
              setSelectedMode={setSelectedMode}
              trackingEnabled={trackingEnabled}
              setTrackingEnabled={setTrackingEnabled}
              isSavingOperatingMode={isSavingOperatingMode}
              selectedModeDescription={selectedModeDescription}
              notice={notice}
              saveOperatingMode={saveOperatingMode}
            />
          ) : null}

          {activeGroup === "usage" ? (
            <SettingsAppearanceSection theme={theme} toggleTheme={toggleTheme} />
          ) : null}
          {/* أمر «أبلغ عن مشكلة» (30/12/2026): النموذج داخل الإعدادات —
           * الشاشة السابق إن عُرف وإلا الإعدادات، في الذاكرة وحدها. */}
          {activeGroup === "data" ? (
            <SettingsAssistantSection
              state={assistantState}
              on={{
                assistantRevoke: () => void assistantSettings.revoke(),
                assistantDeleteMemory: id => void assistantSettings.deleteMemory(id),
                assistantUndoDelete: () => void assistantSettings.undoDelete(),
                assistantDeleteConversations: () => assistantSettings.askClearConversations(),
                assistantConfirmDeleteConversations: () => void assistantSettings.confirmClearConversations(),
                assistantCancelDeleteConversations: () => assistantSettings.cancelClearConversations(),
              }}
            />
          ) : null}
          {activeGroup === "problem" ? <SettingsProblemReportSection previousScreen={returnPath} /> : null}
        </>
      )}
    </section>
  );
}
