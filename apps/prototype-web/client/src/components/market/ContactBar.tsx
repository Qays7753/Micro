/**
 * ContactBar — شريط التواصل الثابت (سوق Micro — الموجة 3، أمر
 * docs/market/orders/wave-3.md الخطوة 2؛ مواصفة 2.1.7 وM-09 البند 15):
 * زرا «اتصل» و«واتساب» بحجم md بعرض متساوٍ (و«اتصل» وحده بعرض كامل إن
 * لم يكن للإعلان واتساب)، والقناة المفضلة الممتلئ أولاً، وسطر الحالة فوق
 * الزرين (خارج ساعات التواصل أو الحد اليومي)، وسطر الرقم بعد أول ضغطة
 * بـnumberLine=bottom مع زر «انسخ الرقم» (✓ بفحص motion.check-draw وثبات
 * motion.save-hold ثم يعود — بلا Toast وقارئ الشاشة يعلن بأدب «نُسخ
 * الرقم»). onBeforeOpen يُستدعى عند الضغط قبل فتح الرابط ويعيد الرقم:
 * واتساب تفتح نافذة فارغة فوراً ثم يُضبط عنوانها حين يصل الرقم، واتصال
 * يفتح tel: بتغيير العنوان — وإن فشل الطلب تُغلق النافذة وسطر الحالة
 * بالخطأ. مع disabled الزران معطلان ولا استدعاء. المكوّن لا يحفظ ولا
 * يطلب شيئاً بنفسه — الحفظ والطلب للتطبيق (MK-17). الرقم المحلي يوحَّد
 * دولياً لرابط wa.me. النصوص من كتالوج mk.*.
 */

import { useState } from "react";
import type { LucideIcon } from "lucide-react";
import { MARKET_ICONS } from "./marketIcons";
import { t, tf } from "@/application/market/strings";
import { ApiError } from "@/application/network";

export type ContactChannel = "call" | "whatsapp";

export interface ContactBarProps {
  placement: "inline" | "sticky";
  /** القناتان أو «اتصل» وحده حين لا واتساب للإعلان. */
  channels: readonly ContactChannel[];
  /** القناة المفضلة — زرها primary وأولاً (واتساب خارج الساعات). */
  primaryChannel: ContactChannel;
  /** جهاز يتصل؟ (false: ورقة الرقم القائمة للجهاز الذي لا يتصل). */
  canCall: boolean;
  /** سوق-33 (أمر market-part1): خارج ساعات التواصل — واتساب أولاً إن وُجد. */
  offHours?: boolean;
  /** سوق-33: كمية الحاسبة إن غيّرها المشتري — تدخل رسالة التواصل. */
  contactQty?: number | null;
  /** الاسم المعروض للمورد — وصف منطقة قارئ الشاشة. */
  label: string;
  /** الرسالة الجاهزة لواتساب (10.1 — من استجابة الخادم). */
  message: string;
  /** الرقم إن كان معروفاً (محفوظاً على الجهاز) — يظهر سطر الرقم. */
  savedNumber?: string | null;
  /** يطلب الرقم عند الضغط — الطلب نفسه يسجل التواصل (12.6) ويعيد الرقم
   * ومعه رسالة واتساب الجاهزة من الخادم (MK-17: الرسالة من استجابة
   * نقطة التواصل لا محليةً). */
  onBeforeOpen: (
    channel: ContactChannel,
    qty?: number | null,
  ) => Promise<{ phone: string; message?: string }>;
  /** بوابة الضغطة (الموجة 3 الخطوة 4): تُقيَّم قبل فتح أي نافذة — الزائر
   * يرى ورقة الدخول (M-12)، والمسجل غير المقروء نصيحته يراها (M-13) ثم
   * تستكمل الضغطة نفسها من «فهمت، تابع» حيث الإيماءة. أعادت true فقد
   * استُهلكت الضغطة بالكامل (ورقة دخول أو إغلاق نصيحة) ولا تواصل. */
  gate?: (channel: ContactChannel) => Promise<boolean>;
  /** سطر الحالة فوق الزرين (خارج الساعات / الحد اليومي / الفشل). */
  status?: { text: string; icon?: LucideIcon } | null;
  disabled?: boolean;
  testId?: string;
}

/** توحيد رقم أردني محلي لصيغة wa.me الدولية (079… → 96279…). */
export function toInternationalNumber(phone: string): string {
  const digits = phone.replace(/[^\d]/g, "");
  if (digits.startsWith("962")) return digits;
  if (digits.startsWith("0")) return `962${digits.slice(1)}`;
  return digits;
}

