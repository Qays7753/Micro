/**
 * ListingStatusBadge (سوق Micro — الموجة 5، أمر docs/market/orders/wave-5.md
 * الخطوة 4؛ مواصفة الشاشات 2.1.10 والكونسبت §17.1): شارة حالة الإعلان في
 * صفوف إعلاناتي — التسمية من تطبيق 3.1 والنغمة والأيقونة بحسب الجدول
 * (neutral/info/waiting/problem/done بمكافئات lucide القريبة بالوزن نفسه —
 * مظلة MK-11). `extraStatus` شارة ثانية بجانبها («تعديل قيد المراجعة»
 * للمنشور المعدل — §17.4). النصوص من الكتالوج حصراً.
 */

import { t } from "@/application/market/strings";
import { MARKET_ICONS } from "./marketIcons";
import { statusKeyOf, statusToneOf } from "@/application/market";

export interface ListingStatusBadgeProps {
  status: string;
  /** «تعديل قيد المراجعة» — النسخة المعدلة تنتظر (2.1.9 extraStatus). */
  revisionPending?: boolean;
  testId?: string;
}

const ICONS: Record<string, typeof MARKET_ICONS.prohibit> = {
  draft: MARKET_ICONS.pencil,
  pending: MARKET_ICONS.hourglass,
  needs_edit: MARKET_ICONS.notePencil,
  rejected: MARKET_ICONS.xCircle,
  published: MARKET_ICONS.checkCircle,
  needs_confirm: MARKET_ICONS.clockCountdown,
  hidden: MARKET_ICONS.eyeSlash,
  paused: MARKET_ICONS.pauseCircle,
  admin_suspended: MARKET_ICONS.prohibit,
};

export function ListingStatusBadge({ status, revisionPending = false, testId }: ListingStatusBadgeProps) {
  const tone = statusToneOf(status);
  const key = statusKeyOf(status) ?? "mk.ml.status_admin";
  const Icon = ICONS[status] ?? MARKET_ICONS.prohibit;
  return (
    <span className="market-status-badges" data-testid={testId ?? "market-listing-status-badge"}>
      <span className={`market-status-badge market-status-badge--${tone}`}>
        <Icon size={14} strokeWidth={1.5} aria-hidden="true" />
        <span>{t(key)}</span>
      </span>
      {revisionPending ? (
        <span className="market-status-badge market-status-badge--info" data-testid="market-revision-badge">
          <MARKET_ICONS.hourglass size={14} strokeWidth={1.5} aria-hidden="true" />
          <span>{t("mk.ml.revision_pending")}</span>
        </span>
      ) : null}
    </span>
  );
}
