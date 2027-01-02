/**
 * ورقة الخروج من الخطوة الأولى (سوق Micro — أمر «أقسام خارج نماذج المال»
 * 2/1/2027، ف33): حين يُغلق المستخدم الخطوة الأولى وقد كتب فيها شيء،
 * تُقال الحقيقة — ما كتبته محفوظ على هذا الجهاز — وما ينقص لإكمال الملف،
 * ثم خياران بلا اختيار مسبق: «أكمل الآن» أو «أكمل لاحقاً» (يبقي ما كُتب
 * على الجهاز ويخرج). النصوص من كتالوج mk.ed.s3.* حصراً.
 */

import { t } from "@/application/market/strings";
import { MarketSheet } from "@/components/market/MarketSheet";

export interface ProfileExitSheetProps {
  open: boolean;
  /** سطر «ينقص: …» — null إن لم ينقص شيء. */
  missingLine: string | null;
  onFinishNow: () => void;
  onLeave: () => void;
}

export function ProfileExitSheet({ open, missingLine, onFinishNow, onLeave }: ProfileExitSheetProps) {
  return (
    <MarketSheet
      title={t("mk.ed.s3.exit_title")}
      open={open}
      onDismiss={onFinishNow}
      testId="market-profile-exit-sheet"
    >
      <div className="market-exit-sheet">
        {missingLine !== null ? (
          <p className="market-exit-sheet__note" data-testid="market-profile-exit-missing">
            {missingLine}
          </p>
        ) : null}
        <button
          type="button"
          className="market-sheet-action--primary"
          onClick={onLeave}
          data-testid="market-profile-exit-later"
        >
          {t("mk.ed.s3.exit_later")}
        </button>
        <button
          type="button"
          className="market-sheet-action--secondary"
          onClick={onFinishNow}
          data-testid="market-profile-exit-now"
        >
          {t("mk.ed.s3.exit_finish_now")}
        </button>
      </div>
    </MarketSheet>
  );
}
