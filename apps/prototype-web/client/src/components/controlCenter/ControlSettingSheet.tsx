/**
 * ورقة «غيّر {الاسم}؟» في مركز التحكم (البند 1): القيمة قبل وبعد، والسبب
 * الإلزامي، والتأكيد الثاني حين يطلبه الإعداد (مثل فتح التوصيل للجميع —
 * البند 3ب). خطأ الحفظ يأتي من الصفحة ويظهر داخلها، ويزرا التنفيذ والتراجع
 * متاحان دائماً.
 */
import { useState } from "react";
import { Button, Notice } from "@/components/primitives";
import { controlValueText, type ControlSettingView } from "@/application/admin";
import { needsConfirmation } from "./controlSettingDraft";

/** أقل طول للسبب بعد التقليم — القيمة الموحّدة في شاشات الإدارة والخادم. */
const REASON_MIN = 3;

export function ControlSettingSheet({
  setting,
  value,
  error,
  saving,
  onSave,
  onClose,
}: {
  setting: ControlSettingView;
  /** القيمة الجديدة المطلوبة (التي كتبها المدير، أو السابقة، أو الأصلية). */
  value: unknown;
  error: string | null;
  saving: boolean;
  /** التنفيذ: السبب بعد التقليم، وtrue للتأكيد الثاني حين طُلب. */
  onSave: (reason: string, confirm: boolean | undefined) => void;
  onClose: () => void;
}) {
  const [reason, setReason] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const secondConfirmation = needsConfirmation(setting, value);
  return (
    <section
      className="admin-settings-sheet"
      role="alertdialog"
      aria-label={`تغيير ${setting.name}`}
      data-testid="admin-control-sheet"
    >
      <h2>غيّر {setting.name}؟</h2>
      <p className="admin-settings-value-pair" data-testid="admin-control-before-after">
        <bdi>قبل: {controlValueText(setting, setting.value)}</bdi>
        <bdi>بعد: {controlValueText(setting, value)}</bdi>
      </p>
      {secondConfirmation ? (
        <Notice tone="info" data-testid="admin-control-confirm-text">
          {setting.confirmText}
        </Notice>
      ) : null}
      <label className="micro-field">
        <span className="micro-field-label">السبب</span>
        <textarea
          data-testid="admin-control-reason"
          value={reason}
          onChange={event => setReason(event.target.value)}
          rows={3}
        />
      </label>
      {secondConfirmation ? (
        <label className="admin-control-confirm">
          <input
            type="checkbox"
            data-testid="admin-control-confirm"
            checked={confirmed}
            onChange={event => setConfirmed(event.target.checked)}
          />
          <span>أؤكد المتابعة بعد قراءة التحذير.</span>
        </label>
      ) : null}
      {error !== null ? <Notice tone="error">{error}</Notice> : null}
      <div className="admin-settings-sheet-actions">
        <Button
          action="create"
          loading={saving}
          disabled={reason.trim().length < REASON_MIN || (secondConfirmation && !confirmed)}
          data-testid="admin-control-confirm-save"
          onClick={() => onSave(reason.trim(), secondConfirmation ? true : undefined)}
        >
          غيّر الإعداد
        </Button>
        <Button action="secondary" onClick={onClose} data-testid="admin-control-cancel">
          تراجع
        </Button>
      </div>
    </section>
  );
}
