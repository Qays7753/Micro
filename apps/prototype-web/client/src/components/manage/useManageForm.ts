/**
 * أمر أساس القالب 2/1/2027 (البنود 6 و7 و8): ربط نموذج مالي واحد بالأجزاء
 * المشتركة — خطاف واحد يجمع لكل نموذج:
 *  - سطر الأثر (useManageEffect): يُطلب بجسم الحفظ نفسه بعد اكتمال الحقول
 *    الإلزامية، وبعد وقفة، والجواب القديم يُسقط؛
 *  - الحفظ (useManageSave): حقيقة الشبكة، وضغطة أثناء الإرسال لا ترسل؛
 *  - الخطأ بجانب خانته: رمز §11 ← الخانة التي تخصه (المبلغ، الاسم،
 *    التصنيف)، وما لا يخص خانة وحيدة يظهر أعلى الزر بنصه الذي يقول ما العمل؛
 *  - «ماذا حدث» بعد النجاح يسلّمه النموذج (announceSave) قبل الانتقال.
 * العميل لا يحسب مالاً: الجسم هو نية الحفظ، والأثر من الخادم.
 */
import { useCallback, useMemo, useState } from "react";
import { manageErrorCode } from "@/application/manage/api";
import { compactEffectLine, effectLines, manageErrorText } from "@/application/manage/presentation";
import type { ManageEffect, ManageEffectStep, ManageSaveKind } from "@/application/manage/api";
import { useManageEffect, type ManageEffectRequest } from "./useManageEffect";
import { restoreWith, useManageFormDraft, type ManageFormDraftSpec } from "./useManageFormDraft";
import { useManageSave, type ManageSave } from "./useManageSave";
import type { EffectLineState } from "./EffectLine";

export type ManageField = "amount" | "name" | "category" | "date" | "box";

/** رمز §11 ← الخانة التي يقف بجانبها خطؤه. */
const FIELD_OF_CODE: Readonly<Record<string, ManageField>> = {
  "E-AMOUNT": "amount",
  "E-QTY": "amount",
  "E-NO-LINES": "amount",
  "E-UNIT-PRICE-REQUIRED": "amount",
  "E-PRICE-REQUIRED": "amount",
  "E-OVERPAY": "amount",
  "E-RETURN-AMOUNT": "amount",
  "E-SPLIT-AMOUNT": "amount",
  "E-NAME-REQUIRED": "name",
  "E-NAME-REQUIRED-FOR-DEBT": "name",
  "E-NO-OPEN-BALANCE": "name",
  "E-CATEGORY": "category",
  "E-DATE-REQUIRED": "date",
  "E-DATE-ORDER": "date",
  "E-BOX-STATE": "box",
};

export interface ManageFormOptions<T> {
  kind: ManageSaveKind;
  /** جسم الحفظ كما سيُرسل حرفياً، أو null ما دامت الحقول الإلزامية ناقصة. */
  input: () => Record<string, unknown> | null;
  /** جسم طلب الأثر حين يختلف جاهزيته عن جسم الحفظ: النموذج قد يعرف الجسم
   *  الذي سيُرسل ويحتاج رقماً من الخادم (كالمبلغ الكامل بعد كتابة السعر)
   *  قبل أن يصحّ وعدُ الأثر — null حتى يجهز. يسقط على input إن لم يُعطَ. */
  effectInput?: () => Record<string, unknown> | null;
  /** نموذج يُحفظ بأكثر من طلب (سلسلة): خطوات الأثر بالترتيب نفسه وبالأجسام
   *  نفسها التي ستُرسل — يُحسب أثرها مرة واحدة في الخادم. null = لا أثر بعد. */
  chain?: (input: Record<string, unknown>) => ManageEffectStep[] | null;
  send: (input: Record<string, unknown>) => Promise<T>;
  /** بعد نجاح الحفظ: يعلن النموذج وينتقل (قبل أن تُحسم الحالة). */
  onSaved: (result: T) => void;
  /** الحالة الخاصة «انتهاء الجلسة» (البند 4): قيم النموذج كما هي الآن ودالة
   *  تعيدها إلى حقوله؛ يودعها الخطاف في الذاكرة عند الفك ويستعيدها مرة
   *  واحدة بعد الدخول مجدداً إن كان سبب الفك انتهاء الجلسة. */
  draft?: ManageFormDraftSpec;
}

function ignoreDraft(): void {}

