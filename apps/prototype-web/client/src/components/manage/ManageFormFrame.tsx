/**
 * أمر أساس القالب 2/1/2027 (البند 4): قالب النموذج الواحد لمانج — كل نموذج
 * مالي يقف عليه، فيبقى الشكل والسلوك واحدين:
 *  - عنوان واحد وسؤال واحد أعلى الصفحة، والحقول النادرة تحت «إظهار المزيد»؛
 *  - سطر «ماذا سيتغير» في مكان ثابت فوق الزر (لا صفر كاذب ولا مبلغ مخفي:
 *    النصوص جاهزة من الخادم وتمرّ بإخفاء المبالغ)؛
 *  - زر رئيسي واحد: «حفظ» للتسجيل أو اسم الفعل للقرار، ولا «تأكيد»؛
 *  - «نهائي» قبل الزر لما لا يُعكس؛
 *  - حقيقة الشبكة (useManageSave): «لم يُحفظ. ما كتبته باقٍ.» حين لم يُرسل،
 *    و«نتأكد من الحفظ…» حين ضاع الرد، و«لم نتأكد بعد. لا تُعد التسجيل.» مع
 *    «تحقّق الآن» حين لم يُعرف — والحقول مقفلة ما دام الحفظ لم يُحسم فلا
 *    يتغير الجسم؛
 *  - رجوع بمكان واحد، ولا يضيع ما كُتب بلا تنبيه (تنبيه داخل القالب فقط إن
 *    كان النموذج قد كُتب فيه).
 * لا نص حرفي هنا: كل شيء من الكتالوج.
 */
import { useId, useRef, useState, type ReactNode } from "react";
import { Button, Notice } from "@/components/primitives";
import { t } from "@/application/manage/strings";
import { manageErrorText } from "@/application/manage/presentation";
import type { ManageSave } from "./useManageSave";
import { EffectLine, type EffectLineState } from "./EffectLine";

export interface ManageFormFrameProps {
  title: string;
  /** السؤال الواحد الذي يجيب عنه النموذج. */
  question?: ReactNode;
  /** الحقول (المعروف معبأ). */
  children: ReactNode;
  /** الحقول النادرة — تحت «إظهار المزيد». */
  more?: ReactNode;
  /** سطر الأثر (مكان ثابت فوق الزر). */
  effect?: EffectLineState;
  /** جملة حالة قبل الأثر (مثل «التاريخ قبل يوم التسليم») وخياراتها — مكان ثابت. */
  notice?: ReactNode;
  /** نص الزر الرئيسي: «حفظ» أو اسم الفعل. */
  mainLabel: string;
  onMain: () => void;
  /** فعل ثانوي مختلف النتيجة (مثل «حفظ فقط» بجانب «حفظ وتم التسليم») —
   *  زر ثانوي تحت الرئيسي بلا كبسة إضافية، ويختفي حين يكون الحفظ مجهولاً. */
  secondary?: { label: string; onSecondary: () => void; testId?: string };
  /** أثر الفعل الثانوي حين يختلف عن أثر الزر الرئيسي (نموذج له زرا حفظ):
   *  يُعرض فوق الزر الثانوي بعنوان يسمّيه — كل زر يرى أثره هو. */
  secondaryEffect?: EffectLineState;
  /** معرّف اختبار زر «إظهار المزيد» (يبقى ثابتاً للنموذج). */
  moreTestId?: string;
  /** الزر الرئيسي معطّل (حقول ناقصة) — الأثر يبقى ظاهراً. */
  mainDisabled?: boolean;
  /** الإجراء لا يُعكس: «نهائي» قبل الزر. */
  final?: boolean;
  /** حالة الحفظ من useManageSave — حقيقة الشبكة. */
  save: ManageSave<unknown>;
  /** «تحقّق الآن» حين يكون الحفظ لم يُعرف بعد. */
  onCheck: () => void;
  /** خطأ لا يخص خانة وحيدة (يرفض الخادم العملية كلها) — نصه يقول ما العمل. */
  formError?: string | null;
  /** كُتب شيء في النموذج لم يُحفظ. */
  dirty: boolean;
  onBack: () => void;
  backLabel?: string;
  testId?: string;
}

