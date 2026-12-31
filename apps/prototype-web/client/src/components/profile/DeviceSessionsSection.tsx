/**
 * Post-Group 6 W1 (قرار المالك النهائي أ-7 2026-11-21 / EX-D24 — G06):
 * قسم «جلسات الأجهزة» داخل ملف الحساب — الدخول من أكثر من جهاز مسموح،
 * والصفحة تعرض كل جلسة نشطة (تاريخها وعلامة «هذا الجهاز») مع زر
 * «تسجيل الخروج من كل الأجهزة» الذي يبطل الجلسات كلها على الخادم.
 * بيانات وصفية فقط من الخادم — لا رمز ولا تفاصيل جهاز حساسة.
 *
 * أمر ما قبل الإطلاق 4.6 (SYS-22/82): وصف الجهاز المختصر (متصفح · نظام —
 * بلا IP) يظهر بجانب كل جلسة، وزر «سحب» لكل جهاز على حدة — سحب الجلسة
 * الحالية يخرج هذا الجهاز (الخادم يخلي الكوكي) فيتحول القسم إلى حالة
 * الخروج كما في سحب الكل.
 *
 * إصلاح 4.6 (أمر المالك 23/12/2026 — فشل CI على ba8a2ded عند
 * text-density: «OVER Profile: 74 (cap 70)»): نصوص هذا القسم الجديدة
 * (العنوان وزرا السحب) تُقرأ من كتالوج pf.* — بلا رفع سقف Profile.
 * ش4 (أمر المالك 31/12/2026 — DOC-074): تنبيه «من يفقد حساب Google يفقد
 * بياناته» نص من كتالوج pf.* تحت عنوان القسم، مع رابط إلى مكان زر نسخ
 * بيانات المشروع في الإعدادات.
 */
import { MonitorSmartphone } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import {
  ApiError,
  fetchDeviceSessions,
  revokeDeviceSession,
  signOutAllDevices,
  signOutOtherDevices,
  type DeviceSession,
} from "@/application/network";
import {
  clearServerBackedAccountDataAfterSignout,
  confirmSignoutWithUnsentSteps,
  forgetLastSignedInAccount,
} from "@/application/session";
import { t } from "@/application/profile/strings";
import { Button } from "@/components/primitives";
import { SETTINGS_DOWNLOAD_PROJECT_COPY_HREF } from "@/lib/settingsAnchors";
import { formatLocalDate, localDateInAmman } from "@/presentation/formatters";

type SessionsState =
  | { phase: "loading" }
  | { phase: "failed" }
  | { phase: "ready"; sessions: DeviceSession[] }
  | { phase: "signed-out" };

function sessionDate(timestamp: number): string {
  const display = formatLocalDate(localDateInAmman(new Date(timestamp).toISOString()));
  return display ?? "—";
}

