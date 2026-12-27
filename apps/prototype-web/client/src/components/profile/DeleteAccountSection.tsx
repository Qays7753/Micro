/**
 * 4ج — شرط الإطلاق (خطة التنفيذ §الجزء 4ج): قسم «حذف الحساب» في ملف
 * الحساب — الأشد تدميراً أخيراً (نمط بوابة «ابدأ من جديد» نفسه: الأشد
 * آخر القسم). النمط الصادق: كلمة تأكيد مكتوبة حرفياً «حذف حسابي»، وبيانات
 * مانج الخادمية تُصدَّر وتُنزَّل قبل الحذف (التصدير أولاً — لا حذف لما لم
 * يره المستخدم)، والحدود معلنة في النص: الحجوزات الجارية تمنع الحذف
 * (أكملها أو صفِّها أولاً)، والسجلات المشتركة المكتملة تبقى للطرف الآخر
 * باسم «مستخدم سابق»، وبيانات الجهاز المحلية تبقى (لها «ابدأ من جديد»)،
 * والخروج من كل جهاز فوري. الفشل يوقف كل شيء صادقاً.
 */
import { Trash2 } from "lucide-react";
import { useState } from "react";
import { useLocation } from "wouter";
import { ApiError, deleteAccount, exportAccountMange } from "@/application/network";
import { businessDateFromTimestamp } from "@/presentation/formatters";
import { Button } from "@/components/primitives";

export interface DeleteAccountSectionProps {
  /** بعد الحذف الناجح — الجلسة ماتت خادمياً؛ الصفحة تُعاد تقييمها. */
  onDeleted: () => void;
}

const CONFIRM_PHRASE = "حذف حسابي";

export function DeleteAccountSection({ onDeleted }: DeleteAccountSectionProps) {
  const [, navigate] = useLocation();
  const [confirming, setConfirming] = useState(false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirmDelete(): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      /* التصدير أولاً: بيانات مانج الخادمية (إن وُجدت) تُصدَّر وتُنزَّل —
       * لا يُحذف ما لم يره المستخدم. لا مشروع → لا هضم مطلوباً. */
      let mangeDigest: string | null = null;
      const serverExport = await exportAccountMange();
      if (serverExport.exists && serverExport.digest !== undefined) {
        mangeDigest = serverExport.digest;
        const blob = new Blob([JSON.stringify(serverExport.envelope ?? {}, null, 2)], {
          type: "application/json",
        });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = `micro-manage-server-${businessDateFromTimestamp(new Date().toISOString())}.json`;
        link.click();
        globalThis.setTimeout(() => URL.revokeObjectURL(url), 30_000);
      }
      await deleteAccount(CONFIRM_PHRASE, mangeDigest);
      setBusy(false);
      setConfirming(false);
      onDeleted();
      navigate("/");
    } catch (cause) {
      setBusy(false);
      /* M-14 (phase4): رسالة الخادم التفصيلية أولاً (سبب المنع الصادق — مثل
       * مبلغ التحصيل غير المسوّى عند السائق) ثم رسالة الرمز المعروفة،
       * والفشل العام أخيراً. */
      const details = cause instanceof ApiError ? cause.details : null;
      const detailed =
        details !== null && typeof details === "object" && "message" in details
          ? (details as { message?: unknown }).message
          : null;
      setError(
        typeof detailed === "string" && detailed.length > 0
          ? detailed
          : cause instanceof ApiError
            ? cause.message
            : "تعذر حذف الحساب الآن — بياناتك سليمة. أعد المحاولة.",
      );
    }
  }

  return (
    <section
      className="micro-profile-roles"
      aria-labelledby="account-delete-title"
      data-testid="account-delete"
    >
      <div className="micro-section-title">
        <Trash2 aria-hidden="true" />
        <div>
          <h2 id="account-delete-title">حذف الحساب</h2>
        </div>
      </div>
      <p className="micro-roles-note">
        حذف الحساب نهائي: تُحذف بياناتك المالية على الخادم (بعد تنزيل نسختها أمامك)، وتُغلق جلساتك في كل
        الأجهزة، وأدوارك تُخفى. الحجوزات الجارية تمنع الحذف حتى تكتمل أو تُصفّى، والسجلات المشتركة المكتملة
        تبقى للطرف الآخر باسم «مستخدم سابق». بيانات هذا الجهاز المحلية لا تُمس هنا — «ابدأ من جديد» في
        الإعدادات يمسحها.
      </p>
      {!confirming ? (
        <Button
          action="secondary"
          disabled={busy}
          onClick={() => {
            setTyped("");
            setError(null);
            setConfirming(true);
          }}
        >
          احذف حسابي
        </Button>
      ) : (
        <div className="micro-confirm-box" role="alertdialog" aria-label="تأكيد حذف الحساب">
          <p>
            لكتابة التأكيد اكتب «{CONFIRM_PHRASE}» نفسها في الحقل أدناه. ستُنزَّل نسخة بياناتك المالية على
            الخادم تلقائياً قبل الحذف — احفظها بمكان آمن، فهي نسختك الوحيدة.
          </p>
          <label className="micro-field">
            <span>اكتب «{CONFIRM_PHRASE}» للتأكيد</span>
            <input
              value={typed}
              onChange={event => setTyped(event.target.value)}
              placeholder={CONFIRM_PHRASE}
              data-testid="account-delete-confirm-input"
            />
          </label>
          <div className="micro-form-actions">
            <Button action="quiet" disabled={busy} onClick={() => setConfirming(false)}>
              تراجع — حسابي يبقى
            </Button>
            <Button
              action="destructive"
              disabled={busy || typed.trim() !== CONFIRM_PHRASE}
              onClick={() => void confirmDelete()}
            >
              {busy ? "جارٍ الحذف…" : "احذف الحساب نهائياً"}
            </Button>
          </div>
        </div>
      )}
      {error ? (
        <p className="micro-field-error" role="alert">
          {error}
        </p>
      ) : null}
    </section>
  );
}