export function ManageFormFrame({
  title,
  question,
  children,
  more,
  effect,
  notice,
  mainLabel,
  onMain,
  secondary,
  secondaryEffect,
  moreTestId,
  mainDisabled = false,
  final = false,
  save,
  onCheck,
  formError,
  dirty,
  onBack,
  backLabel,
  testId,
}: ManageFormFrameProps) {
  const moreId = useId();
  const [moreOpen, setMoreOpen] = useState(false);
  const [backPrompt, setBackPrompt] = useState<false | "dirty" | "unconfirmed">(false);
  const unresolved = save.status === "saving" || save.status === "checking" || save.status === "unconfirmed";
  const busy = save.status === "saving" || save.status === "checking";
  /* آخر حالة حفظ مرئية — يُقرأ بعد فحص «تحقّق الآن» لأن دالة الرجوع تُغلّق
   * على حالة قديمة. */
  const saveRef = useRef(save);
  saveRef.current = save;

  async function handleBack(): Promise<void> {
    /* «لم نتأكد بعد»: الرجوع يبدأ بالفحص بالرقم نفسه — فإما حُفظ فأُعلن
     * وحُسم، أو رُفض فظهر سببه، أو بقي مجهولاً فيُقال الصدق ولا يُقال
     * «لم يُحفظ» (مراجعة الـDiff). */
    if (saveRef.current.status === "unconfirmed") {
      await onCheck();
      if (saveRef.current.status === "unconfirmed") setBackPrompt("unconfirmed");
      return;
    }
    /* الرجوع بمكان واحد: تنبيه فقط إن كُتب شيء ولم يُحفظ. */
    if (dirty && !backPrompt) {
      setBackPrompt("dirty");
      return;
    }
    onBack();
  }

  return (
    <div className="micro-manage-sheet" dir="rtl" data-testid={testId}>
      <h1 className="micro-manage-sheet__title">{title}</h1>
      {question ? <p className="micro-manage-card__line micro-manage-form__question">{question}</p> : null}
      {/* الحقول مقفلة ما دام الحفظ غير محسوم، فلا يتغير الجسم بعد إرساله. */}
      <fieldset className="micro-manage-form__fields" disabled={unresolved}>
        <div className="micro-manage-sheet__body">
          {children}
          {more !== undefined ? (
            <div className="micro-manage-form__more">
              <Button
                action="quiet"
                onClick={() => setMoreOpen(open => !open)}
                aria-expanded={moreOpen}
                aria-controls={moreId}
                data-testid={moreTestId}
              >
                {moreOpen ? t("a.show_less") : t("a.show_more")}
              </Button>
              {moreOpen ? (
                <div id={moreId} className="micro-manage-form__more-fields">
                  {more}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      </fieldset>
      {/* نموذج له زرا حفظ (البيع): الأثران مختصرين في سطر لكل زر، فلا يأخذ
       * اللوح أكثر من ثلث الشاشة (أمر البيع والطلبات — البند 2). */}
      <div className={`micro-manage-sheet__save${secondaryEffect !== undefined ? " micro-manage-sheet__save--two" : ""}`}>
        {notice ?? null}
        {/* سطر الأثر: مكان ثابت فوق الزر، محجوز دائماً. */}
        {effect !== undefined ? <EffectLine state={effect} compact={secondaryEffect !== undefined} /> : null}
        {final && save.status !== "unconfirmed" ? (
          <p className="micro-manage-form__final">{t("d.final")}</p>
        ) : null}
        {save.status === "not-sent" ? <Notice tone="error">{t("s.not_sent")}</Notice> : null}
        {save.status === "unconfirmed" ? <Notice tone="error">{t("s.unconfirmed")}</Notice> : null}
        {save.status === "checking" ? (
          <p className="micro-manage-form__status" role="status">
            {t("s.checking")}
          </p>
        ) : null}
        {formError ? <Notice tone="error">{formError}</Notice> : null}
        {backPrompt ? (
          <div className="micro-manage-form__back-prompt">
            <p className="micro-manage-card__line" role="alert">
              {backPrompt === "unconfirmed" ? t("d.back_unconfirmed") : t("d.back_dirty")}
            </p>
            <div className="micro-manage-card__actions">
              <Button action="secondary" onClick={() => setBackPrompt(false)} data-testid="manage-form-stay">
                {t("a.stay")}
              </Button>
              <Button action="quiet" onClick={onBack} data-testid="manage-form-leave">
                {t("a.leave")}
              </Button>
            </div>
          </div>
        ) : null}
        <Button
          action="commit"
          block
          loading={busy}
          disabled={save.status === "unconfirmed" ? false : mainDisabled}
          onClick={() => {
            if (save.status === "unconfirmed") onCheck();
            else onMain();
          }}
          data-testid="manage-form-main"
        >
          {save.status === "unconfirmed" ? t("a.check_now") : mainLabel}
        </Button>
        {secondary !== undefined && save.status !== "unconfirmed" ? (
          <>
            {secondaryEffect !== undefined ? (
              <EffectLine
                state={secondaryEffect}
                caption={secondary.label}
                inline
                compact
                testId="manage-effect-secondary"
              />
            ) : null}
            <Button
              action="secondary"
              block
              loading={busy}
              disabled={unresolved}
              onClick={secondary.onSecondary}
              data-testid={secondary.testId}
            >
              {secondary.label}
            </Button>
          </>
        ) : null}
        {backPrompt ? null : (
          <Button
            action="quiet"
            block
            onClick={() => void handleBack()}
            data-testid="manage-form-back"
            disabled={busy}
          >
            {backLabel ?? t("a.back")}
          </Button>
        )}
      </div>
    </div>
  );
}

/** خطأ الرفض كنص جاهز (رمز §11 ← الكتالوج) — للنموذج يضعه بجانب خانته. */
export function refusalText(error: unknown): string | null {
  return error === null || error === undefined ? null : manageErrorText(error);
}
