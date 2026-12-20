/**
 * ورقتا نصيحة الأمان وطلب الدخول (سوق Micro — الموجة 3، أمر
 * docs/market/orders/wave-3.md الخطوة 2): SafetySheet (M-13 — النص الحرفي
 * 10.3 وزر «فهمت، تابع») وLoginSheet (M-12 — أيقونة الفعل وعنوانه الستة
 * والنص الثابت وزر الدخول) — على MarketSheet والنصوص من كتالوج mk.*.
 * البلاغ والوصول في ActionSheets.tsx (فصل DOC-034).
 */

import { MARKET_ICONS } from "./marketIcons";
import { t } from "@/application/market/strings";
import { MarketSheet } from "./MarketSheet";

/* ─── SafetySheet: نصيحة الأمان (M-13 — 10.3 حرفياً) ─── */

export interface SafetySheetProps {
  open: boolean;
  onDismiss: () => void;
  /** «فهمت، تابع»: تسجل القراءة ثم تنفذ التواصل الذي بدأه المستخدم. */
  onConfirm: () => void;
}

export function SafetySheet({ open, onDismiss, onConfirm }: SafetySheetProps) {
  const SafetyIcon = MARKET_ICONS.safety;
  return (
    <MarketSheet title={t("mk.m13.title")} open={open} onDismiss={onDismiss} testId="market-safety-sheet">
      <div className="market-safety">
        <span className="market-safety__icon">
          <SafetyIcon size={24} strokeWidth={1.5} aria-hidden="true" />
        </span>
        <p className="market-safety__text" data-testid="market-safety-text">
          {t("mk.m13.text")}
        </p>
        <button
          type="button"
          className="market-sheet-action--primary"
          onClick={onConfirm}
          data-testid="market-safety-confirm"
        >
          {t("mk.m13.confirm")}
        </button>
      </div>
    </MarketSheet>
  );
}

/* ─── LoginSheet: طلب الدخول (M-12 — العناوين الستة) ─── */

export type LoginSheetAction = "contact" | "save" | "report" | "add" | "mine" | "saved";

const LOGIN_TITLES: Record<LoginSheetAction, Parameters<typeof t>[0]> = {
  contact: "mk.m12.contact",
  save: "mk.m12.save",
  report: "mk.m12.report",
  add: "mk.m12.add",
  mine: "mk.m12.mine",
  saved: "mk.m12.saved",
};

export interface LoginSheetProps {
  open: boolean;
  onDismiss: () => void;
  action: LoginSheetAction;
  /** زر الدخول — يمرر موقع الرجوع (useNetworkSession().signIn). */
  onSignIn: () => void;
}

export function LoginSheet({ open, onDismiss, action, onSignIn }: LoginSheetProps) {
  const icon =
    action === "contact"
      ? MARKET_ICONS.phone
      : action === "save" || action === "saved"
        ? MARKET_ICONS.save
        : action === "report"
          ? MARKET_ICONS.report
          : action === "add"
            ? MARKET_ICONS.add
            : MARKET_ICONS.history;
  const ActionIcon = icon;
  return (
    <MarketSheet
      title={t(LOGIN_TITLES[action])}
      open={open}
      onDismiss={onDismiss}
      testId="market-login-sheet"
    >
      <div className="market-login">
        <span className="market-login__icon">
          <ActionIcon size={24} strokeWidth={1.5} aria-hidden="true" />
        </span>
        <p className="market-login__body" data-testid="market-login-body">
          {t("mk.m12.body")}
        </p>
        <button
          type="button"
          className="market-sheet-action--primary"
          onClick={onSignIn}
          data-testid="market-login-signin"
        >
          {t("mk.guest.signin")}
        </button>
      </div>
    </MarketSheet>
  );
}
