/**
 * أمر «أبلغ عن مشكلة» (30/12/2026): سطر «أبلغ عن مشكلة» في فهرس
 * الإعدادات — يفتح نموذج البلاغ. الزائر لا يرى السطر أصلاً: القراءة من
 * مزوّد جلسة القشرة مباشرة (بلا جلب جلسة مستقل من صفحة الإعدادات العامة)
 * — داخل القشرة يظهر للمسجل وحده، وبلا مزوّد (الاختبارات المباشرة) يخفى.
 */
import { ChevronLeft, MessageSquareWarning } from "lucide-react";
import { useContext } from "react";
import { NetworkSessionProviderContext } from "@/app/NetworkSessionContext";

export function SettingsProblemReportEntry({ onOpen }: { onOpen: () => void }) {
  const shell = useContext(NetworkSessionProviderContext);
  if (shell?.session.authenticated !== true) return null;
  return (
    <button
      type="button"
      className="micro-settings-group-row"
      data-testid="settings-problem-report-entry"
      onClick={onOpen}
    >
      <span className="micro-setting-icon">
        <MessageSquareWarning aria-hidden="true" />
      </span>
      <span>
        <b>أبلغ عن مشكلة</b>
        <small>زر لا يعمل أو رقم غريب — قلها للإدارة من داخل التطبيق.</small>
      </span>
      <ChevronLeft aria-hidden="true" />
    </button>
  );
}
