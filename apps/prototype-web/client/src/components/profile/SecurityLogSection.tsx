/**
 * قسم «السجل الأمني» داخل ملف الحساب (أمر ما قبل الإطلاق 4.6 — SYS-23/82):
 * أحداث الهوية الشخصية فقط (دخول، خروج، جهاز جديد، حذف الحساب) بحقول
 * آمنة حصرًا من الخادم — الوقت والنوع المشتق ووصف الجهاز المختصر؛ لا IP
 * ولا بريد ولا حمولة. قراءة فقط.
 */
import { ShieldCheck } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { ApiError, fetchSecurityLog, type SecurityLogEvent } from "@/application/network";
import { Button } from "@/components/primitives";
import { formatLocalDate, formatTimestampTime, localDateInAmman } from "@/presentation/formatters";

type LogState = { phase: "loading" } | { phase: "failed" } | { phase: "ready"; events: SecurityLogEvent[] };

/** النص الكنوني لكل نوع — بلا أي نص عربي خارج الكتالوج هنا؟ هذه تسميات
 * قيم خادم مشتقة (kind) تُعرض للمستخدم، مصدرها الوحيد هذا القسم الشخصي
 * (ليست نصوص أسطح ديليفري/مانج فيحرسها حارسهما). */
const KIND_LABELS: Record<SecurityLogEvent["kind"], string> = {
  signin: "دخول",
  signout: "خروج",
  new_device: "جهاز جديد",
  deleted: "حذف الحساب",
};

function eventLine(event: SecurityLogEvent): string {
  const when = `${formatLocalDate(localDateInAmman(new Date(event.at).toISOString())) ?? "—"} ${
    formatTimestampTime(new Date(event.at).toISOString()) ?? ""
  }`.trim();
  const device = event.device === null ? "" : ` — ${event.device}`;
  return `${KIND_LABELS[event.kind]} · ${when}${device}`;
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
          <h2 id="security-log-title">سجل الأمان</h2>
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
        <p>لا أحداث أمان بعد.</p>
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
