/**
 * M5.2 (UX §2.0 C-09 «صف الطلب»): اسم العميل (أو «بدون اسم») · وصف أول
 * بند · الحالة `st.*` · «المدفوع {X} من {Y}» أو «المدفوع {X}» · زر سياقي
 * على طرفه. كبسة الصف ← P-21 (تفاصيل الطلب).
 *
 * كل قيمة تمر جاهزة من الأب (أرقام §8.2 من استجابة الخادم نصًا)؛ المكوّن
 * عرض خالص — لا حساب ولا تحويل.
 */
import { useLocation } from "wouter";
import { t, type ManageStringKey } from "@/application/manage/strings";
import { fill } from "@/application/manage/presentation";

/** مفتاح الحالة §6 → نص الكتالوج (st.*). */
const STATUS_KEYS: Readonly<Record<string, ManageStringKey>> = {
  scheduled: "st.scheduled",
  overdue: "st.overdue",
  delivered_unpaid: "st.delivered_unpaid",
  completed: "st.completed",
  cancelled: "st.cancelled",
};

export function saleStatusText(status: string): string {
  const key = STATUS_KEYS[status];
  return key === undefined ? status : t(key);
}

export interface OrderRowProps {
  /** معرف الطلب (مسار P-21). */
  saleId: string;
  /** اسم العميل أو null («بدون اسم» l.no_name). */
  customerName: string | null;
  /** وصف أول بند (من قراءة الخادم). */
  firstLineDescription: string;
  /** حالة §6 (st.*). */
  status: string;
  /** نص «المدفوع…» جاهز من الأب (l.paid_of/l.paid_only المستوفى). */
  paidText: string;
  /** سطر إضافي في الميتا (P-12: «تاريخ التسليم المخطط: …») — نص جاهز. */
  plannedText?: string;
  /** زر سياقي على طرف الصف (اختياري): نصه الكتالوجي ووجهته. */
  action?: { labelKey: ManageStringKey; onClick: () => void };
  /** إظهار شارة الحالة (P-12 بلا شارة «متأخر» ولا ألوان تحذير — §7.2). */
  showStatus?: boolean;
}

export function OrderRow({
  saleId,
  customerName,
  firstLineDescription,
  status,
  paidText,
  plannedText,
  action,
  showStatus = true,
}: OrderRowProps) {
  const [, navigate] = useLocation();
  return (
    <div className="micro-manage-row">
      <div className="micro-manage-row__main">
        <button
          type="button"
          className="micro-manage-row__title"
          onClick={() => navigate(`/manage/sale/${saleId}`)}
        >
          {customerName ?? t("l.no_name")}
        </button>
        {showStatus ? <span className="micro-manage-chip">{saleStatusText(status)}</span> : null}
      </div>
      <div className="micro-manage-row__meta">
        <button
          type="button"
          className="micro-manage-row__meta-text"
          onClick={() => navigate(`/manage/sale/${saleId}`)}
        >
          {firstLineDescription}
        </button>
        {plannedText !== undefined ? <span>{plannedText}</span> : null}
        <span>{paidText}</span>
      </div>
      {action ? (
        <div className="micro-manage-row__actions">
          <button type="button" className="micro-manage-link" onClick={action.onClick}>
            {t(action.labelKey)}
          </button>
        </div>
      ) : null}
    </div>
  );
}

/** نصا «المدفوع…» الجاهزان من الخادم بالصيغتين (F5 — قرار المالك AQ-1
 *  على R-20): التقرير ٣ منازل لكل قوائم C-09 خارج «مشروعي الآن»، واللوحة
 *  مدوّرة لسطح «مشروعي الآن» وحده — الصيغتان من موديول القراءة الواحد
 *  بالخادم (لا تنسيق مال بالعميل — R-23). */
export interface PaidIndicatorTexts {
  paidTextReport: string;
  ofTextReport: string | null;
  paidTextDashboard: string;
  ofTextDashboard: string | null;
}

/** «المدفوع {X} من {Y}» قبل التسليم بلا سعر نهائي: «المدفوع {X}» فقط (§6).
 *  X وY نصان جاهزان من الخادم (جاءت مع الصف — لا تُحسب هنا): الصيغة
 *  المدوّرة لسطح «مشروعي الآن» وحده (P-10)، و٣ منازل بكل قائمة أخرى
 *  (P-12 وP-20 وP-21…). */
export function paidOfText(texts: PaidIndicatorTexts, surface: "dashboard" | "report"): string {
  const paidText = surface === "dashboard" ? texts.paidTextDashboard : texts.paidTextReport;
  const ofText = surface === "dashboard" ? texts.ofTextDashboard : texts.ofTextReport;
  return ofText === null
    ? fill("l.paid_only", { X: paidText })
    : fill("l.paid_of", { X: paidText, Y: ofText });
}
