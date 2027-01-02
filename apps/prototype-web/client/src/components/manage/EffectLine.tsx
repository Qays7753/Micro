/**
 * أمر أساس القالب 2/1/2027 (البند 4): سطر «ماذا سيتغير» — المكوّن الواحد
 * فوق زر الحفظ في كل نموذج. مكان محجوز دائماً (لا يقفز الزر)، ولا يظهر
 * صفر ولا «لا يوجد» قبل وصول الجواب، والفشل يقول «تعذّر عرض التغيير» ولا
 * يمنع الحفظ، والرفض الموصوف يظهر بنص الكتالوج الذي يقول ما العمل.
 */
import { t } from "@/application/manage/strings";
import { effectLines } from "@/application/manage/presentation";
import type { ManageEffectStatus } from "./useManageEffect";

export interface EffectLineState {
  status: ManageEffectStatus;
  lines: string[];
  /** نص الرفض جاهزاً (حالة refused). */
  errorText?: string | null;
}

/** caption: سطر صغير يسمّي الفعل الذي يصفه الأثر حين يكون في الشاشة فعلان. */
export function EffectLine({
  state,
  caption,
  testId = "manage-effect",
}: {
  state: EffectLineState;
  caption?: string;
  testId?: string;
}) {
  const captionNode =
    caption === undefined ? null : (
      <p className="micro-manage-effect__caption" data-testid={`${testId}-caption`}>
        {caption}
      </p>
    );
  const body =
    state.status === "loading" ? (
      <p className="micro-manage-effect micro-manage-effect--loading" role="status" data-testid={testId}>
        {t("fx.loading")}
      </p>
    ) : state.status === "failed" ? (
      <p className="micro-manage-effect micro-manage-effect--failed" data-testid={testId}>
        {t("fx.failed")}
      </p>
    ) : state.status === "refused" ? (
      <p className="micro-manage-effect micro-manage-effect--refused" role="alert" data-testid={testId}>
        {state.errorText ?? ""}
      </p>
    ) : state.status === "ready" ? (
      <div className="micro-manage-effect" data-testid={testId}>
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
      <div
        className="micro-manage-effect micro-manage-effect--empty"
        aria-hidden="true"
        data-testid={testId}
      />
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