/** حالة طلب الأثر ← ما يعرضه سطر الأثر (النمط الواحد لكل النماذج).
 *  compact (أمر البيع والطلبات — البند 2): الأثر المختصر في سطر واحد للنموذج
 *  ذي الزرين؛ الحقائق والمبالغ نفسها. */
export function effectLineStateOf(
  state: ReturnType<typeof useManageEffect>,
  options: { compact?: boolean } = {},
): EffectLineState {
  const effect = state.effect === null ? null : (state.effect as ManageEffect);
  return {
    status: state.status,
    lines: effect === null ? [] : [options.compact === true ? compactEffectLine(effect) : effectLines(effect)],
    errorText: state.error === null ? undefined : manageErrorText(state.error),
  };
}

export function useManageForm<T>({
  kind,
  input,
  effectInput,
  chain,
  send,
  onSaved,
  draft,
}: ManageFormOptions<T>) {
  const saveState = useManageSave<T>();
  useManageFormDraft(draft?.key ?? null, draft?.values ?? [], draft?.restore ?? ignoreDraft);
  const [formError, setFormError] = useState<string | null>(null);
  const [errorBody, setErrorBody] = useState<unknown>(null);
  const body = useMemo(() => input(), [input]);
  const effectBody = useMemo(() => (effectInput === undefined ? body : effectInput()), [body, effectInput]);
  const effectRequest = useMemo<ManageEffectRequest | null>(() => {
    if (effectBody === null) return null;
    const steps = chain === undefined ? undefined : chain(effectBody);
    return steps === undefined ? { kind, body: effectBody } : steps === null ? null : { steps };
  }, [effectBody, chain, kind]);
  const effectState = useManageEffect(effectRequest);

  const submit = useCallback(async (): Promise<void> => {
    const current = input();
    if (current === null) return;
    setFormError(null);
    setErrorBody(null);
    const outcome = await saveState.run(() => send(current));
    if (outcome.status === "saved") {
      onSaved(outcome.result as T);
      return;
    }
    if (outcome.status === "refused") {
      setErrorBody(outcome.error);
      const code = manageErrorCode(outcome.error);
      /* خطأ يخص خانة وحيدة يقف بجانبها؛ وما عداه أعلى الزر. */
      if (code === null || FIELD_OF_CODE[code] === undefined) setFormError(manageErrorText(outcome.error));
    }
    /* not-sent / unconfirmed: القالب يعرض نص الحالة من الكتالوج. */
  }, [input, onSaved, saveState, send]);

  const check = useCallback(async (): Promise<void> => {
    const outcome = await saveState.check();
    if (outcome.status === "saved") {
      onSaved(outcome.result as T);
      return;
    }
    /* مراجعة الـdiff (وكيل مستقل): الفحص قد ينتهي برفض مؤكد — يُعرض كما
     * يُعرض رفض الإرسال، لا أن يعود الزر إلى نصه بصمت. */
    if (outcome.status === "refused") {
      setErrorBody(outcome.error);
      const code = manageErrorCode(outcome.error);
      if (code === null || FIELD_OF_CODE[code] === undefined) setFormError(manageErrorText(outcome.error));
    }
  }, [onSaved, saveState.check]);

  const fieldError = useCallback(
    (field: ManageField): string | undefined => {
      if (errorBody === null) return undefined;
      const code = manageErrorCode(errorBody);
      return code !== null && FIELD_OF_CODE[code] === field ? manageErrorText(errorBody) : undefined;
    },
    [errorBody],
  );

  const effect = effectLineStateOf(effectState);

  const frame = useMemo(
    () => ({
      effect,
      save: saveState as ManageSave<unknown>,
      onCheck: () => void check(),
      onMain: () => void submit(),
      formError,
    }),
    [effect, saveState, check, submit, formError],
  );

  /* اكتملت الحقول الإلزامية (الجسم جاهز): النموذج يعطّل الزر الرئيسي قبلها حيث
   * يكون الإرسال بلا معنى (مثل قرار لم يُختر). */
  /* الأثر الخام من الخادم: للنماذج التي تعلن بعد الحفظ رقماً منه (الباقي،
   * الرصيد الجديد) — هو نفسه ما حُفظ بالفلس. */
  const rawEffect: ManageEffect | null = effectState.effect;
  return { frame, fieldError, effect, effectState, rawEffect, submit, check, saveState, complete: body !== null };
}

export type ManageForm = ReturnType<typeof useManageForm>;