export function DeviceSessionsSection({ onSignedOut }: { onSignedOut: () => void }) {
  const [state, setState] = useState<SessionsState>({ phase: "loading" });
  const [busyId, setBusyId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setState({ phase: "loading" });
    setError(null);
    try {
      setState({ phase: "ready", sessions: await fetchDeviceSessions() });
    } catch {
      setState({ phase: "failed" });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function revokeAll(): Promise<void> {
    /* خ2 (المرحلة 1): تحذير الأمر عند خطوات سائق غير مرسلة قبل الخروج. */
    if (!confirmSignoutWithUnsentSteps()) return;
    setBusy(true);
    setError(null);
    try {
      await signOutAllDevices();
      /* خ2: بعد الخروج الناجح تُمسح نسخ بيانات الحساب من هذا الهاتف.
       * خ3: ومعها تُنسى علامة آخر حساب داخل (انتهاء الجلسة وحده لا ينساها). */
      await clearServerBackedAccountDataAfterSignout().catch(() => undefined);
      forgetLastSignedInAccount();
      setBusy(false);
      setState({ phase: "signed-out" });
      onSignedOut();
    } catch (cause) {
      setBusy(false);
      setError(
        cause instanceof ApiError ? cause.message : "تعذر تسجيل الخروج من الأجهزة الآن — أعد المحاولة.",
      );
    }
  }

  /* أمر دفعة السيرفر 30/12/2026 (س2): «أخرج الأجهزة الأخرى كلها» — يُبقي
   * هذا الهاتف داخلاً (الكوكي لا يتغير)، ثم يُعاد قراءة القائمة. */
  async function revokeOthers(): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      await signOutOtherDevices();
      setBusy(false);
      await load();
    } catch (cause) {
      setBusy(false);
      setError(cause instanceof ApiError ? cause.message : "تعذر إخراج الأجهزة الأخرى الآن — أعد المحاولة.");
    }
  }

  async function revokeOne(session: DeviceSession): Promise<void> {
    setBusyId(session.id);
    setError(null);
    try {
      const result = await revokeDeviceSession(session.id);
      setBusyId(null);
      if (result.current) {
        /* سحب جلسة هذا الجهاز نفسها — الخادم أخلى الكوكي فهذا خروج كامل:
         * تحذير خ2 قبلها ومسح نسخ بيانات الحساب بعدها، وخ3 تنسى علامة
         * آخر حساب داخل معها. */
        await clearServerBackedAccountDataAfterSignout().catch(() => undefined);
        forgetLastSignedInAccount();
        setState({ phase: "signed-out" });
        onSignedOut();
        return;
      }
      await load();
    } catch (cause) {
      setBusyId(null);
      setError(cause instanceof ApiError ? cause.message : "تعذّر إنهاء الجلسة. حاول مرة أخرى.");
    }
  }

  return (
    <section
      className="micro-device-sessions"
      aria-labelledby="device-sessions-title"
      data-testid="device-sessions"
    >
      <div className="micro-section-title">
        <MonitorSmartphone aria-hidden="true" />
        <div>
          <h2 id="device-sessions-title">{t("pf.sessions.title")}</h2>
        </div>
      </div>
      {/* ش4 (أمر المالك 31/12/2026 — DOC-074): تنبيه حساب Google — نص عادي من
       * كتالوج pf.* بلا نافذة ولا إشعار، تحت عنوان القسم، مع رابط إلى مكان
       * زر «نزّل نسخة من بيانات مشروعك» في الإعدادات. لا وعد باستعادة. */}
      <p className="micro-profile-future-note">
        <span>{t("pf.google_account_warning")}</span>{" "}
        <a href={SETTINGS_DOWNLOAD_PROJECT_COPY_HREF}>{t("pf.google_account_download_link")}</a>
      </p>
      {state.phase === "loading" ? (
        <p role="status">جارٍ قراءة جلساتك…</p>
      ) : state.phase === "failed" ? (
        <>
          <p role="alert">تعذر قراءة جلساتك الآن.</p>
          <Button action="quiet" onClick={() => void load()}>
            إعادة المحاولة
          </Button>
        </>
      ) : state.phase === "signed-out" ? (
        <p role="status">تم تسجيل الخروج من كل الأجهزة — هذه الصفحة لم تعد ضمن جلسة نشطة.</p>
      ) : (
        <>
          <ul className="micro-session-list">
            {state.sessions.map(session => (
              <li key={session.id} className={session.current ? "micro-session-current" : undefined}>
                <bdi dir="ltr">{sessionDate(session.createdAt)}</bdi>
                {session.device != null ? <span> — </span> : null}
                {session.device != null ? <bdi dir="auto">{session.device}</bdi> : null}
                {session.current ? <span> — هذا الجهاز</span> : null}
                <Button
                  action="quiet"
                  className="micro-session-revoke"
                  disabled={busyId === session.id || busy}
                  onClick={() => {
                    /* خ2: السحب الكامل لجلسة هذا الجهاز خروج — تحذير الخطوات غير المرسلة قبله. */
                    if (session.current && !confirmSignoutWithUnsentSteps()) return;
                    void revokeOne(session);
                  }}
                >
                  {busyId === session.id
                    ? "جارٍ إنهاء الجلسة…"
                    : session.current
                      ? t("pf.sessions.revoke_current")
                      : t("pf.sessions.revoke_other")}
                </Button>
              </li>
            ))}
          </ul>
          {state.sessions.length > 0 ? (
            <div className="micro-form-actions">
              {state.sessions.some(session => !session.current) ? (
                <Button action="secondary" disabled={busy} onClick={() => void revokeOthers()}>
                  {t("pf.sessions.signout_others")}
                </Button>
              ) : null}
              <Button action="secondary" disabled={busy} onClick={() => void revokeAll()}>
                {busy ? "جارٍ تسجيل الخروج…" : "تسجيل الخروج من كل الأجهزة"}
              </Button>
            </div>
          ) : null}
          {error ? (
            <p className="micro-field-error" role="alert">
              {error}
            </p>
          ) : null}
        </>
      )}
    </section>
  );
}
