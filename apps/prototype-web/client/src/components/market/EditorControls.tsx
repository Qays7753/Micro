/**
 * عناصر تحكم المحرر المشتركة (سوق Micro — الموجة 4، أمر
 * docs/market/orders/wave-4.md الخطوة 3، والخطوة 4): StepProgress (شريط
 * التقدم الرفيع بأربعة أجزاء — S-05)، وTimePicker (حقل وقت «من/إلى»
 * بصيغة HH:MM)، وObjectRow (صف الكائن: بادئ/عنوان/سطر/نهاية —
 * 2.1.9/الاختيارات)، وQuantityStepper (مقياس الكمية بخطوة المضاعف — نمط
 * حاسبة الموجة 3 نفسه)، وChoiceField (حقل الاختيار الذي يفتح ورقة —
 * 2.2.4: نص بوضع القراءة وسهم نهاية، والضغط في أي مكان يفتح الورقة).
 * النصوص من كتالوج mk.* حصراً.
 */

import { MARKET_ICONS } from "./marketIcons";
import { t } from "@/application/market/strings";

/* ─── ChoiceField: حقل الاختيار الذي يفتح ورقة (2.2.4) ─── */

export interface ChoiceFieldProps {
  label: string;
  /** نص الاختيار («التغليف والتعبئة · علب وصناديق كرتون») — null = فارغ. */
  value: string | null;
  placeholder?: string;
  error?: string | null;
  onClick: () => void;
  testId?: string;
}

export function ChoiceField({ label, value, placeholder, error, onClick, testId }: ChoiceFieldProps) {
  const CaretIcon = MARKET_ICONS.chevron;
  return (
    <div className="market-field">
      <span className="market-field__label">{label}</span>
      <button
        type="button"
        className="market-choice-field"
        aria-haspopup="dialog"
        aria-label={value === null ? label : `${label}، ${value}`}
        onClick={onClick}
        data-testid={testId}
      >
        <span
          className={
            value === null
              ? "market-choice-field__value market-choice-field__value--empty"
              : "market-choice-field__value"
          }
        >
          {value ?? placeholder ?? ""}
        </span>
        <CaretIcon size={20} strokeWidth={1.5} aria-hidden="true" />
      </button>
      {error != null ? (
        <span className="market-field__error" data-testid="market-field-error">
          {error}
        </span>
      ) : null}
    </div>
  );
}

/* ─── StepProgress: شريط التقدم الرفيع (S-05 — أربعة أجزاء آخرها المعاينة) ─── */

export interface StepProgressProps {
  /* 0 = الخطوة الأولى «بيانات المورد» قبل خطوات الإعلان (ف33) — لا جزء
   * مكتمل منها؛ 1..4 والرابع المعاينة (ح22: track وbrand-anchor). */
  current: 0 | 1 | 2 | 3 | 4;
}

export function StepProgress({ current }: StepProgressProps) {
  return (
    <div className="market-step-progress" data-testid="market-step-progress" aria-hidden="true">
      {[1, 2, 3, 4].map(part => (
        <span
          key={part}
          className={
            current > 0 && part <= current
              ? "market-step-progress__part market-step-progress__part--done"
              : "market-step-progress__part"
          }
        />
      ))}
    </div>
  );
}

/* ─── TimePicker: حقل الوقت «من/إلى» (S-05.3 — HH:MM) ─── */

export interface TimePickerProps {
  label: string;
  value: string | null;
  onChange: (value: string | null) => void;
}

export function TimePicker({ label, value, onChange }: TimePickerProps) {
  return (
    <label className="market-time-picker">
      <span className="market-time-picker__label">{label}</span>
      <input
        type="time"
        className="market-time-picker__input"
        value={value ?? ""}
        onChange={event => onChange(event.target.value === "" ? null : event.target.value)}
        data-testid="market-time-input"
      />
    </label>
  );
}

/* ─── ObjectRow: صف الكائن (بادئ اختياري وعنوان وسطر ونهاية) ─── */

export interface ObjectRowProps {
  leading?: React.ReactNode;
  label: string;
  caption?: string;
  trailing?: React.ReactNode;
  selected?: boolean;
  onClick?: () => void;
  as?: "button" | "div";
  testId?: string;
}

export function ObjectRow({
  leading,
  label,
  caption,
  trailing,
  selected = false,
  onClick,
  as = "div",
  testId,
}: ObjectRowProps) {
  const content = (
    <>
      {leading !== undefined ? <span className="market-object-row__leading">{leading}</span> : null}
      <span className="market-object-row__label">{label}</span>
      {caption !== undefined ? <span className="market-object-row__caption">{caption}</span> : null}
      {trailing !== undefined ? <span className="market-object-row__trailing">{trailing}</span> : null}
    </>
  );
  if (as === "button" || onClick !== undefined) {
    return (
      <button
        type="button"
        className={selected ? "market-object-row market-object-row--selected" : "market-object-row"}
        aria-pressed={selected}
        onClick={onClick}
        data-testid={testId}
      >
        {content}
      </button>
    );
  }
  return (
    <div className="market-object-row" data-testid={testId}>
      {content}
    </div>
  );
}

/* ─── QuantityStepper: مقياس الكمية بخطوة المضاعف (نمط حاسبة 2.1.7/القرار 8) ─── */

export interface QuantityStepperProps {
  /** الكمية الحالية (نص رقمي حتى 3 منازل). */
  value: string;
  minQty: string;
  multiplier: string;
  onChange: (value: string) => void;
}

function toMilli(value: string): number {
  const number = Number(value);
  return Number.isFinite(number) ? Math.ceil(number * 1000) : 0;
}

function fromMilli(milli: number): string {
  const whole = Math.floor(milli / 1000);
  const fraction = milli % 1000;
  return fraction === 0 ? String(whole) : `${whole}.${String(fraction).padStart(3, "0").replace(/0+$/, "")}`;
}

export function QuantityStepper({ value, minQty, multiplier, onChange }: QuantityStepperProps) {
  const minMilli = toMilli(minQty || "1");
  const stepMilli = toMilli(multiplier || "1") || 1000;
  const currentMilli = toMilli(value || minQty || "1") || minMilli;
  const change = (delta: number) => {
    const next = Math.max(minMilli, currentMilli + delta * stepMilli);
    onChange(fromMilli(next));
  };
  const MinusIcon = MARKET_ICONS.minus;
  const PlusIcon = MARKET_ICONS.add;
  return (
    <div className="market-qty-stepper" data-testid="market-qty-stepper">
      <button
        type="button"
        className="market-qty-stepper__button"
        onClick={() => change(-1)}
        disabled={currentMilli <= minMilli}
        aria-label={t("mk.ed.qty_less")}
      >
        <MinusIcon size={16} strokeWidth={1.5} aria-hidden="true" />
      </button>
      <input
        type="text"
        inputMode="decimal"
        className="market-qty-stepper__value"
        value={value}
        onChange={event => onChange(event.target.value)}
        aria-label={t("mk.ed.min_qty")}
        data-testid="market-qty-value"
      />
      <button
        type="button"
        className="market-qty-stepper__button"
        onClick={() => change(1)}
        aria-label={t("mk.ed.qty_more")}
      >
        <PlusIcon size={16} strokeWidth={1.5} aria-hidden="true" />
      </button>
    </div>
  );
}
