/**
 * أوراق 3ج المشتركة بين أسطح صاحب المشروع والسائق: قائمة الأسباب
 * (Radio من مفاتيح 11.x المغلقة — «على من يُحتسب» خادمي ولا يظهر هنا)
 * وورقة G-06 «بلّغ الإدارة» (سببان بحسب الطرف + ملاحظة إلزامية مع «سبب
 * آخر»). النصوص كلها من الكتالوج dl.*.
 */
import { useState } from "react";
import { useSheetDialog } from "./sheetDialogA11y";
import { Button, Notice } from "@/components/primitives";
import { t, tf, type DeliveryStringKey } from "@/application/delivery/strings";
import { fileDeliveryReport } from "@/application/delivery";

export const OWNER_CANCEL_REASON_KEYS = [
  "customer_cancelled",
  "goods_not_ready",
  "schedule_changed",
  "driver_requested",
  "driver_unreachable",
  "other",
] as const;

export const DRIVER_CANCEL_REASON_KEYS = [
  "personal_circumstance",
  "car_broke_down",
  "goods_not_ready_on_arrival",
  "owner_requested",
  "owner_unreachable",
  "project_suspended",
  "other",
] as const;

export const FAILURE_REASON_KEYS = [
  "customer_did_not_answer",
  "address_wrong",
  "customer_refused",
  "customer_did_not_pay",
  "road_closed",
  "car_problem",
  "other",
] as const;

export const FULL_DAY_FAILURE_REASON_KEYS = [
  "personal_circumstance",
  "car_problem",
  "owner_ended_day",
  "other",
] as const;

export const COD_NOT_RECEIVED_REASON_KEYS = [
  "project_allowed",
  "customer_paid_project_directly",
  "other",
] as const;

export const PROBLEM_REASON_KEYS = [
  "goods_damaged",
  "pieces_missing",
  "very_late",
  "wrong_amount",
  "wrong_person_or_vehicle",
  "other",
] as const;

export const NOT_ARRIVED_REASON_KEYS = [
  "customer_says_not_received",
  "driver_unreachable",
  "driver_says_lost_or_damaged",
  "other",
] as const;

export const OWNER_REPORT_REASON_KEYS = [
  "wrong_person_or_vehicle",
  "rude_behavior",
  "overcharged",
  "money_not_handed",
  "other",
] as const;

export const DRIVER_REPORT_REASON_KEYS = [
  "fare_not_paid",
  "wrong_request_info",
  "wrong_recorded_amount",
  "goods_not_as_described",
  "rude_behavior",
  "other",
] as const;

/** جدول (عائلة:مفتاح السلك) → مفتاح الكتالوج rs.* — «على من يُحتسب»
 * خادمي حصرًا ولا يظهر في الواجهة أبدًا (§11). المفتاح نفسه قد يتكرر بين
 * عائلتين بنص مختلف (مثل «السائق لا يرد») فالعائلة تفصلها. */
const REASON_LABELS: Record<string, DeliveryStringKey> = {
  "oc:customer_cancelled": "rs.oc_customer_cancelled",
  "oc:goods_not_ready": "rs.oc_goods_not_ready",
  "oc:schedule_changed": "rs.oc_schedule_changed",
  "oc:driver_requested": "rs.oc_driver_requested",
  "oc:driver_unreachable": "rs.oc_driver_unreachable",
  "dc:personal_circumstance": "rs.dc_personal_circumstance",
  "dc:car_broke_down": "rs.dc_car_broke_down",
  "dc:goods_not_ready_on_arrival": "rs.dc_goods_not_ready_on_arrival",
  "dc:owner_requested": "rs.dc_owner_requested",
  "dc:owner_unreachable": "rs.dc_owner_unreachable",
  "dc:project_suspended": "rs.dc_project_suspended",
  "df:customer_did_not_answer": "rs.df_customer_did_not_answer",
  "df:address_wrong": "rs.df_address_wrong",
  "df:customer_refused": "rs.df_customer_refused",
  "df:customer_did_not_pay": "rs.df_customer_did_not_pay",
  "df:road_closed": "rs.df_road_closed",
  "df:car_problem": "rs.df_car_problem",
  "fdf:personal_circumstance": "rs.dc_personal_circumstance",
  "fdf:car_problem": "rs.df_car_problem",
  "fdf:owner_ended_day": "rs.fdf_owner_ended_day",
  "cnr:project_allowed": "rs.cnr_project_allowed",
  "cnr:customer_paid_project_directly": "rs.cnr_customer_paid_project_directly",
  "pr:goods_damaged": "rs.pr_goods_damaged",
  "pr:pieces_missing": "rs.pr_pieces_missing",
  "pr:very_late": "rs.pr_very_late",
  "pr:wrong_amount": "rs.pr_wrong_amount",
  "pr:wrong_person_or_vehicle": "rs.pr_wrong_person_or_vehicle",
  "na:customer_says_not_received": "rs.na_customer_says_not_received",
  "na:driver_unreachable": "rs.na_driver_unreachable",
  "na:driver_says_lost_or_damaged": "rs.na_driver_says_lost_or_damaged",
  "rep_o:wrong_person_or_vehicle": "rs.pr_wrong_person_or_vehicle",
  "rep_o:rude_behavior": "rs.rep_d_rude_behavior",
  "rep_o:overcharged": "rs.rep_o_overcharged",
  "rep_o:money_not_handed": "rs.rep_o_money_not_handed",
  "rep_d:fare_not_paid": "rs.rep_d_fare_not_paid",
  "rep_d:wrong_request_info": "rs.rep_d_wrong_request_info",
  "rep_d:wrong_recorded_amount": "rs.rep_d_wrong_recorded_amount",
  "rep_d:goods_not_as_described": "rs.rep_d_goods_not_as_described",
  "rep_d:rude_behavior": "rs.rep_d_rude_behavior",
};

