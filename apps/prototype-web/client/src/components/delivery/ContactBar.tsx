/**
 * ديليفري v2 — التواصل بين الطرفين (خطة التسليم 2ب، المواصفة §2.2.11
 * والكونسبت §1.3): زرّا «اتصل» و«واتساب» مع الرقم.
 *
 *  - «اتصل» رابط tel: بالدولي — على الهاتف يفتح شاشة الاتصال، وعلى
 *    التابلت والحاسوب يبقى الرقم ظاهراً مع «انسخ الرقم» (bديل الجهاز
 *    الذي لا يتصل — المواصفة 2.3.1): الرقم مطبوع دائماً مع زر النسخ.
 *  - «واتساب» يفتح https://wa.me/9627… والرسالة الجاهزة مرمّزة في ?text=
 *    (13.4) — يعدّلها المستخدم في واتساب قبل الإرسال.
 *  - showNumber=false يحل مكان الزر الرئيسي في NextActionCard (الرقم ظاهر
 *    في القسم الذي تحت البطاقة مباشرة).
 *  - «ذكّره عبر واتساب» حالة خاصة من زر واتساب نفسه برسالة التذكير 13.2.
 *
 * لغة الأرقام: هاتف أردني بصيغة دولية (962…) بلا + في wa.me وبلا مسافات.
 */
import { useState } from "react";
import { t } from "@/application/delivery/strings";

export interface ContactBarProps {
  /** رقم الهاتف بصيغة دولية بلا «+» ولا مسافات — مثل 962790000000. */
  phone: string;
  /** القنوات: الافتراضي «اتصل» و«واتساب»؛ "call" فقط لـ«اسأل عن» والإدارة. */
  channels?: "both" | "call";
  /** إظهار سطر الرقم — false حين يحل مكان الزر الرئيسي في NextActionCard. */
  showNumber?: boolean;
  /** الرسالة الجاهزة (13.4) — غيابها يعني «بلا رسالة» (ملف السائق). */
  whatsappMessage?: string | null;
  /** «ذكّره عبر واتساب» (ص1): تسمية الزر ورسالة التذكير 13.2 بدلها. */
  remindLabel?: string | null;
}

/** صيغة الرقم الأردني للعرض: +962… حيثما طبع. */
export function phoneDisplay(phone: string): string {
  return `+${phone}`;
}

/** رابط wa.me مع الرسالة مرمّزة في ?text= حرفياً. */
export function whatsappLink(phone: string, message: string | null): string {
  const base = `https://wa.me/${phone}`;
  return message === null || message === undefined || message === ""
    ? base
    : `${base}?text=${encodeURIComponent(message)}`;
}

/** رابط الاتصال الدولي. */
export function telLink(phone: string): string {
  return `tel:+${phone}`;
}

export function ContactBar({
  phone,
  channels = "both",
  showNumber = true,
  whatsappMessage = null,
  remindLabel = null,
}: ContactBarProps) {
  const [copied, setCopied] = useState(false);
  const whatsapp = channels === "both";
  const whatsappLabel = remindLabel ?? t("comp.whatsapp");

  return (
    <div className="micro-dl-contact" data-testid="contact-bar">
      {showNumber ? (
        <p className="micro-dl-contact-number" data-testid="contact-number">
          {phoneDisplay(phone)}
          <button
            type="button"
            className="micro-dl-contact-copy"
            data-testid="contact-copy"
            onClick={() => {
              navigator.clipboard
                ?.writeText(phoneDisplay(phone))
                .then(() => {
                  setCopied(true);
                })
                .catch(() => setCopied(false));
            }}
          >
            {copied ? t("comp.number_copied") : t("comp.copy_number")}
          </button>
        </p>
      ) : null}
      <div className="micro-dl-contact-actions">
        <a className="micro-dl-contact-call" data-testid="contact-call" href={telLink(phone)}>
          {t("comp.call")}
        </a>
        {whatsapp ? (
          <a
            className="micro-dl-contact-whatsapp"
            data-testid="contact-whatsapp"
            href={whatsappLink(phone, whatsappMessage)}
            target="_blank"
            rel="noopener noreferrer"
          >
            {whatsappLabel}
          </a>
        ) : null}
      </div>
    </div>
  );
}
