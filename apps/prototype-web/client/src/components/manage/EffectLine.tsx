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

export function EffectLine({ state }: { state: EffectLineState }) {
  if (state.status === "loading") {
    return (
      <p
        className="micro-manage-effect micro-manage-effect--loading"
        role="status"
        data-testid="manage-effect"
      >
        {t("fx.loading")}
      </p>
    );
  }
  if (state.status === "failed") {
    return (
      <p className="micro-manage-effect micro-manage-effect--failed" data-testid="manage-effect">
        {t("fx.failed")}
      </p>
    );
  }
  if (state.status === "refused") {
    return (
      <p
        className="micro-manage-effect micro-manage-effect--refused"
        role="alert"
        data-testid="manage-effect"
      >
        {state.errorText ?? ""}
      </p>
    );
  }
  if (state.status === "ready") {
    return (
      <div className="micro-manage-effect" data-testid="manage-effect">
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
    );
  }
  /* idle: المكان محجوز بلا محتوى — لا صفر ولا «لا يوجد». */
  return (
    <div
      className="micro-manage-effect micro-manage-effect--empty"
      aria-hidden="true"
      data-testid="manage-effect"
    />
  );
}
