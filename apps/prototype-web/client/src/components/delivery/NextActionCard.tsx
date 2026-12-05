/**
 * ديليفري v2 — NextActionCard (خطة التسليم 2ب، المواصفة §2.1.3): أول ما
 * تحت ContextBar في صفحة الحجز — جملة الحالة وشرحها وزرها حسب الجدول
 * 3.4. البطاقة وظيفياً بطل الصفحة: StatusBadge ثم الجملة (أكبر نص) ثم
 * الشرح ثم الاقتراح/المبالغ ثم الزر الرئيسي (أو ContactBar حين يكون
 * التواصل هو الخطوة التالية) ثم الثانوي المكدّس ثم سطر المهلة.
 *
 *  - بلا مطلوب من هذا الطرف: الشارة والجملة والشرح فقط — البطاقة لا تختفي.
 *  - density=driver: الأزرار بارتفاع لمس السائق (56) — سمة data-density.
 *  - الشارة منطق فقط (لونها لاحقاً بموجب §0.1) — الحالة نص صادق من الكتالوج.
 */
import { t, tf } from "@/application/delivery/strings";
import { ContactBar, type ContactBarProps } from "@/components/delivery/ContactBar";
import type { ReactNode } from "react";

export interface NextActionPrimary {
  /** تسمية الزر الرئيسي (الزر الممتلئ الوحيد في الصفحة). */
  label: string;
  onAction: () => void;
}

export interface NextActionSecondary {
  /** قرار بديل (secondary) أو رابط (text). */
  kind: "secondary" | "text";
  label: string;
  onAction: () => void;
}

export interface NextActionCardProps {
  /** حالة الحجز لعرضها (الشارة) — نص عربي جاهز من الجدول 3.4. */
  status: string;
  /** الجملة — أكبر نص في الشاشة (حتى 3 أسطر). */
  sentence: string;
  /** الشرح (اختياري). */
  explanation?: string | null;
  /** الزر الرئيسي — غيابه = بلا مطلوب من هذا الطرف. */
  primary?: NextActionPrimary | null;
  /** الثانوي المكدّس (قرار بديل أو رابط). */
  secondary?: NextActionSecondary | null;
  /** التواصل حين يكون هو الخطوة التالية: يحل مكان الزر الرئيسي (showNumber=false). */
  contact?: ContactBarProps | null;
  /** سطر المهلة: «إن لم يرد السائق، ينتهي الطلب {الموعد}.». */
  deadline?: string | null;
  /** كتلة الاقتراح أو المبالغ (Well لاحقاً — منطق الآن). */
  well?: ReactNode | null;
  /** عند السائق: لمس 56 وكثافة كبيرة. */
  density?: "owner" | "driver";
}

export function NextActionCard({
  status,
  sentence,
  explanation,
  primary,
  secondary,
  contact,
  deadline,
  well,
  density = "owner",
}: NextActionCardProps) {
  return (
    <section
      className="micro-dl-next-action"
      data-testid="next-action-card"
      role="region"
      aria-label={t("comp.next_action_region")}
      data-density={density}
    >
      <p className="micro-dl-next-status" data-testid="next-action-status">
        {status}
      </p>
      <h2 className="micro-dl-next-sentence" data-testid="next-action-sentence">
        {sentence}
      </h2>
      {explanation ? (
        <p className="micro-dl-next-explanation" data-testid="next-action-explanation">
          {explanation}
        </p>
      ) : null}
      {well ? (
        <div className="micro-dl-next-well" data-testid="next-action-well">
          {well}
        </div>
      ) : null}
      {contact && !primary ? <ContactBar {...contact} showNumber={false} /> : null}
      {primary ? (
        <button
          type="button"
          className="micro-dl-next-primary"
          data-testid="next-action-primary"
          onClick={primary.onAction}
        >
          {primary.label}
        </button>
      ) : null}
      {contact && primary ? <ContactBar {...contact} /> : null}
      {secondary ? (
        <button
          type="button"
          className={`micro-dl-next-secondary micro-dl-next-secondary--${secondary.kind}`}
          data-testid="next-action-secondary"
          data-kind={secondary.kind}
          onClick={secondary.onAction}
        >
          {secondary.label}
        </button>
      ) : null}
      {deadline ? (
        <p className="micro-dl-next-deadline" data-testid="next-action-deadline">
          {tf("comp.deadline_prefix", { الموعد: deadline })}
        </p>
      ) : null}
    </section>
  );
}
