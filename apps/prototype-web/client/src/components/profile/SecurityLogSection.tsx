/**
 * قسم «السجل الأمني» داخل ملف الحساب (أمر ما قبل الإطلاق 4.6 — SYS-23/82):
 * أحداث الهوية الشخصية فقط (دخول، خروج، جهاز جديد، حذف الحساب) بحقول
 * آمنة حصرًا من الخادم — الوقت والنوع المشتق ووصف الجهاز المختصر؛ لا IP
 * ولا بريد ولا حمولة. قراءة فقط.
 *
 * إصلاح 4.6 (أمر المالك 23/12/2026 — فشل CI على ba8a2ded عند
 * text-density: «OVER Profile: 74 (cap 70)»): نصوص هذا القسم (العنوان
 * وتسميات الأنواع) تُقرأ من كتالوج pf.* — بلا رفع سقف Profile.
 */
import { ShieldCheck } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { ApiError, fetchSecurityLog, type SecurityLogEvent } from "@/application/network";
import { t, type ProfileStringKey } from "@/application/profile/strings";
import { Button } from "@/components/primitives";
import { formatLocalDate, formatTimestampTime, localDateInAmman } from "@/presentation/formatters";

type LogState = { phase: "loading" } | { phase: "failed" } | { phase: "ready"; events: SecurityLogEvent[] };

/** مفتاح الكتالوج الكنوني لكل نوع — تسميات قيم خادم مشتقة (kind) تُعرض
 * للمستخدم من كتالوج pf.* حصرًا (إصلاح 4.6 — بلا نص عربي هنا). */
const KIND_KEYS: Record<SecurityLogEvent["kind"], ProfileStringKey> = {
  signin: "pf.security.kind.signin",
  signout: "pf.security.kind.signout",
  new_device: "pf.security.kind.new_device",
  deleted: "pf.security.kind.deleted",
};

function eventLine(event: SecurityLogEvent): string {
  const when = `${formatLocalDate(localDateInAmman(new Date(event.at).toISOString())) ?? "—"} ${
    formatTimestampTime(new Date(event.at).toISOString()) ?? ""
  }`.trim();
  const device = event.device === null ? "" : ` — ${event.device}`;
  return `${t(KIND_KEYS[event.kind])} · ${when}${device}`;
}

export function SecurityLogSection() {
  const [state, setState] = useState<LogState>({ phase: "loading" });

  const load = useCallback(async () => {
    setState({ phase: "loading" });
    try {
      setState({ phase: "ready", events: await fetchSecurityLog() });
    } catch {
      setState({ phase: "failed" });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <section className="micro-security-log" aria-labelledby="security-log-title" data-testid="security-log">
      <div className="micro-section-title">
        <ShieldCheck aria-hidden="true" />
        <div>
          <h2 id="security-log-title">{t("pf.security.log_title")}</h2>
        </div>
      </div>
      {state.phase === "loading" ? (
        <p role="status">جارٍ قراءة سجل الأمان…</p>
      ) : state.phase === "failed" ? (
        <>
          <p role="alert">تعذر قراءة سجل الأمان الآن.</p>
          <Button action="quiet" onClick={() => void load()}>
            إعادة المحاولة
          </Button>
        </>
      ) : state.events.length === 0 ? (
        <p>لا توجد أحداث أمان بعد.</p>
      ) : (
        <ul className="micro-security-log-list">
          {state.events.map((event, index) => (
            <li
              key={`${event.at}-${index}`}
              className={event.kind === "new_device" ? "micro-security-new-device" : undefined}
            >
              <bdi dir="auto">{eventLine(event)}</bdi>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
