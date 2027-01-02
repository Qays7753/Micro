/**
 * ملف المالك والمشروع (المجموعة ١ — Scope G): هوية مالك محلية + معلومات المشروع.
 * سطح قراءة بسيط يُفتح من الترويسة/الإعدادات بلا مقعد سادس، والرجوع يحفظ المصدر.
 * EX-D22 (Phase B — 2026-11-14): جسر الحساب المشترك — يعرض حالة حساب Micro
 * المتصل (قراءة فقط) مع الصدق الكامل: مال Manage محلي على هذا الجهاز، ولا
 * مزامنة ولا زر دخول وهمي هنا — الدخول من الأسطح المتصلة نفسها.
 * EX-D23 (M3 — 2026-11-14): قسم «ربط Manage المتصل» تحت الحساب — الحالة
 * الصادقة ومسار الربط المزدوج وقراءات الخادم المصرحة (ManageOnlineSection).
 */
import { ArrowRight, CircleUserRound, Landmark, ShieldCheck } from "lucide-react";
import { useEffect, useState } from "react";
import { useLocation, useSearch, Redirect } from "wouter";
import { usePrototypeServices } from "@/app/PrototypeServicesContext";
import { useNetworkSession } from "@/app/useNetworkSession";
import { formatLocalDate, localDateInAmman } from "@/presentation/formatters";
import { resolveReturnPath, withReturnTo } from "@/app/navigationContract";
import { useUnsavedChangesGuardIfAvailable } from "@/components/forms/UnsavedChangesGuard";
import { useReturnPath } from "@/app/useReturnNavigation";
import { ManageOnlineSection } from "@/components/profile/ManageOnlineSection";
import { AccountPhotosSection } from "@/components/profile/AccountPhotosSection";
import { CreateProjectCard } from "@/components/profile/CreateProjectCard";
import { DeviceSessionsSection } from "@/components/profile/DeviceSessionsSection";
import { SecurityLogSection } from "@/components/profile/SecurityLogSection";
import { PushNotificationsSection } from "@/components/profile/PushNotificationsSection";
import { NotificationPreferencesSection } from "@/components/profile/NotificationPreferencesSection";
import { RolesSection } from "@/components/profile/RolesSection";
/* 4ج — شرط الإطلاق: حذف الحساب (الأشد تدميراً أخيراً في قسم الحساب). */
import { DeleteAccountSection } from "@/components/profile/DeleteAccountSection";

import { Button } from "@/components/primitives";
type ProfileState =
  | { phase: "loading" }
  | { phase: "error"; message: string }
  | {
      phase: "ready";
      owner: { ownerId: string; displayName: string | null; email: string | null };
      project: {
        activityName: string;
        lastVerifiedExportAt: string | null;
      };
    };

const shortOwnerId = (ownerId: string) => (ownerId.length > 14 ? `${ownerId.slice(0, 14)}…` : ownerId);

/** ف36 (أمر «أقسام خارج نماذج المال» 2/1/2027): /profile يقود إلى صفحة
 * الإعدادات الواحدة — المجموعة «بياناتي» فيها هي هذا الملف نفسه
 * (ProfileSections) بلا صفحة ثانية. */
export default function Profile() {
  return <Redirect to="/settings" replace />;
}

/** مجموعة «بياناتي» في صفحة الإعدادات الواحدة: بياناتك الشخصية وحسابك
 * وصورك وأدوارك وإشعاراتك وحذف الحساب. embedded=true يخفي رأس الصفحة
 * القديم والتفاصيل التقنية (انتقلت إلى /settings/technical) وملف المشروع
 * (اسمه في مجموعة «مشروعي»). */
