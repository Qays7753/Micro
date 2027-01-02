/**
 * أمر «أبلغ عن مشكلة» (30/12/2026): نموذج البلاغ المشترك — سؤال «ما
 * المشكلة؟» وحقل نص بعدّاد يظهر قرب الحد وزر «أرسل».
 *
 * العقد:
 *  - الشاشة المرسلة يحددها المستهلك (الإعدادات: الشاشة التي كان عليها
 *    المستخدم قبل الإعدادات إن عُرفت، وإلا فالإعدادات؛ شاشة العطل: قالب
 *    الشاشة التي سقطت وقت السقوط) — ولا تُحفظ إلا في ذاكرة النموذج.
 *  - النجاح: «وصل بلاغك، ورقمه 12.» (ترحيل 0062) أو «وصل بلاغك. شكراً.» قبل
 *    تطبيقه — الفشل أو الانقطاع: رسالة الخطأ القائمة
 *    (رسالة الخادم أو رسالة الانقطاع) والنص يبقى.
 *  - ضغطتان ترسلان بلاغاً واحداً (حارس الإرسال + المعرّف الثابت في
 *    المحاولة)؛ إعادة المحاولة بعد الفشل تعيد المعرّف نفسه.
 *  - الخروج بنص غير مرسل: حارس beforeunload القائم + حارس المغادرة داخل
 *    التطبيق عند توفر مزوّده (شاشة العطل فوق القشرة بلا مزوّد — لا رمي).
 *  - لا تخزين محلي إطلاقاً — النص في الحالة وحدها.
 */
import { useCallback, useRef, useState } from "react";
import { appIdentity, submitProblemReport } from "@/application/diagnostics";
import { ApiError } from "@/application/network";
import { useBeforeUnloadGuard } from "@/components/forms/useBeforeUnloadGuard";
import { useUnsavedChangesGuardIfAvailable } from "@/components/forms/UnsavedChangesGuard";
import { Button } from "@/components/primitives";

/** حدود النص بعد القص — نفس حدود الخادم (5–500 حرفاً). */
export const PROBLEM_REPORT_TEXT_MIN = 5;
export const PROBLEM_REPORT_TEXT_MAX = 500;

/** العدّاد يظهر قرب الحد (50 حرفاً قبل السقف). */
const COUNTER_FROM = PROBLEM_REPORT_TEXT_MAX - 50;

const FALLBACK_ERROR = "تعذّر الإرسال الآن — نصك محفوظ. تحقق من اتصالك وأعد المحاولة.";
const SHORT_TEXT_ERROR = "اكتب 5 أحرف على الأقل حتى نفهم المشكلة.";

function textLength(text: string): number {
  return Array.from(text).length;
}

/** معرّف بلاغ جديد — ثابت داخل المحاولة، يُجدَّد بعد النجاح فقط. */
export function newProblemReportId(): string {
  const uuid = globalThis.crypto?.randomUUID?.();
  return uuid ?? `problem-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export function ProblemReportForm({ screen, onSubmitted }: { screen: string; onSubmitted?: () => void }) {
  const [text, setText] = useState("");
  const [status, setStatus] = useState<"idle" | "sending" | "success" | "error">("idle");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  /* رقم البلاغ من الخادم (ترحيل 0062) — null قبله فلا يُقال رقم. */
  const [reportNo, setReportNo] = useState<number | null>(null);
  const idRef = useRef(newProblemReportId());
  const sendingRef = useRef(false);
  const length = textLength(text.trim());
  const dirty = status !== "success" && text.trim().length > 0;

  const submit = useCallback(async (): Promise<boolean> => {
    if (sendingRef.current) return false;
    const trimmed = text.trim();
    const trimmedLength = textLength(trimmed);
    if (trimmedLength < PROBLEM_REPORT_TEXT_MIN || trimmedLength > PROBLEM_REPORT_TEXT_MAX) {
      setStatus("error");
      setErrorMessage(SHORT_TEXT_ERROR);
      return false;
    }
    sendingRef.current = true;
    setStatus("sending");
    setErrorMessage(null);
    try {
      const submitted = await submitProblemReport({
        id: idRef.current,
        text: trimmed,
        screen,
        appVersion: appIdentity,
      });
      setReportNo(submitted.reportNo ?? null);
      setStatus("success");
      setText("");
      /* معرّف جديد لبلاغ لاحق — إعادة الإرسال بعد نجاح لا تكرر البلاغ. */
      idRef.current = newProblemReportId();
      onSubmitted?.();
      return true;
    } catch (error) {
      setStatus("error");
      setErrorMessage(error instanceof ApiError ? error.message : FALLBACK_ERROR);
      return false;
    } finally {
      sendingRef.current = false;
    }
  }, [text, screen, onSubmitted]);

  useBeforeUnloadGuard(dirty);
  /* حارس المغادرة داخل التطبيق عند توفر المزوّد — «حفظ» فيه يرسل البلاغ. */
  useUnsavedChangesGuardIfAvailable({ isDirty: dirty, onSave: submit });

  return (
    <form
      className="micro-problem-report"
      data-testid="problem-report-form"
      onSubmit={event => {
        event.preventDefault();
        void submit();
      }}
    >
      <label className="micro-problem-report__label" htmlFor="problem-report-text">
        ما المشكلة؟
      </label>
      <textarea
        id="problem-report-text"
        className="micro-problem-report__text"
        data-testid="problem-report-text"
        value={text}
        maxLength={PROBLEM_REPORT_TEXT_MAX}
        rows={4}
        onChange={event => {
          setText(event.target.value);
          if (status === "error") {
            setStatus("idle");
            setErrorMessage(null);
          }
        }}
      />
      {length >= COUNTER_FROM ? (
        <p className="micro-problem-report__counter" data-testid="problem-report-counter">
          {length}/{PROBLEM_REPORT_TEXT_MAX}
        </p>
      ) : null}
      <p className="micro-problem-report__note">
        يصل للإدارة مع اسم حسابك والشاشة ونسخة التطبيق. لا ترسل أرقامك ولا بيانات مشروعك.
      </p>
      {status === "success" ? (
        /* ف38 (أمر «أقسام خارج نماذج المال» 2/1/2027): الرقم الذي يراه
         * المرسل هو نفسه في قائمة الإدارة؛ قبله (ترحيل 0062 غير مطبَّق) بلا رقم. */
        <p className="micro-problem-report__success" role="status" data-testid="problem-report-success">
          {reportNo === null ? "وصل بلاغك. شكراً." : `وصل بلاغك، ورقمه ${reportNo}.`}
        </p>
      ) : null}
      {status === "error" && errorMessage !== null ? (
        <p className="micro-problem-report__error" role="alert" data-testid="problem-report-error">
          {errorMessage}
        </p>
      ) : null}
      <Button
        action="save"
        type="submit"
        loading={status === "sending"}
        disabled={text.trim().length === 0}
        data-testid="problem-report-submit"
      >
        {status === "sending" ? "جارٍ الإرسال…" : "أرسل"}
      </Button>
    </form>
  );
}