/** نص سبب السلك بحسب عائلته — «other» موحّد؛ المجهول يظهر المفتاح نفسه. */
export function reasonKeyToLabel(key: string, family: string): string {
  if (key === "other") return t("rs.oc_other");
  const mapped = REASON_LABELS[`${family}:${key}`];
  return mapped === undefined ? key : t(mapped);
}

/** تحويل مُدخل «دينار» نصي (مثل "25" أو "25.5" أو "25.125") إلى وحدات
 * صغرى نصية ("25000"/"25500"/"25125") — بلا أرقام عشرية عائمة أبدًا
 * (0.5: المال «د» بثلاث منازل). غير الصالح يرجع null. */
export function majorInputToMinor(text: string): string | null {
  const trimmed = text.trim();
  if (!/^\d{1,6}(\.\d{1,3})?$/.test(trimmed)) return null;
  const [whole, fraction = ""] = trimmed.split(".");
  const paddedFraction = fraction.padEnd(3, "0");
  return `${whole}${paddedFraction}`;
}
/** قائمة أسباب Radio — الصف كله يُضغط وآخر خيار «سبب آخر» دائمًا. */
export function ReasonList({
  keys,
  family,
  name,
  selected,
  onSelect,
}: {
  keys: readonly string[];
  family: string;
  name: string;
  selected: string | null;
  onSelect: (key: string) => void;
}) {
  return (
    <div role="radiogroup" aria-label={name} data-testid="reason-list">
      {keys.map(key => (
        <label key={key} className="micro-dl-field micro-dl-reason" data-testid={`reason-${key}`}>
          <input
            type="radio"
            name={name}
            value={key}
            checked={selected === key}
            onChange={() => onSelect(key)}
          />
          <span>{reasonKeyToLabel(key, family)}</span>
        </label>
      ))}
    </div>
  );
}

/** G-06 «بلّغ الإدارة» — ورقة مشتركة للطرفين (قرار 10: مفتوحة حتى 48
 * ساعة بعد الإغلاق — الخادم يرفق النافذة ويرفض خارجها). */
export function ReportSheet({
  bookingId,
  bookingNo,
  side,
  projectId,
  onDone,
  onClose,
}: {
  bookingId: string;
  bookingNo: number;
  side: "owner" | "driver";
  projectId: string | null;
  onDone: () => void;
  onClose: () => void;
}) {
  const keys = side === "owner" ? OWNER_REPORT_REASON_KEYS : DRIVER_REPORT_REASON_KEYS;
  const [reasonKey, setReasonKey] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  const send = async () => {
    if (reasonKey === null) return;
    setSending(true);
    setError(null);
    try {
      await fileDeliveryReport({
        bookingId,
        reasonKey,
        note: note.trim().length === 0 ? null : note.trim(),
        ...(side === "owner" && projectId !== null ? { projectId } : {}),
      });
      onDone();
    } catch {
      setError(t("v2.error.title"));
    } finally {
      setSending(false);
    }
  };

  /* 6.7 (SYS-50): عقد حوار الورقة — التصريح هنا والحارس يصنفه؛ الخطاف
   * يملك التركيز الأولي وEsc (يغلق) وعودة التركيز. */
  const dialog = useSheetDialog(() => onClose());

  return (
    <section
      className="micro-dl-sheet"
      role="dialog"
      aria-modal="true"
      tabIndex={-1}
      ref={dialog.focusRef}
      onKeyDown={dialog.onKeyDown}
      data-testid="g06-sheet"
      aria-label={t("g06.title")}
    >
      <h2>{t("g06.title")}</h2>
      <p className="micro-dl-body">{tf("g06.booking", { رقم: String(bookingNo) })}</p>
      <ReasonList
        keys={keys}
        family={side === "owner" ? "rep_o" : "rep_d"}
        name="g06-reason"
        selected={reasonKey}
        onSelect={setReasonKey}
      />
      <label className="micro-dl-field">
        <span>{t("g06.note")}</span>
        <textarea
          data-testid="g06-note"
          rows={3}
          maxLength={300}
          value={note}
          onChange={e => setNote(e.target.value)}
        />
      </label>
      {reasonKey === "other" && note.trim().length < 3 ? (
        <p className="micro-dl-body" data-testid="g06-note-error">
          {t("g06.note_error")}
        </p>
      ) : null}
      {error !== null ? <Notice tone="error">{error}</Notice> : null}
      <Button
        data-testid="g06-send"
        disabled={reasonKey === null || sending || (reasonKey === "other" && note.trim().length < 3)}
        onClick={() => void send()}
      >
        {t("g06.send")}
      </Button>
      <Button action="secondary" onClick={onClose}>
        {t("o11.back")}
      </Button>
    </section>
  );
}
