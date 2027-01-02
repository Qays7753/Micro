/**
 * أمر أساس القالب 2/1/2027 (البند 4): سطر «ماذا سيتغير» — المكوّن الواحد
 * فوق زر الحفظ في كل نموذج. مكان محجوز دائماً (لا يقفز الزر)، ولا يظهر
 * صفر ولا «لا يوجد» قبل وصول الجواب، والفشل يقول «تعذّر عرض التغيير» ولا
 * يمنع الحفظ، والرفض الموصوف يظهر بنص الكتالوج الذي يقول ما العمل.
 *
 * أمر البيع والطلبات 2/1/2027 (البند 2): في نموذج له زرا حفظ (البيع) يُعرض
 * الأثران مختصرين — سطر واحد لكل زر — فلا يأخذ لوح الأزرار نصف الشاشة.
 */
import { t } from "@/application/manage/strings";
import { fill } from "@/application/manage/presentation";
import type { ManageEffectStatus } from "./useManageEffect";

export interface EffectLineState {
  status: ManageEffectStatus;
  lines: string[];
  /** نص الرفض جاهزاً (حالة refused). */
  errorText?: string | null;
}

/** caption: سطر صغير يسمّي الفعل الذي يصفه الأثر حين يكون في الشاشة فعلان.
 *  inline: الاسم والأثر في سطر واحد («حفظ فقط»: …) — للنموذج ذي الزرين.
 *  compact: بلا إطار — المساحة أضيق في اللوح ذي الزرين. */
export function EffectLine({
  state,
  caption,
  inline = false,
  compact = false,
  testId = "manage-effect",
}: {
  state: EffectLineState;
  caption?: string;
  inline?: boolean;
  compact?: boolean;
  testId?: string;
}) {
  const modifier =
    state.status === "loading"
      ? "micro-manage-effect--loading"
      : state.status === "failed"
        ? "micro-manage-effect--failed"
        : state.status === "refused"
          ? "micro-manage-effect--refused"
          : state.status === "ready"
            ? null
            : "micro-manage-effect--empty";
  const cls = [
    "micro-manage-effect",
    compact ? "micro-manage-effect--compact" : null,
    inline ? "micro-manage-effect--inline" : null,
    modifier,
  ]
    .filter(part => part !== null)
    .join(" ");
  if (inline) {
    /* سطر واحد: «{الفعل}»: الأثر — بلا عنوان منفصل. */
    const text =
      caption !== undefined && state.status === "ready" && state.lines.length > 0
        ? fill("s.effect_if_short", { action: caption, effect: state.lines.join(`${t("l.sep")} `) })
        : state.status === "loading"
          ? t("fx.loading")
          : state.status === "failed"
            ? t("fx.failed")
            : state.status === "refused"
              ? (state.errorText ?? "")
              : null;
    return text === null ? (
      /* idle: المكان محجوز بلا محتوى — لا صفر ولا «لا يوجد». */
      <p className={cls} aria-hidden="true" data-testid={testId} />
    ) : (
      <p
        className={cls}
        role={state.status === "loading" ? "status" : state.status === "refused" ? "alert" : undefined}
        data-testid={testId}
      >
        {text}
      </p>
    );
  }
  const captionNode =
    caption === undefined ? null : (
      <p className="micro-manage-effect__caption" data-testid={`${testId}-caption`}>
        {caption}
      </p>
    );
  const body =
    state.status === "loading" ? (
      <p className={cls} role="status" data-testid={testId}>
        {t("fx.loading")}
      </p>
    ) : state.status === "failed" ? (
      <p className={cls} data-testid={testId}>
        {t("fx.failed")}
      </p>
    ) : state.status === "refused" ? (
      <p className={cls} role="alert" data-testid={testId}>
        {state.errorText ?? ""}
      </p>
    ) : state.status === "ready" ? (
      <div className={cls} data-testid={testId}>
        {state.lines.map((line, index) => (
          <p
            key={index}
            className={
              index === 0
                ? "micro-manage-effect__line"
                : "micro-manage-effect__line micro-manage-effect__line--more"
            }
          >
            {line}
          </p>
        ))}
      </div>
    ) : (
      /* idle: المكان محجوز بلا محتوى — لا صفر ولا «لا يوجد». */
      <div className={cls} aria-hidden="true" data-testid={testId} />
    );
  return captionNode === null ? (
    body
  ) : (
    <>
      {captionNode}
      {body}
    </>
  );
}
