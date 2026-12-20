/**
 * أوراق صف إعلاناتي (سوق Micro — الموجة 5، أمر docs/market/orders/wave-5.md
 * الخطوة 4؛ جدول أزرار الصف 3.1 وقرار 11 وS-09): ورقة «⋯» بصفوف أفعال
 * الحالة بالترتيب الموثق و«احذف» آخرها بنغمة problem، وورقتا تأكيد S-09
 * (الإيقاف والحذف النهائي بلا تراجع) على ConfirmSheet من الموجة 4 حرفياً.
 * كل النصوص من كتالوج mk.ml.* حصراً؛ ورقة التحديث السريع S-02 في ملفها
 * المنفصل (marketMyListingsQuick.tsx — فصل DOC-034 بعد شريط WATCH).
 */

import type { LucideIcon } from "lucide-react";
import { ConfirmSheet } from "@/components/market/EditorSheets";
import { MarketSheet } from "@/components/market/MarketSheet";
import { MARKET_ICONS } from "@/components/market/marketIcons";
import { t } from "@/application/market/strings";
import { ACTION_KEYS, moreActionsOf, type MyListingsAction } from "@/application/market";
import type { MyListingRowDto } from "@/application/market";

/* أيقونة كل فعل (مظلة MK-11 — أقرب مكافئ lucide بالوزن نفسه): أكّد التوفر
 * ✓، والتحديث/التعديل قلم، وإعادة النشر ساعة تاريخ، وإعادة الإظهار عين
 * مقفلة، والاستكمال والإضافة زائد، والمشاركة مشاركة، والإيقاف دائرة
 * إيقاف، والحذف سلة مهملات. */
const ACTION_ICONS: Record<MyListingsAction, LucideIcon | null> = {
  confirm: MARKET_ICONS.checkCircle,
  quick_update: MARKET_ICONS.pencil,
  republish: MARKET_ICONS.history,
  restore: MARKET_ICONS.eyeSlash,
  edit_resend: MARKET_ICONS.notePencil,
  complete: MARKET_ICONS.add,
  edit: MARKET_ICONS.pencil,
  withdraw: MARKET_ICONS.hourglass,
  share: MARKET_ICONS.share,
  pause: MARKET_ICONS.pauseCircle,
  delete: MARKET_ICONS.trash,
  add: MARKET_ICONS.add,
};

export interface RowActionsSheetProps {
  open: boolean;
  row: MyListingRowDto | null;
  onDismiss: () => void;
  onAction: (action: MyListingsAction) => void;
  /** فعل واحد قيد التنفيذ — الأزرار معطلة حتى ينتهي. */
  busy: boolean;
}

/** ورقة «⋯» (Sheet بارتفاع المحتوى) — أفعال الحالة بالترتيب و«احذف» آخرها. */
export function RowActionsSheet({ open, row, onDismiss, onAction, busy }: RowActionsSheetProps) {
  const actions = row === null ? [] : moreActionsOf(row.status);
  return (
    <MarketSheet title={row?.title ?? ""} open={open} onDismiss={onDismiss} testId="market-ml-more">
      <ul className="market-sheet-actions market-ml-more">
        {actions.map(action => {
          const Icon = ACTION_ICONS[action] ?? null;
          return (
            <li key={action}>
              <button
                type="button"
                className={
                  action === "delete" ? "market-sheet-action market-ml-more__danger" : "market-sheet-action"
                }
                disabled={busy}
                onClick={() => onAction(action)}
                data-testid={`market-ml-more-${action}`}
              >
                {Icon !== null ? <Icon size={20} strokeWidth={1.5} aria-hidden="true" /> : null}
                {t(ACTION_KEYS[action])}
              </button>
            </li>
          );
        })}
      </ul>
    </MarketSheet>
  );
}

export interface LifecycleConfirmProps {
  open: boolean;
  onDismiss: () => void;
  onConfirm: () => void;
}

/** S-09 الإيقاف — ConfirmSheet بزريه (القرار 12؛ «ابقِه ظاهراً» الآمن). */
export function PauseConfirmSheet({ open, onDismiss, onConfirm }: LifecycleConfirmProps) {
  return (
    <ConfirmSheet
      open={open}
      title={t("mk.ml.s9.pause_title")}
      body={t("mk.ml.s9.pause_body")}
      confirmLabel={t("mk.ml.s9.pause")}
      cancelLabel={t("mk.ml.s9.pause_keep")}
      onDismiss={onDismiss}
      onConfirm={onConfirm}
    />
  );
}

/** S-09 الحذف النهائي — الزر الخطر problem والآخر «لا تحذف». */
export function DeleteConfirmSheet({ open, onDismiss, onConfirm }: LifecycleConfirmProps) {
  return (
    <ConfirmSheet
      open={open}
      title={t("mk.ml.s9.delete_title")}
      body={t("mk.ml.s9.delete_body")}
      confirmLabel={t("mk.ml.s9.delete")}
      cancelLabel={t("mk.ml.s9.delete_keep")}
      danger
      onDismiss={onDismiss}
      onConfirm={onConfirm}
    />
  );
}
