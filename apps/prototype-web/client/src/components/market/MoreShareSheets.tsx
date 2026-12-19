/**
 * ورقتا more والمشاركة (سوق Micro — الموجة 3، أمر docs/market/orders/
 * wave-3.md الخطوة 2): MoreSheet («شارك» و«أبلغ عن الإعلان» وبعد البلاغ
 * يحل السطر «أبلغت عن هذا الإعلان.» محل البلاغ — M-14) وShareSheet (نص
 * المشاركة 10.2 بقائمة مشاركة الجهاز، وبلا دعم نسخ الرابط مع «نُسخ
 * الرابط») — على MarketSheet والنصوص من كتالوج mk.* وحدها. بقية الأوراق
 * في SafetyLoginSheets.tsx وActionSheets.tsx (فصل DOC-034 للشريط الطبيعي).
 */

import { useState } from "react";
import { MARKET_ICONS } from "./marketIcons";
import { t } from "@/application/market/strings";
import { MarketSheet } from "./MarketSheet";

/* ─── MoreSheet: «شارك» و«أبلغ عن الإعلان» (M-09 ورقة more) ─── */

export interface MoreSheetProps {
  open: boolean;
  onDismiss: () => void;
  onShare: () => void;
  /** البلاغ للمشتري وحده — بلا معالج (المالك) تُخفى صفوف البلاغ كلها
   * من ورقة more فبقى «شارك» وحده (أمر الموجة 3 الخطوة 3). */
  onReport?: () => void;
  /** بعد البلاغ: السطر يحل محل عنصر البلاغ (M-14). */
  reported?: boolean;
}

export function MoreSheet({ open, onDismiss, onShare, onReport, reported = false }: MoreSheetProps) {
  const ShareIcon = MARKET_ICONS.share;
  const ReportIcon = MARKET_ICONS.report;
  const CheckIcon = MARKET_ICONS.check;
  return (
    <MarketSheet title={t("mk.d.more")} open={open} onDismiss={onDismiss} testId="market-more-sheet">
      <ul className="market-sheet-actions">
        <li>
          <button
            type="button"
            className="market-sheet-action"
            onClick={onShare}
            data-testid="market-more-share"
          >
            <ShareIcon size={20} strokeWidth={1.5} aria-hidden="true" />
            {t("mk.d.more_share")}
          </button>
        </li>
        {reported ? (
          <li className="market-sheet-action--done" data-testid="market-more-reported">
            <CheckIcon size={14} strokeWidth={1.5} aria-hidden="true" />
            {t("mk.d.reported_line")}
            <span className="market-sheet-action__caption">{t("mk.d.reported_caption")}</span>
          </li>
        ) : onReport !== undefined ? (
          <li>
            <button
              type="button"
              className="market-sheet-action"
              onClick={onReport}
              data-testid="market-more-report"
            >
              <ReportIcon size={20} strokeWidth={1.5} aria-hidden="true" />
              {t("mk.d.more_report")}
            </button>
          </li>
        ) : null}
      </ul>
    </MarketSheet>
  );
}

/* ─── ShareSheet: نص 10.2 وقائمة مشاركة الجهاز (M-09 «شارك») ─── */

export interface ShareSheetProps {
  open: boolean;
  onDismiss: () => void;
  /** نص المشاركة الجاهز (10.2) من الصفحة. */
  shareText: string;
}

export function ShareSheet({ open, onDismiss, shareText }: ShareSheetProps) {
  const [copied, setCopied] = useState(false);
  const CopyIcon = MARKET_ICONS.copy;
  const CheckIcon = MARKET_ICONS.check;
  async function share() {
    if (navigator.share !== undefined) {
      try {
        await navigator.share({ title: t("mk.share.title"), text: shareText });
      } catch {
        /* إلغاء المشاركة من قائمة الجهاز — لا خطأ. */
      }
      return;
    }
    await copy();
  }
  async function copy() {
    try {
      await navigator.clipboard?.writeText(shareText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      /* تعذّر النسخ — الزر يعود دون مؤشر. */
    }
  }
  return (
    <MarketSheet title={t("mk.share.title")} open={open} onDismiss={onDismiss} testId="market-share-sheet">
      <p className="market-share__text" data-testid="market-share-text">
        {shareText}
      </p>
      <div className="market-sheet-actions">
        <button
          type="button"
          className="market-sheet-action"
          onClick={() => void share()}
          data-testid="market-share-device"
        >
          {t("mk.share.device")}
        </button>
        <button
          type="button"
          className="market-sheet-action"
          onClick={() => void copy()}
          data-testid="market-share-copy"
        >
          {copied ? (
            <CheckIcon size={16} strokeWidth={1.5} aria-hidden="true" />
          ) : (
            <CopyIcon size={16} strokeWidth={1.5} aria-hidden="true" />
          )}
          {copied ? t("mk.share.link_copied") : t("mk.share.copy_link")}
        </button>
      </div>
    </MarketSheet>
  );
}
