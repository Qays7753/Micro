/**
 * ورقة دعوة الشاشة الرئيسية S-10 (سوق Micro — الموجة 6، أمر
 * docs/market/orders/wave-6.md الخطوتان 0 و3؛ المواصفة S-10 والكونسبت §19.1):
 * أيقونة install 24، والعنوان «أضف Micro لشاشتك الرئيسية»، والنص «لتصلك
 * تنبيهات إعلاناتك.»، والخطوات بحسب الهاتف — iPhone: الخطوات الثلاث كما
 * في G-05؛ أندرويد مع نافذة التثبيت المتاحة: زر primary «أضف الآن» يفتح
 * نافذة المتصفح؛ أندرويد بلا النافذة: خطوة قائمة المتصفح ⋮؛ ثم «ليس الآن»
 * (variant=text). لا تُعرض إن كان التطبيق مضافاً أصلاً (display-mode:
 * standalone — البوابة قبل الاستدعاء) وبعد الإضافة/«ليس الآن»/العرض لا
 * تعود أبداً (علم install_invite_state بترحيل 0036 — التسجيل عند الأب في
 * S-01 بنتائجه الثلاث). كشف الهاتف والنافذة من وحدة pwa/install القائمة
 * (لا بنية جديدة). فصل DOC-034 عن الصفحة.
 */

import { useEffect, useState } from "react";
import { MarketSheet } from "@/components/market/MarketSheet";
import { MARKET_ICONS } from "@/components/market/marketIcons";
import {
  isBeforeInstallPromptEvent,
  isIosSafari,
  isStandaloneMode,
  type BeforeInstallPromptEvent,
} from "@/pwa/install";
import { t } from "@/application/market/strings";

export interface InstallInviteSheetProps {
  open: boolean;
  /** إغلاق الورقة بلا قرار (سجّل «عُرض»). */
  onDismiss: () => void;
  /** «ليس الآن» — يمنع التكرار (سجّل not_now). */
  onNotNow: () => void;
  /** بعد إتمام الإضافة (سجّل added) — نافذة المتصفح نفسها تحسم. */
  onAdded: () => void;
}

export function InstallInviteSheet({ open, onDismiss, onNotNow, onAdded }: InstallInviteSheetProps) {
  const [isIos, setIsIos] = useState(false);
  const [promptEvent, setPromptEvent] = useState<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    if (!open) return;
    /* الكشف من وحدة pwa القائمة (لا بنية جديدة) — أندرويد بلا النافذة
     * يعرض خطوة القائمة ⋮، ومعها الزر «أضف الآن» يفتح نافذة المتصفح. */
    setIsIos(isIosSafari());
    function handleBeforeInstallPrompt(event: Event) {
      if (!isBeforeInstallPromptEvent(event) || isStandaloneMode()) return;
      event.preventDefault();
      setPromptEvent(event);
    }
    function handleAppInstalled() {
      setPromptEvent(null);
    }
    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    window.addEventListener("appinstalled", handleAppInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
      window.removeEventListener("appinstalled", handleAppInstalled);
    };
  }, [open]);

  const addNow = async () => {
    if (promptEvent === null) return;
    try {
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      if (choice.outcome === "accepted") onAdded();
    } catch {
      /* النافذة لم تفتح — تبقى الورقة بلا قرار (يعيدها المستخدم). */
    }
  };

  return (
    <MarketSheet title={t("mk.inv.title")} open={open} onDismiss={onDismiss} testId="market-install-invite">
      <div className="market-inv">
        <span className="market-inv__icon" aria-hidden="true">
          <MARKET_ICONS.install size={24} strokeWidth={1.5} />
        </span>
        <h2 className="market-inv__title">{t("mk.inv.title")}</h2>
        <p className="market-inv__body">{t("mk.inv.body")}</p>

        {isIos ? (
          /* iPhone: الخطوات الثلاث كما في G-05. */
          <ol className="market-inv__steps" data-testid="market-inv-steps-ios">
            <li>{t("mk.inv.step_iphone_share")}</li>
            <li>{t("mk.inv.step_iphone_add")}</li>
            <li>{t("mk.inv.step_iphone_open")}</li>
          </ol>
        ) : promptEvent !== null ? (
          /* أندرويد مع نافذة التثبيت: «أضف الآن» يفتح نافذة المتصفح. */
          <div className="market-inv__actions" data-testid="market-inv-android-prompt">
            <button
              type="button"
              className="market-sheet-action--primary"
              onClick={() => void addNow()}
              data-testid="market-inv-add-now"
            >
              {t("mk.inv.add_now")}
            </button>
          </div>
        ) : (
          /* أندرويد بلا النافذة: قائمة المتصفح ⋮. */
          <p className="market-inv__menu-step" data-testid="market-inv-android-menu">
            {t("mk.inv.android_menu")}
          </p>
        )}

        <button
          type="button"
          className="market-inv__not-now"
          onClick={onNotNow}
          data-testid="market-inv-not-now"
        >
          {t("mk.inv.not_now")}
        </button>
      </div>
    </MarketSheet>
  );
}
