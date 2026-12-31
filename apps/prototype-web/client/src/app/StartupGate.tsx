/**
 * Local boot gate: load the activity profile once and make sure a local
 * project identity exists — silently, in the background, with no screen and
 * no question (owner decision 2026-12-01: the old first-run /setup screen is
 * retired; the first screen is always the login gate, then Manj P-01/P-10).
 */
import { type ReactNode, useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { usePrototypeServices } from "@/app/PrototypeServicesContext";
import { useNetworkSession } from "@/app/useNetworkSession";
import type { NetworkSession } from "@/application/network";
import { pathnameOnly } from "@/app/routeClassifier";
import { Button } from "@/components/primitives";
import { requestPersistentStorage } from "@/storage/local/persistentStorage";
import type { ActivityProfile, StorageFailure } from "@/storage/local/types";

export const isPublicLocalRecoveryRoute = (path: string) => path === "/setup" || path === "/settings";

/* EX-D19 (Phase B — 2026-11-14): مسارات الطبقة المتصلة (السوق العام/التوصيل/
 * بوابة السائق/Ask Micro) متاحة للضيف والحساب بلا فرض إعداد Manage المحلي —
 * إعداد /setup يبقى إلزاميًا لأسطح Manage المحلية فقط (عقد 26 §9).
 * M-18 (أمر 27/12/2026): مسارات التوصيل الجديدة /v2 غير مستثناة مع أن
 * القديمة مستثناة — تُضاف فوق القديمة فلا يُنشأ مشروع محلي لزائر التوصيل. */
export const isConnectedRoute = (path: string) =>
  path === "/ask" ||
  path.startsWith("/market") ||
  path.startsWith("/delivery") ||
  path.startsWith("/driver") ||
  path.startsWith("/v2/");

/**
 * قرار المالك (2026-12-01 — إزالة شاشة /setup): المشروع المحلي يُنشأ صامتًا
 * بقيم افتراضية بلا شاشة ولا سؤال؛ وإن وُجد اسم مشروع مانج (اسم مساحة
 * العمل للحساب) فهو اسم المشروع المحلي — لا اسم مبتكر ثانٍ.
 */
export const DEFAULT_LOCAL_PROJECT_NAME = "مشروعي";

/** اسم المشروع المشترك من الجلسة إن وُجد — «مشروعي» الافتراضي غيره.
 * M-06 (أمر 27/12/2026): المصدر صار session.project.name (المشروع الواحد
 * المشترك) بدل مساحات العمل. */
export function manjProjectNameFromSession(session: NetworkSession): string | null {
  if (!session.authenticated) return null;
  const name = session.project?.name?.trim();
  return name ? name : null;
}

export function storageRecoveryCopy(failure: StorageFailure): { title: string; description: string } {
  switch (failure.code) {
    case "storage_blocked":
      return {
        title: "Micro مفتوح في نافذة أخرى.",
        description: "أغلق النوافذ الأخرى ثم أعد المحاولة. لم تتغير بياناتك.",
      };
    case "storage_upgrade_failed":
      return {
        title: "تعذّر تحديث البيانات المحفوظة على الجهاز.",
        description: "أغلق النسخ الأخرى ثم أعد المحاولة. لا تستخدم هذه النسخة لإدخال بيانات جديدة.",
      };
    case "storage_stale":
      return {
        title: "هذه النسخة من Micro قديمة.",
        description: "أعد تحميل التطبيق قبل إدخال بيانات جديدة. لم تتغير بياناتك.",
      };
    default:
      return {
        title: "تعذر فتح البيانات المحلية.",
        description: "لم يتم تغيير شيء. أعد فتح التطبيق، ثم تحقق من مساحة التخزين في المتصفح.",
      };
  }
}

export function StartupGate({ children, onSettled }: { children: ReactNode; onSettled?: () => void }) {
  const { profiles, ownerProfile, dataVersion } = usePrototypeServices();
  const [location] = useLocation();
  const { session, loading: sessionLoading } = useNetworkSession();
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [profile, setProfile] = useState<ActivityProfile | null | undefined>(undefined);
  const [storageFailure, setStorageFailure] = useState<StorageFailure | null>(null);
  /* W3 (brand launch splash): one-shot signal that the existing readiness state has settled
   * (ready OR recovery) — additive only; the gate's own boot behavior is unchanged. */
  const settledRef = useRef(false);
  /* قرار المالك (2026-12-01): التأسيس الصامت مرة واحدة لكل إقلاع — لا إعادة
   * قراءة مع كل تغيير مسار (نمط S5-09 نفسه؛ إعادة المحاولة عند الإقلاع التالي). */
  const bootstrapStartedRef = useRef(false);
  useEffect(() => {
    if (state === "loading" || settledRef.current) return;
    settledRef.current = true;
    onSettled?.();
  }, [state, onSettled]);
  // P-01 الطبقة 0: يُطلب الدوام مرة عند الإقلاع. نتيجته لا تعطل الإقلاع ولا
  // تُخزَّن؛ تُقرأ حيّة في الإعدادات، فلا schema ولا export يتغيران.
  useEffect(() => {
    void requestPersistentStorage();
  }, []);
  useEffect(() => {
    /* S5-09: إقلاع واحد لكل جلسة — كانت الطبقة تعيد قراءة الملف مع كل تغيير مسار
     * وكل dataVersion (فتح IndexedDB إضافي بلا فائدة). مسار الخطأ يبقي إعادة
     * المحاولة حية، والإقلاع الأول يفعل كل شيء كما كان. */
    if (state === "ready") return;
    let active = true;
    profiles.load().then(result => {
      if (!active) return;
      if (!result.ok) {
        setStorageFailure(result);
        setState("error");
        return;
      }
      /* قرار المالك (2026-12-01 — إزالة شاشة /setup): لا إعادة توجيه إلى
       * إعداد إطلاقًا — الغياب حالة صامتة يعالجها التأسيس الخلفي أدناه. */
      setProfile(result.value ?? null);
      /* المجموعة ١ (ملف المالك): بعد وجود المشروع تُضمن هوية مالك محلية ثابتة —
       * إنشاء مرة واحدة ثم قراءة؛ فشلها لا يعطل الإقلاع ولا يغير بيانات قائمة. */
      if (result.value) void ownerProfile.ensureLocal();
      setState("ready");
    });
    return () => {
      active = false;
    };
  }, [dataVersion, location, ownerProfile, profiles, state]);

  /* قرار المالك (2026-12-01 — إزالة شاشة /setup): المشروع المحلي (ما زالت
   * تستهلكه الإعدادات وملف المالك والتصدير/الاستيراد) يُنشأ لحاله بالخلفية
   * بقيم افتراضية بلا شاشة ولا سؤال — على حدود الإعادة القديمة نفسها (لا
   * تأسيس قسريًا على الأسطح المتصلة ولا على شاشة الاستعادة). الاسم من مشروع
   * مانج إن وُجد وقت التأسيس؛ وإن تأسس بالاسم الافتراضي ثم ظهر مشروع مانج
   * (دخول لاحق) يُزامَن الاسم الافتراضي وحده إليه — تعديل المالك اليدوي
   * من الإعدادات (039) لا يُداس أبدًا. كل الفشل صامتًا صادقًا: الغياب حالة
   * معروضة بصدق في الإعدادات/الملف، والإقلاع التالي يعيد المحاولة. */
  useEffect(() => {
    if (state !== "ready" || profile === undefined) return;
    if (bootstrapStartedRef.current) return;
    if (isPublicLocalRecoveryRoute(location) || isConnectedRoute(pathnameOnly(location))) return;
    if (sessionLoading) return; // ننتظر اسم مشروع مانج إن كان قادمًا — لا نحجب التطبيق
    bootstrapStartedRef.current = true;
    let active = true;
    void (async () => {
      const manjName = manjProjectNameFromSession(session);
      if (profile === null) {
        const created = await profiles.create(manjName ?? DEFAULT_LOCAL_PROJECT_NAME);
        if (!active) return;
        if (created.ok) {
          setProfile(created.profile);
          void ownerProfile.ensureLocal();
        }
        return;
      }
      /* الملف القائم: هوية المالك ضمِنها مسار الإقلاع أعلاه — لا كتابة ثانية هنا. */
      if (
        manjName !== null &&
        manjName !== DEFAULT_LOCAL_PROJECT_NAME &&
        profile.activityName === DEFAULT_LOCAL_PROJECT_NAME
      ) {
        const renamed = await profiles.rename(manjName, profile.updatedAt);
        if (!active) return;
        if (renamed.ok && renamed.outcome === "renamed" && renamed.profile) setProfile(renamed.profile);
        /* التعارض أو الفشل: يبقى الاسم الحالي كما هو — محاولة عند الإقلاع التالي. */
      }
    })();
    return () => {
      active = false;
    };
  }, [state, profile, location, session, sessionLoading, profiles, ownerProfile]);
  if (state === "loading")
    return (
      <div className="micro-route-loading" role="status">
        جارٍ فتح مشروعك…
      </div>
    );
  if (state === "error" && isConnectedRoute(pathnameOnly(location))) {
    /* EX-D19: فشل التخزين المحلي لا يحجب الأسطح المتصلة (لا تلمس التخزين
     * المحلي أصلًا) — شاشة الاستعادة تخص Manage وحده، وأسطحه المحلية هي
     * التي تعرضها إن دخلها المستخدم. */
    return <>{children}</>;
  }
  if (state === "error") {
    const copy = storageRecoveryCopy(storageFailure ?? { ok: false, code: "storage_error", message: "" });
    return (
      <div className="micro-storage-error" role="alert">
        <strong>{copy.title}</strong>
        <p>{copy.description}</p>
        {/* W2 (completion): إعادة المحاولة = صنف الحفظ (سابقة رحلة الرئيسية
         * المعتمدة في W4 — نفس فعل window.location.reload)؛ يكسب الزر عقد
         * المكوّن الأولي: 48px، تركيز مرئي، منع التكرار. */}
        <Button action="save" onClick={() => window.location.reload()}>
          إعادة المحاولة
        </Button>
      </div>
    );
  }
  return <>{children}</>;
}