export function ProfileSections({ embedded = false }: { embedded?: boolean }) {
  const [location, navigate] = useLocation();
  const search = useSearch();
  const returnPath = useReturnPath();
  /* M6.1 (المرحلة ٦ — جرد الحذف): خدمة استمرارية النقد حُذفت مع مجالها —
   * حقائق المحافظ والرصيد الافتتاحي زالت من ملف المشروع (لا نقد محلي بعد
   * اليوم؛ مال مانج متصل أو لا شيء). */
  const { ownerProfile, profiles, preferences, dataVersion, notifyDataChanged } = usePrototypeServices();
  /* EX-D22: قراءة حالة الحساب المشترك (لا كتابة ولا ربط بيانات محلية). */
  const { session, loading: sessionLoading, failed: sessionFailed, refresh } = useNetworkSession();
  const [state, setState] = useState<ProfileState>({ phase: "loading" });
  const [isEditing, setIsEditing] = useState(false);
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  /* S03 (UNIT-039 — دمج 038/039): محرر اسم المشروع انتقل إلى قسم «بيانات
   * المشروع» داخل الإعدادات بحد كتابة محروس واحد (CAS) — هذه الصفحة هوية
   * المالك وحدها الآن؛ لا محرر اسم ثانٍ منافس ولا كتابة غير محروسة. */
  /* R9-GA-F3.6b (استمرار R9 الجذري): نبرة الرسالة في الحالة لا بقراءة
   * بادئة النص — العنصر الواحد كان يخلط النجاح مع الخطأ بصفة إعلان
   * واحدة (status) فيُخفى الخطأ الفعلي. الفصل الكنوني: خطأ ⇒
   * micro-field-error + alert، نجاح ⇒ micro-save-note + status. */
  const [message, setMessage] = useState<{ text: string; tone: "error" | "success" } | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [returnTarget] = useState(() => resolveReturnPath(search, "/", location));

  useEffect(() => {
    let active = true;
    Promise.all([ownerProfile.ensureLocal(), profiles.load(), preferences.readLastVerifiedExport()]).then(
      ([owner, profile, exportInfo]) => {
        if (!active) return;
        if (!owner.ok) {
          setState({ phase: "error", message: owner.message });
          return;
        }
        if (!profile.ok) {
          setState({ phase: "error", message: profile.message });
          return;
        }
        if (!exportInfo.ok) {
          setState({ phase: "error", message: exportInfo.message });
          return;
        }
        setState({
          phase: "ready",
          owner: {
            ownerId: owner.value?.ownerId ?? "—",
            displayName: owner.value?.displayName ?? null,
            email: owner.value?.email ?? null,
          },
          project: {
            activityName: profile.value?.activityName ?? "",
            lastVerifiedExportAt: exportInfo.exportedAt,
          },
        });
      },
    );
    return () => {
      active = false;
    };
  }, [ownerProfile, profiles, preferences, dataVersion]);

  const isDirty =
    isEditing &&
    state.phase === "ready" &&
    (displayName !== (state.owner.displayName ?? "") || email !== (state.owner.email ?? ""));

  async function save(): Promise<boolean> {
    if (state.phase !== "ready") return false;
    setIsSaving(true);
    setMessage(null);
    const ownerResult = await ownerProfile.save({
      displayName: displayName || null,
      email: email || null,
    });
    if (!ownerResult.ok) {
      setIsSaving(false);
      setMessage({ text: ownerResult.message, tone: "error" });
      return false;
    }
    setIsSaving(false);
    notifyDataChanged();
    setMessage({ text: "حُفظ ملفك على هذا الجهاز.", tone: "success" });
    setIsEditing(false);
    return true;
  }

  /* ف36: المجموعة تعمل داخل صفحة الإعدادات بلا مزوّد الحارس — التسجيل اختياري
   * (إن وُجد المزوّد سُجِّل الحارس كما كان)، والرجوع ينقل مباشرة. */
  useUnsavedChangesGuardIfAvailable({ isDirty, onSave: save });
  const requestNavigation = (to: string) => void navigate(to);

  function beginEdit() {
    if (state.phase !== "ready") return;
    setDisplayName(state.owner.displayName ?? "");
    setEmail(state.owner.email ?? "");
    setMessage(null);
    setIsEditing(true);
  }

  function cancelEdit() {
    setIsEditing(false);
    setMessage(null);
  }

  if (state.phase === "loading")
    return (
      <div className="micro-route-loading" role="status">
        جارٍ فتح ملفك…
      </div>
    );
  if (state.phase === "error")
    return (
      <section className={embedded ? "micro-profile-section" : "micro-page micro-not-found"}>
        {embedded ? null : <h1>تعذر فتح ملفك</h1>}
        <p role="alert">{state.message}</p>
        <Button
          action="save"

          onClick={() => window.location.reload()}
        >
          إعادة المحاولة
        </Button>
      </section>
    );

  const { owner, project } = state;
  return (
    <section
      className={embedded ? "micro-profile-sections" : "micro-page micro-profile-page"}
      data-testid="profile-sections"
    >
      {embedded ? null : (
        <button
          className="micro-back-button"
          type="button"
          onClick={() => requestNavigation(returnTarget || returnPath)}
        >
          <ArrowRight aria-hidden="true" /> رجوع
        </button>
      )}
      {embedded ? null : (
        <div className="micro-page-heading">
          <span className="micro-overline">الملف الشخصي</span>
          <h1>ملفك ومشروعك</h1>
          <p>بياناتك الشخصية ومعلومات مشروعك.</p>
        </div>
      )}
      <section className="micro-profile-section" aria-labelledby="owner-identity-title">
        <div className="micro-section-title">
          <CircleUserRound aria-hidden="true" />
          <div>
            <h2 id="owner-identity-title">بياناتك الشخصية</h2>
          </div>
        </div>
        {isEditing ? (
          <div className="micro-profile-fields">
            <label className="micro-field">
              <span>اسمك</span>
              <input
                value={displayName}
                onChange={event => setDisplayName(event.target.value)}
                placeholder="مثال: ليان"
              />
              <small>اختياري — يظهر في ملفك فقط.</small>
            </label>
            <label className="micro-field">
              <span>بريدك الإلكتروني</span>
              <input
                value={email}
                onChange={event => setEmail(event.target.value)}
                placeholder="مثال: name@mail.com"
                inputMode="email"
                dir="ltr"
                lang="en"
              />
              <small>اختياري</small>
            </label>
          </div>
        ) : (
          <dl className="micro-profile-facts">
            <div>
              <dt>اسمك</dt>
              <dd>{owner.displayName ?? "لم يُضف بعد (اختياري)"}</dd>
            </div>
            <div>
              <dt>بريدك الإلكتروني</dt>
              <dd>{owner.email ? <bdi dir="ltr">{owner.email}</bdi> : "لم يُضف بعد (اختياري)"}</dd>
            </div>
            {embedded ? null : (
              <>
                <div>
                  <dt>معرّف المالك المحلي</dt>
                  <dd dir="ltr" title={owner.ownerId}>
                    {shortOwnerId(owner.ownerId)}
                  </dd>
                </div>
                <div>
                  <dt>مكان الحفظ</dt>
                  <dd>على هذا الجهاز</dd>
                </div>
              </>
            )}
          </dl>
        )}
        {/* EX-D22 — جسر الحساب المشترك (قراءة فقط): حالة حساب Micro المتصل
            وحدوده الصادقة؛ لا ربط بيانات ولا مزامنة ولا وعد مبكر. */}
        <section className="micro-profile-account" aria-label="حساب Micro" data-testid="micro-account-bridge">
          <h2>حساب Micro</h2>
          {sessionLoading ? (
            <p role="status">جارٍ التحقق من حسابك…</p>
          ) : sessionFailed ? (
            <>
              {/* R10-B4/F-017 (Phase E): خطأ مؤكد يعلن بـ alert لا status. */}
              <p role="alert">تعذّر التحقق من حسابك. حاول مرة أخرى. لم تتغير بياناتك.</p>
              {/* Phase F (review 2): زر إعادة المحاولة كالأسطح الشقيقة. */}
              <Button action="quiet" onClick={() => void refresh()}>
                إعادة المحاولة
              </Button>
            </>
          ) : session.authenticated && session.identity ? (
            <>
              <dl>
                <div>
                  <dt>الحساب المتصل</dt>
                  <dd>
                    <bdi dir="ltr">{session.identity.email}</bdi>
                  </dd>
                </div>
                <div>
                  <dt>أين تُحفظ بياناتك المالية؟</dt>
                  <dd>في حسابك على خادم Micro. وتبقى حسابات الأدوات على هذا الجهاز</dd>
                </div>
              </dl>
              {/* M-06 (أمر 27/12/2026): المشروع الواحد — عرض المشروع المشترك من
                  الجلسة (بدل مساحات العمل)؛ لمن له مشروع تُخفى بطاقة إنشاء
                  مساحة العمل، ولا تُطلب إلا لمن لا مشروع له. */}
              {session.project ? (
                <p className="micro-profile-workspaces">
                  مشروعك: {session.project.name}
                  {session.project.manageReady ? null : " (لم تُفعَّل المالية لهذا المشروع بعد)"}
                </p>
              ) : (
                /* W1 (EX-D24 — قرار أ-3/أ-4): لا مشروع بعد — الإنشاء صريح
                 * بضغطة واحدة، مشروع واحد لكل حساب. */
                <CreateProjectCard onCreated={() => void refresh()} />
              )}
              {/* EX-D23 (M3): الحالة الصادقة ومسار الربط المزدوج وقراءات الخادم —
                  أصغر حد تطبيقي متوافق فوق جسر EX-D22 القائم. */}
              <ManageOnlineSection />
              {/* د4 (أمر 27/12/2026): صورة المشروع وصورة الشخص — اختياريتان،
                  رفع/استبدال/حذف، القراءة لصاحبها وحده الآن. */}
              <AccountPhotosSection />
              {/* W1 (EX-D24 — قرار أ-7/G06): جلسات الأجهزة وإبطالها الخادمي. */}
              {/* ف36: جلسات الأجهزة والسجل الأمني تفاصيل تقنية — في الصفحة
                  الداخلية /settings/technical، لا هنا. */}
              {embedded ? null : (
                <>
                  <DeviceSessionsSection onSignedOut={() => void refresh()} />
                  <SecurityLogSection />
                </>
              )}
              {/* Wave 3 (قرار د-6/G09): تنبيهات Web Push أفضل جهد — تسجيل
               * الجهاز وشرح الآيفون وحالات الرفض، بلا ادعاء وصول أبدًا. */}
              <PushNotificationsSection />
              {/* د5 (أمر 27/12/2026): تفضيلات إشعارات الهاتف لكل نوع — بجانب
                  تسجيل الجهاز. */}
              <NotificationPreferencesSection />
              {/* Post-Group 6 continuous completion (قرار ب/Q5 — G01): دورة
               * الأدوار من «حسابي» — إلغاء المسودة الفوري وإزالة الدور
               * المفعّل بطلبه بحماياتها (حجز جارئ للسائق؛ إخفاء وأرشفة
               * إعلانات المورد)؛ لا حذف سجلات أبدًا. */}
              <RolesSection
                vendorStatus={session.vendor?.status ?? null}
                driverStatus={session.driver?.status ?? null}
                hasProject={session.project != null}
                /* M-03 (المرحلة 1): الأدوار المتعذر معرفتها خادمياً تُعرض
                 * «غير متاح الآن» بلا زر إضافة — الغائب ≠ اللا شيء. */
                vendorUnavailable={session.rolesUnavailable?.includes("vendor") ?? false}
                driverUnavailable={session.rolesUnavailable?.includes("driver") ?? false}
                projectUnavailable={session.rolesUnavailable?.includes("project") ?? false}
                onChanged={() => void refresh()}
              />
              {/* أمر ما قبل الإطلاق 6.4 (SYS-51): مدخل لوحة الإدارة في الحساب —
                  للمدير حصراً بعد تحميل الجلسة (داخل الفرع الموثّق أعلاه:
                  التحميل والفشل والزائر لا يرونه إطلاقًا — لا وميض). */}
              {session.isAdmin === true ? (
                <p className="micro-profile-admin-entry">
                  <button
                    type="button"
                    className="micro-text-action"
                    data-testid="profile-admin-entry"
                    onClick={() => navigate(withReturnTo("/admin", location))}
                  >
                    لوحة الإدارة
                  </button>
                </p>
              ) : null}
              {/* 4ج — شرط الإطلاق (خطة §الجزء 4ج): حذف الحساب — كلمة مكتوبة
                  وتصدير مانج أولاً وحدود صادقة، أخر ما في قسم الحساب. */}
              <DeleteAccountSection onDeleted={() => void refresh()} />
            </>
          ) : (
            <>
              <p>حساب Micro واحد يكفي لاستخدام السوق والتوصيل وبوابة السائق واسأل Micro.</p>
              <p className="micro-profile-future-note">
                سجّل الدخول للوصول إلى بيانات مشروعك المالية المحفوظة في حسابك. وتبقى حسابات الأدوات على هذا
                الجهاز.
              </p>
            </>
          )}
        </section>
        {/* S03: التعديل هنا لهوية المالك وحدها — الاسم اختياري بلا غرض مصادقة. */}
        {message ? (
          <p
            className={message.tone === "error" ? "micro-field-error" : "micro-save-note"}
            role={message.tone === "error" ? "alert" : "status"}
          >
            {message.text}
          </p>
        ) : null}
        <div className="micro-form-actions">
          {isEditing ? (
            <>
              <Button action="secondary" disabled={isSaving} onClick={cancelEdit}>
                إلغاء التعديل
              </Button>
              <Button action="save" disabled={isSaving} onClick={() => void save()}>
                {isSaving ? "جارٍ الحفظ…" : "احفظ ملفك"}
              </Button>
            </>
          ) : (
            <Button action="secondary" onClick={beginEdit}>
              عدّل ملفك
            </Button>
          )}
        </div>
      </section>
      {embedded ? null : (
        <section className="micro-profile-section" aria-labelledby="project-profile-title">
          <div className="micro-section-title">
            <Landmark aria-hidden="true" />
            <div>
              <h2 id="project-profile-title">ملف المشروع</h2>
            </div>
          </div>
          {/* S03 (UNIT-039 — دمج 038/039): عرض قراءة فقط — تعديل الاسم من قسم
            «بيانات المشروع» في الإعدادات (الحد المحروس الوحيد)؛ لا محرر
            ثانٍ هنا ولا كتابة من هذه الصفحة. أثناء تعديل بيانات المالك تُخفى
            الحقائق (سلوك الشاشة القائم) — القراءة تعود مع نهاية التعديل. */}
          {isEditing ? null : (
            <dl className="micro-profile-facts">
              <div>
                <dt>اسم المشروع</dt>
                <dd>
                  {project.activityName || "غير مكتوب"}{" "}
                  {/* S03 (UNIT-039 — دمج 038/039): المحرر الوحيد للاسم في قسم «بيانات المشروع»
                  بالإعدادات (حد كتابة محروس CAS) — لا محرر ثانٍ ولا كتابة من هنا. */}
                  <button
                    className="micro-text-action"
                    type="button"
                    onClick={() => navigate(withReturnTo("/settings", "/profile"))}
                  >
                    عدّله من الإعدادات
                  </button>
                </dd>
              </div>
              <div>
                <dt>العملة واللغة</dt>
                <dd>الدينار الأردني · العربية · من اليمين لليسار</dd>
              </div>
              <div>
                <dt>آخر نسخة احتياطية</dt>
                <dd>
                  {project.lastVerifiedExportAt
                    ? /* المجموعة ٦ (البند ٥): رقمي DD/MM/YYYY بجدار ثنائي الاتجاه —
                     نسق ar-JO كان يعرض أرقامًا هندية. */
                      (() => {
                        const display = formatLocalDate(localDateInAmman(project.lastVerifiedExportAt));
                        return display ? <bdi dir="ltr">{display}</bdi> : "—";
                      })()
                    : "لا توجد نسخة بعد"}
                </dd>
              </div>
            </dl>
          )}
        </section>
      )}
      {embedded ? null : (
        <section className="micro-local-truth" aria-label="حقيقة التخزين">
          <ShieldCheck aria-hidden="true" />
          <p>
            {/* 6.5 (SYS-58/49/92) + M-07 (أمر 27/12/2026): عبارة الحقيقة حسب
              السياق — بيانات مانج المالية في حسابك على الخادم؛ والحساب
              والسوق والتوصيل سحابية، ومحفوظات الحاسبة على الجهاز. */}
            <b>مكان حفظ بياناتك:</b> بيانات مشروعك وإعلاناتك وحجوزاتك محفوظة في حسابك على خادم Micro، وحسابات
            الأدوات محفوظة على هذا الجهاز.
          </p>
        </section>
      )}
    </section>
  );
}
