/**
 * أمر «تذكير الدين وملخص الطلب على واتساب» 30/12/2026 (و1): ورقة الرسالة
 * الواحدة المشتركة — يستقبل عنواناً ونصاً أولياً جاهزاً من الخادم (كل مبلغ
 * نص جاهز — لا حساب في الواجهة)، يراجعه المستخدم ويعدّله ثم يرسله بنفسه.
 *
 * العقد (قواعد الأمر):
 *  - لا إرسال تلقائي: فتح واتساب أو مشاركة الجهاز لا يعني أن الرسالة
 *    أُرسلت — لا قيد مالي ولا حالة «تم التذكير».
 *  - النص لهذه المرة فقط: التعديل في ذاكرة الورقة وإغلاقها يلغيه؛ لا يُحفظ
 *    على الجهاز ولا على السيرفر ولا يدخل سجلاً.
 *  - «افتح واتساب» رابط حقيقي إلى wa.me بنص الحقل وقت الضغط؛ «مشاركة أخرى»
 *    عبر navigator.share حيث يدعمه الجهاز وإلغاؤه ليس خطأ ولا ينسخ شيئاً؛
 *    «انسخ النص» يعلن نجاحه بـrole=status ويعلن فشله بصدق والنص يبقى.
 *  - نص فارغ أو مسافات: الأزرار الثلاثة معطّلة.
 *  - المبالغ مخفية: النص لا يظهر مباشرة بل إشعار وزر «اعرض الرسالة»؛ ولا
 *    يُرسل «•••» أبداً (النص الحقيقي لا يُقنَّع) ولا يتغير تفضيل الإخفاء.
 *  - الورقة حوار مصرّح (role/aria-modal هنا؛ الحارس يصنفه): التركيز يدخلها
 *    وEscape يغلقها ويعود التركيز إلى الزر الذي فتحها — بعقد ورقات التوصيل
 *    القائم بلا فخ Tab (OD-A11Y).
 */
import { useId, useState } from "react";
import { Button, Notice } from "@/components/primitives";
import { useSheetDialog } from "@/components/delivery/sheetDialogA11y";
import { t } from "@/application/manage/strings";
import { amountsHiddenNow } from "@/lib/moneyVisibility";

/** «افتح واتساب» — النص بعد encodeURIComponent كما ينص الأمر (داخلية). */
function whatsappTextUrl(text: string): string {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError";
}

export function MessageSheet({
  title,
  initialText,
  onClose,
}: {
  title: string;
  initialText: string;
  onClose: () => void;
}) {
  const titleId = useId();
  const labelId = useId();
  const [text, setText] = useState(initialText);
  /* إخفاء المبالغ: يُقرأ عند الفتح؛ «اعرض الرسالة» يكشف النص لهذه المرة
   * وحدها ولا يلمس التفضيل. */
  const [revealed, setRevealed] = useState(false);
  const [copied, setCopied] = useState(false);
  const [failure, setFailure] = useState<"copy" | "share" | null>(null);
  const dialog = useSheetDialog(onClose);
  const textHidden = amountsHiddenNow() && !revealed;
  const blank = text.trim().length === 0;
  const canShare = typeof navigator.share === "function";

  function editText(value: string) {
    setText(value);
    setCopied(false);
    setFailure(null);
  }

  async function copyText() {
    setCopied(false);
    setFailure(null);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setFailure("copy");
    }
  }

  async function shareText() {
    setCopied(false);
    setFailure(null);
    try {
      await navigator.share({ text });
    } catch (error) {
      /* الإلغاء ليس خطأ ولا ينسخ شيئاً (نمط shareDriverProfile). */
      if (isAbortError(error)) return;
      setFailure("share");
    }
  }

  return (
    <>
      <div className="micro-dialog-overlay" onClick={onClose} aria-hidden="true" />
      <section
        className="micro-dialog micro-manage-message-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        ref={dialog.focusRef}
        onKeyDown={dialog.onKeyDown}
        data-testid="manage-message-sheet"
      >
        <h2 id={titleId}>{title}</h2>
        {textHidden ? (
          <>
            <p className="micro-manage-card__line" data-testid="manage-message-hidden-notice">
              {t("w.amounts_hidden_notice")}
            </p>
            <Button action="secondary" block onClick={() => setRevealed(true)}>
              {t("w.show_message")}
            </Button>
          </>
        ) : (
          <div className="micro-manage-field">
            <label className="micro-manage-field__label" htmlFor={labelId}>
              {t("w.message_text")}
            </label>
            <textarea
              id={labelId}
              className="micro-manage-field__input micro-manage-message-sheet__text"
              value={text}
              rows={6}
              onChange={event => editText(event.target.value)}
              data-testid="manage-message-text"
            />
          </div>
        )}
        {copied ? (
          <p className="micro-manage-card__line" role="status">
            {t("w.copied")}
          </p>
        ) : null}
        {failure === "copy" ? <Notice tone="error">{t("w.copy_failed")}</Notice> : null}
        {failure === "share" ? <Notice tone="error">{t("w.share_failed")}</Notice> : null}
        <div className="micro-manage-card__actions">
          {blank ? (
            <a
              className="micro-prim-button micro-prim-button--create micro-prim-button--block micro-manage-message-sheet__link"
              aria-disabled="true"
              data-testid="manage-message-whatsapp"
            >
              <span className="micro-prim-button__label">{t("w.open_whatsapp")}</span>
            </a>
          ) : (
            <a
              className="micro-prim-button micro-prim-button--create micro-prim-button--block micro-manage-message-sheet__link"
              href={whatsappTextUrl(text)}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="manage-message-whatsapp"
            >
              <span className="micro-prim-button__label">{t("w.open_whatsapp")}</span>
            </a>
          )}
          {canShare ? (
            <Button
              action="secondary"
              block
              disabled={blank}
              onClick={() => void shareText()}
              data-testid="manage-message-share"
            >
              {t("w.share_other")}
            </Button>
          ) : null}
          <Button
            action="secondary"
            block
            disabled={blank}
            onClick={() => void copyText()}
            data-testid="manage-message-copy"
          >
            {t("w.copy_text")}
          </Button>
          <Button action="quiet" block onClick={onClose}>
            {t("w.close")}
          </Button>
        </div>
      </section>
    </>
  );
}