export function ContactBar({
  placement,
  channels,
  primaryChannel,
  canCall,
  offHours = false,
  contactQty = null,
  label,
  message,
  savedNumber,
  onBeforeOpen,
  gate,
  status,
  disabled = false,
  testId,
}: ContactBarProps) {
  const [busyChannel, setBusyChannel] = useState<ContactChannel | null>(null);
  const [revealedNumber, setRevealedNumber] = useState<string | null>(savedNumber ?? null);
  const [failed, setFailed] = useState(false);
  /* سوق-31 (أمر market-part1): نص بديل داخل الشريط عند 429 — حد التواصل
   * اليومي بالموردين المختلفين. */
  const [failedText, setFailedText] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const PhoneIcon = MARKET_ICONS.phone;
  const WhatsappIcon = MARKET_ICONS.whatsapp;
  const CopyIcon = MARKET_ICONS.copy;
  const CheckIcon = MARKET_ICONS.check;
  const ErrorIcon = MARKET_ICONS.info;

  async function press(channel: ContactChannel) {
    if (disabled || busyChannel !== null) return;
    setFailed(false);
    setFailedText(null);
    setBusyChannel(channel);
    try {
      /* البوابة أولاً (M-12/M-13): الضغطة للزائر أو قبل قراءة النصيحة
       * ورقةً لا نافذة — ولا يفتح أي مسار قبل حسمها. */
      if (gate !== undefined && (await gate(channel))) {
        return;
      }
      /* واتساب: نافذة فارغة فوراً — بعض المتصفحات تمنع الفتح بعد الانتظار. */
      const whatsappWindow = channel === "whatsapp" ? window.open("", "_blank") : null;
      try {
        const { phone, message: readyMessage } = await onBeforeOpen(channel, contactQty);
        setRevealedNumber(phone);
        if (channel === "whatsapp") {
          const text = readyMessage ?? message;
          const url = `https://wa.me/${toInternationalNumber(phone)}?text=${encodeURIComponent(text)}`;
          if (whatsappWindow !== null && !whatsappWindow.closed) {
            whatsappWindow.location.href = url;
          } else {
            window.open(url, "_blank");
          }
        } else {
          window.location.href = `tel:${phone}`;
        }
      } catch (cause) {
        if (cause instanceof ApiError && cause.status === 429) setFailedText(t("mk.cb.daily_limit"));
        else setFailed(true);
        whatsappWindow?.close();
      }
    } finally {
      setBusyChannel(null);
    }
  }

  /** سوق-33: صيغة عرض الرقم في المواصفة — «079 123 4567». */
  function formatDisplayPhone(phone: string): string {
    const digits = phone.replace(/[^\d]/g, "");
    if (digits.length !== 10 || !digits.startsWith("0")) return phone;
    return `${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6)}`;
  }

  function copyNumber() {
    if (revealedNumber === null) return;
    void navigator.clipboard?.writeText(revealedNumber);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  }

  /* سوق-33: خارج ساعات التواصل يصير واتساب القناة الأولى إن وُجد. */
  const order: ContactChannel[] = [...channels].sort((a, b) => {
    if (offHours) return a === "whatsapp" ? -1 : b === "whatsapp" ? 1 : 0;
    return a === primaryChannel ? -1 : b === primaryChannel ? 1 : 0;
  });
  const statusText =
    failedText !== null ? failedText : failed ? t("mk.cb.fetch_failed") : (status?.text ?? null);
  const StatusIcon = failed ? ErrorIcon : status?.icon;

  return (
    <section
      className={placement === "sticky" ? "market-contact market-contact--sticky" : "market-contact"}
      aria-label={tf("mk.cb.region", { الاسم: label })}
      data-testid={testId ?? "market-contact-bar"}
    >
      {statusText !== null ? (
        <p className="market-contact__status" data-testid="market-contact-status">
          {StatusIcon !== undefined ? <StatusIcon size={16} strokeWidth={1.5} aria-hidden="true" /> : null}
          {statusText}
        </p>
      ) : null}
      <div className="market-contact__buttons">
        {order.map(channel => {
          const isPrimary = channel === primaryChannel;
          const Icon = channel === "call" ? PhoneIcon : WhatsappIcon;
          const busy = busyChannel === channel;
          return (
            <button
              key={channel}
              type="button"
              className={
                isPrimary ? "market-contact__btn market-contact__btn--primary" : "market-contact__btn"
              }
              disabled={disabled || (busyChannel !== null && !busy)}
              aria-busy={busy}
              onClick={() => void press(channel)}
              data-testid={`market-contact-${channel}`}
            >
              <Icon size={20} strokeWidth={1.5} aria-hidden="true" />
              {channel === "call" ? t("mk.cb.call") : t("mk.cb.whatsapp")}
            </button>
          );
        })}
      </div>
      {revealedNumber !== null ? (
        <div className="market-contact__number-line" data-testid="market-contact-number">
          {/* سوق-33: الرقم بصيغة العرض «079 123 4567». */}
          <bdi dir="ltr" className="market-contact__number">
            {formatDisplayPhone(revealedNumber)}
          </bdi>
          <button
            type="button"
            className="market-contact__copy"
            onClick={copyNumber}
            aria-label={copied ? t("mk.cb.number_copied") : t("mk.cb.copy_number")}
            data-testid="market-contact-copy"
          >
            {copied ? (
              <CheckIcon size={16} strokeWidth={1.5} aria-hidden="true" />
            ) : (
              <CopyIcon size={16} strokeWidth={1.5} aria-hidden="true" />
            )}
            <span className="market-sr-only">{t("mk.cb.number_copied")}</span>
          </button>
        </div>
      ) : null}
      {canCall ? null : <span className="market-sr-only">{t("mk.cb.no_call_device")}</span>}
    </section>
  );
}
