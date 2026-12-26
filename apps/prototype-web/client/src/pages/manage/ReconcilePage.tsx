/**
 * M5.7 (UX P-50…P-53 «المطابقة» + §7.1/§7.3): نافذة عمق واحدة متصلة
 * الخطوات — الأرصدة (المسجَّل من موديول القراءة والموجود مدخلًا ومطابق/
 * غير مطابق لكل صندوق فعّال والمجهول إجباره بلا «مطابق») → اقتراح
 * التحويل عند فرقين بعكس بعض → أسئلة الفرق صندوقًا صندوقًا (أزرارها إلى
 * نماذجها القانونية M5.8) → النتيجة.
 *
 * كل Δ واقتراح التحويل نصوص الخادم (قراءة reconcile-diff) — لا طرح في
 * الواجهة. الإنهاء = OP-RECONCILE (سياق routine أو return_after_absence
 * §7.2-5 أو first_unknown_opening مع مجهول §7.3). الخروج «لاحقاً» بلا حفظ.
 *
 * تدقيق ما بعد التنفيذ (G-21 + P-52): أزرار الإجابات تحمل أقفال السؤال
 * (pay/mode)؛ بعد الحفظ رجوع لـP-52 والموجود محفوظ بلا إعادة إدخال
 * (?step=questions&c=&a=) والفرق محسوب من جديد؛ «لاحقاً» و«حسناً»
 * يرجعان لمصدر الفتح (?from=)؛ «سداد» بس إذا في التزامات مفتوحة (§7.1-3).
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useSearch } from "wouter";
import { useNetworkSession } from "@/app/useNetworkSession";
import { Button, Notice } from "@/components/primitives";
import { AmountField } from "@/components/manage/AmountField";
import { t } from "@/application/manage/strings";
import { fill, jodInputText, manageErrorText, parseJodInputToFils } from "@/application/manage/presentation";
import {
  fetchManageFigures,
  fetchReconcileDiff,
  finishReconcile,
  classifyManageLoadFailure,
  isNetworkFailure,
  transferBetweenBoxes,
  type ManageFiguresResponse,
  type ManageWriteOutcome,
  type ReconcileBoxDiff,
  type ReconcileDiffResponse,
} from "@/application/manage/api";

/** مسودة صندوق في الخطوة 1: النص الخام + «مطابق». */
interface CountDraft {
  amountText: string;
  matched: boolean;
}

type Step = "balances" | "transfer" | "questions" | "result";

/** أسئلة النقص/الزيادة (P-52) — أزرارها إلى نماذجها القانونية (M5.8)
 * بأقفال G-21: المفتاح والنوع مقفولان حسب السؤال (pay=1 سداد؛
 * mode=withdraw سحب شخصي / withdraw_loan سلفة / deposit إيداع شخصي /
 * deposit_borrowed مبلغ مستدان). */
const LESS_LINKS: ReadonlyArray<{
  key: "r.less.expense" | "r.less.withdraw" | "r.less.pay" | "r.less.lend";
  to: string;
  lock: string;
  /** §7.1-3: «سداد» بس إذا في التزامات مفتوحة. */
  requiresOpenPayables?: boolean;
}> = [
  { key: "r.less.expense", to: "/manage/op/expense", lock: "" },
  { key: "r.less.withdraw", to: "/manage/op/owner", lock: "&mode=withdraw" },
  { key: "r.less.pay", to: "/manage/op/collect", lock: "&pay=1", requiresOpenPayables: true },
  { key: "r.less.lend", to: "/manage/op/owner", lock: "&mode=withdraw_loan" },
];
const MORE_LINKS: ReadonlyArray<{
  key: "r.more.collect" | "r.more.sale" | "r.more.deposit" | "r.more.borrow";
  to: string;
  lock: string;
  requiresOpenPayables?: boolean;
}> = [
  { key: "r.more.collect", to: "/manage/op/collect", lock: "" },
  { key: "r.more.sale", to: "/manage/op/sale", lock: "" },
  { key: "r.more.deposit", to: "/manage/op/owner", lock: "&mode=deposit" },
  { key: "r.more.borrow", to: "/manage/op/owner", lock: "&mode=deposit_borrowed" },
];

export default function ReconcilePage() {
  const [, navigate] = useLocation();
  /* #26/#27 (المرحلة 2-أ): عند 401 تُحدَّث الجلسة فتظهر شاشة الدخول الموجودة
   * (NetworkSessionGate) — لا شاشة ولا تحويل جديد؛ داخل القشرة يستهلك
   * الخطاف مزوّد الجلسة نفسه. */
  const { refresh: refreshSession } = useNetworkSession();
  const search = useSearch();
  const params = new URLSearchParams(search);
  /* رجوع لإجابة أخرى (P-52): الموجود محفوظ بلا إعادة إدخال. */
  const returnToQuestions = params.get("step") === "questions";
  const contextParam = params.get("context") === "return_after_absence" ? "return_after_absence" : null;
  const fromParam = params.get("from");
  const returnCountedParam: Record<string, string> = {
    cash: params.get("c") ?? "",
    account: params.get("a") ?? "",
  };
  /** مصدر الفتح («لاحقاً»/«حسناً» يرجعان إليه — §1.2/P-50). */
  const originPath =
    fromParam !== null && (fromParam === "/" || fromParam.startsWith("/manage/")) ? fromParam : "/";
  const [step, setStep] = useState<Step>("balances");
  const [figures, setFigures] = useState<ManageFiguresResponse | null>(null);
  const [drafts, setDrafts] = useState<Record<string, CountDraft>>({});
  const [diff, setDiff] = useState<ReconcileDiffResponse | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /* R-25/T55: مفتاح طلب واحد للإنهاء (إعادة المحاولة لا تكرر Q19). */
  const finishId = useRef(globalThis.crypto?.randomUUID() ?? `recon-${Math.random()}`);
  const transferId = useRef(globalThis.crypto?.randomUUID() ?? `trans-${Math.random()}`);
  const [unexplained, setUnexplained] = useState<Array<{ kind: string; text: string }>>([]);

  const load = useCallback(async () => {
    /* #26/#27: تحميل جديد يمسح رسالة الفشل السابقة (إعادة المحاولة نظيفة). */
    setFormError(null);
    try {
      const response = await fetchManageFigures("month");
      setFigures(response);
      const activeBoxes = response.boxes.filter(b => b.status === "active");
      const initial: Record<string, CountDraft> = {};
      for (const box of activeBoxes) {
        initial[box.id] = { amountText: "", matched: false };
      }
      /* رجوع من نموذج إجابة: الموجود المحفوظ يعوَّض والفرق يحسب من جديد
       * (P-52: «بعد الحفظ: رجوع لـP-52 والفرق محسوب من جديد»). */
      if (returnToQuestions) {
        const counted: Array<{ boxId: string; countedFils: number }> = [];
        for (const box of activeBoxes) {
          const paramFils = Number.parseInt(returnCountedParam[box.kind] ?? "", 10);
          const fils = Number.isSafeInteger(paramFils) && paramFils >= 0 ? paramFils : null;
          if (fils === null) {
            counted.push({ boxId: box.id, countedFils: box.balanceFils ?? 0 });
            initial[box.id] =
              box.balanceFils === null || box.balanceFils === 0
                ? { amountText: "", matched: false }
                : { amountText: jodInputText(box.balanceFils), matched: false };
          } else {
            counted.push({ boxId: box.id, countedFils: fils });
            initial[box.id] = { amountText: jodInputText(fils), matched: false };
          }
        }
        setDrafts(initial);
        const diffResponse = await fetchReconcileDiff(counted);
        setDiff(diffResponse);
        if (diffResponse.allZero) {
          await runFinish(counted, diffResponse);
        } else {
          setStep("questions");
        }
        return;
      }
      setDrafts(initial);
    } catch (error) {
      const failure = classifyManageLoadFailure(error);
      if (failure === "auth") {
        /* #26/#27: 401 ← تحديث الجلسة فتظهر بوابة الدخول الموجودة. */
        void refreshSession();
        return;
      }
      if (failure === "project-missing") {
        /* 404 الموحّد: لا مشروع مالي بعد ← P-01 (R-24). */
        navigate("/manage/start");
        return;
      }
      /* #26/#27: انقطاع ← E-OFFLINE، و500/503 وكل ما عداهما ← رسالة
       * الخطأ مع إعادة المحاولة — بلا انتقال. */
      setFormError(manageErrorText(error));
    }
  }, [navigate, refreshSession, returnToQuestions, returnCountedParam.cash, returnCountedParam.account]);
  useEffect(() => {
    void load();
  }, [load]);

  /** الموجود لكل صندوق: مطابق → المسجَّل، وإلا النص المحلول (صفر مقبول). */
  function countedOf(): { boxes: Array<{ boxId: string; countedFils: number }>; error: string | null } {
    if (figures === null) return { boxes: [], error: null };
    const boxes: Array<{ boxId: string; countedFils: number }> = [];
    for (const box of figures.boxes.filter(b => b.status === "active")) {
      const draft = drafts[box.id] ?? { amountText: "", matched: false };
      if (draft.matched) {
        boxes.push({ boxId: box.id, countedFils: box.balanceFils ?? 0 });
        continue;
      }
      const fils = draft.amountText.length === 0 ? null : parseJodInputToFils(draft.amountText);
      if (fils === null) return { boxes: [], error: t("E-AMOUNT") };
      boxes.push({ boxId: box.id, countedFils: fils });
    }
    return { boxes, error: null };
  }

  /** الموجود الحالي كسلسلة معاملات (c=<fils>&a=<fils>) — وجهة الرجوع
   * لـP-52 بعد إجابة، بلا إعادة إدخال (P-52: «بعد الحفظ: رجوع لـP-52»). */
  function countedQueryString(): string {
    if (figures === null) return "";
    const parts: string[] = [];
    for (const box of figures.boxes.filter(b => b.status === "active")) {
      const draft = drafts[box.id] ?? { amountText: "", matched: false };
      const key = box.kind === "cash" ? "c" : "a";
      if (draft.matched) {
        parts.push(`${key}=${box.balanceFils ?? 0}`);
      } else if (draft.amountText.length > 0) {
        const fils = parseJodInputToFils(draft.amountText);
        if (fils !== null) parts.push(`${key}=${fils}`);
      }
    }
    return parts.join("&");
  }

  /** الإنهاء من زر «إنهاء» أو الرجوع المفلق للفرق — بأخطاء وحالة إرسال
   * (T56: انقطاع = E-OFFLINE ولا يُحفظ شيء؛ لا رفض صامت). */
  async function runFinish(
    counted: Array<{ boxId: string; countedFils: number }>,
    diffForResult: ReconcileDiffResponse | null,
  ): Promise<void> {
    setBusy(true);
    setFormError(null);
    try {
      await doFinish(counted, diffForResult);
    } catch (error) {
      setFormError(isNetworkFailure(error) ? t("E-OFFLINE") : manageErrorText(error));
    }
    setBusy(false);
  }

  /** «التالي»: فروق الخادم تقرر الوجهة (الكل صفر ← إنهاء ← P-53؛ فرقان
   *  بعكس بعض ← P-51؛ وإلا ← P-52). */
  async function onNext(): Promise<void> {
    const counted = countedOf();
    if (counted.error !== null) {
      setFormError(counted.error);
      return;
    }
    /* المجهول إجباري: لا «مطابق» له — تحقق العرض فقط (الخادم يعيد
     * التحقق عند الإنهاء). */
    setBusy(true);
    setFormError(null);
    try {
      const response = await fetchReconcileDiff(counted.boxes);
      setDiff(response);
      if (response.allZero) {
        await doFinish(counted.boxes, response);
      } else if (response.transferProposal !== null) {
        setStep("transfer");
      } else {
        setStep("questions");
      }
    } catch (error) {
      setFormError(isNetworkFailure(error) ? t("E-OFFLINE") : manageErrorText(error));
    }
    setBusy(false);
  }

  /** الإنهاء = OP-RECONCILE؛ نتيجة P-53 تُبنى من فروق اللحظة نفسها
   *  (Q19 لكل صندوق بفرق ≠ 0 — نص الخادم). السياق: مجهول §7.3 أولًا،
   *  ثم تدفق العودة §7.2-5، وإلا روتين. */
  async function doFinish(
    counted: Array<{ boxId: string; countedFils: number }>,
    diffForResult: ReconcileDiffResponse | null,
  ): Promise<void> {
    const context =
      (figures?.flags.unknownBalance ?? false) ? "first_unknown_opening" : (contextParam ?? "routine");
    const result: ManageWriteOutcome = await finishReconcile({
      requestId: finishId.current,
      context,
      boxes: counted,
    });
    void result;
    /* تدقيق M11 (P-53): جملتا النتيجة الحرفيتان — «يوجد نقص {amount} غير
     * مفسَّر» / «توجد زيادة {amount} غير مفسَّرة» (|Δ| نص الخادم بلا إشارة). */
    setUnexplained(
      (((diffForResult ?? diff)?.boxes ?? []) as ReconcileBoxDiff[])
        .filter((box: ReconcileBoxDiff) => box.deltaFils !== 0)
        .map((box: ReconcileBoxDiff) => ({
          kind: box.kind,
          text: fill(box.deltaFils < 0 ? "r.unexplained_less" : "r.unexplained_more", {
            amount: box.deltaText.replace("-", ""),
          }),
        })),
    );
    setStep("result");
  }

  /** P-51 «تأكيد»: OP-TRANSFER باقتراح §7.1-2 ثم إعادة الفروق. */
  async function onConfirmTransfer(): Promise<void> {
    if (diff?.transferProposal === null || diff === null) return;
    const proposal = diff.transferProposal;
    setBusy(true);
    setFormError(null);
    try {
      await transferBetweenBoxes({
        requestId: transferId.current,
        fromBox: proposal.fromBox as "cash" | "account",
        toBox: proposal.toBox as "cash" | "account",
        amountFils: proposal.amountFils,
      });
      const counted = countedOf();
      const response = await fetchReconcileDiff(counted.boxes);
      setDiff(response);
      if (response.allZero) {
        await doFinish(counted.boxes, response);
      } else {
        setStep("questions");
      }
    } catch (error) {
      setFormError(isNetworkFailure(error) ? t("E-OFFLINE") : manageErrorText(error));
    }
    setBusy(false);
  }

  if (figures === null) {
    /* #26/#27 (المرحلة 2-أ): فشل تحميل الأرصدة — رسالة الخطأ مع إعادة
     * المحاولة ظاهرة، لا دورة تحميل لا تنتهي (كانت الرسالة تحت هذا الحارس
     * فلا تُرى أبداً). */
    if (formError !== null) {
      return (
        <div className="micro-manage-page">
          <Notice tone="error" role="alert">
            {formError}
          </Notice>
          <Button action="secondary" onClick={() => void load()}>
            {t("a.retry")}
          </Button>
        </div>
      );
    }
    return (
      <div className="micro-manage-sheet" dir="rtl" aria-busy="true">
        <span className="micro-manage-page__loading" />
      </div>
    );
  }

  const activeBoxes = figures.boxes.filter(box => box.status === "active");
  /* تدقيق L8 (P-50: «التالي ... بعد ما ينجاوب كل صندوق» + G-08 معطّل بلا
   * رسالة): كل صندوق فعّال مطابق أو بموجود مكتوب. الفارغ وحده يعطّل
   * (G-08)، والنص غير الصالح يفعّل الزر لتظهر E-AMOUNT عند الكبس
   * (C-08 — نمط التطبيق كله، cf. P-38)، والصفر مقبول (الموجود صفر
   * حالة مشروعة فلا E-AMOUNT له). */
  const allBoxesAnswered = activeBoxes.every(box => {
    const draft = drafts[box.id] ?? { amountText: "", matched: false };
    return draft.matched || draft.amountText.length > 0;
  });
  const twoBoxes = activeBoxes.length > 1;
  const unknownBalance = figures.flags.unknownBalance;
  const totalText = figures.totalBalance.fils === null ? "" : figures.totalBalance.textDashboard;
  const breakdown =
    twoBoxes && !unknownBalance
      ? activeBoxes
          .map(
            box =>
              `${box.kind === "cash" ? t("f.cash") : t("f.account")} ${
                box.balanceFils === null ? t("l.unknown_balance") : (box.textDashboard ?? "")
              }`,
          )
          .join(" · ")
      : "";

  return (
    <div className="micro-manage-sheet" dir="rtl">
      <h1 className="micro-manage-sheet__title">{t("op.reconcile")}</h1>
      {/* تدقيق M7 (P-50: «لاحقاً ... دائماً، أعلى الصفحة» — مثل P-12): كان
       * أسفل الورقة داخل شريط الحفظ في خطوة الأرصدة وحدها. */}
      <div className="micro-manage-card__actions">
        <Button action="quiet" onClick={() => navigate(originPath)}>
          {t("d.recon_later")}
        </Button>
      </div>
      <div className="micro-manage-sheet__body">
        {step === "balances" ? (
          <>
            {/* 2. الجملة (سابقة G-09: مجهول بلا جملة). */}
            {unknownBalance ? null : (
              <p className="micro-manage-card__line">
                {twoBoxes
                  ? fill("r.prompt", { total: totalText, breakdown })
                  : fill("r.prompt_single", { total: totalText })}
              </p>
            )}
            {/* 3. صف لكل صندوق فعّال (النقد أول — ترتيب الخادم). */}
            {activeBoxes.map(box => {
              const known = box.openingStatus === "known";
              const draft = drafts[box.id] ?? { amountText: "", matched: false };
              return (
                <div key={box.id} className="micro-manage-field">
                  <p className="micro-manage-field__label">
                    {(box.kind === "cash" ? t("f.cash") : t("f.account")) +
                      (known ? `: ${box.textDashboard ?? ""}` : `: ${t("l.unknown_balance")}`)}
                  </p>
                  {known ? (
                    <label className="micro-manage-check">
                      <input
                        type="checkbox"
                        checked={draft.matched}
                        onChange={event =>
                          setDrafts({
                            ...drafts,
                            [box.id]: { ...draft, matched: event.target.checked, amountText: "" },
                          })
                        }
                      />
                      <span>{t("r.match")}</span>
                    </label>
                  ) : null}
                  {!draft.matched ? (
                    <AmountField
                      label={t("r.mismatch")}
                      value={draft.amountText}
                      testId={`manage-recon-count-${box.kind}`}
                      onTextChange={text =>
                        setDrafts({ ...drafts, [box.id]: { ...draft, amountText: text } })
                      }
                    />
                  ) : null}
                </div>
              );
            })}
          </>
        ) : null}

        {step === "transfer" && diff !== null && diff.transferProposal !== null ? (
          <>
            {/* P-51: اقتراح §7.1-2 بنص الخادم. */}
            <p className="micro-manage-card__line">
              {fill("S-RECON-TRANSFER", {
                amount: diff.transferProposal.amountText,
                from: diff.transferProposal.fromBox === "cash" ? t("f.cash") : t("f.account"),
                to: diff.transferProposal.toBox === "cash" ? t("f.cash") : t("f.account"),
              })}
            </p>
            <div className="micro-manage-card__actions">
              <Button action="commit" loading={busy} onClick={() => void onConfirmTransfer()}>
                {t("a.confirm")}
              </Button>
              <Button action="secondary" onClick={() => setStep("questions")}>
                {t("f.no")}
              </Button>
            </div>
          </>
        ) : null}

        {step === "questions" && diff !== null ? (
          <>
            {/* P-52: صندوقًا صندوقًا — الفرق نص الخادم وأسئلته. الرابط يحمل
             * قفل السؤال (G-21) ووجهة الرجوع بالموجود المحفوظ. */}
            {(diff.boxes as ReconcileBoxDiff[])
              .filter(box => box.deltaFils !== 0)
              .map((box: ReconcileBoxDiff) => (
                <div key={box.boxId} className="micro-manage-field">
                  <p className="micro-manage-field__label">
                    {(twoBoxes ? `${box.kind === "cash" ? t("f.cash") : t("f.account")} · ` : "") +
                      fill(box.deltaFils < 0 ? "r.diff_less" : "r.diff_more", {
                        amount: box.deltaText.replace("-", ""),
                      })}
                  </p>
                  <div className="micro-manage-card__actions">
                    {(box.deltaFils < 0 ? LESS_LINKS : MORE_LINKS)
                      .filter(item => item.requiresOpenPayables !== true || (figures?.payables.fils ?? 0) > 0)
                      .map(item => (
                        <Button
                          key={item.key}
                          action="secondary"
                          onClick={() =>
                            navigate(
                              `${item.to}?recon=1&box=${box.kind}&amount=${encodeURIComponent(
                                box.deltaText,
                              )}${item.lock}&from=${encodeURIComponent(
                                `/manage/reconcile?step=questions${
                                  contextParam === null ? "" : "&context=return_after_absence"
                                }&${countedQueryString()}`,
                              )}`,
                            )
                          }
                        >
                          {t(item.key)}
                        </Button>
                      ))}
                  </div>
                </div>
              ))}
            {/* 3. سطر التذكير (ليس سؤالًا). */}
            <p className="micro-manage-card__line micro-manage-card__line--secondary">{t("r.all_places")}</p>
          </>
        ) : null}

        {step === "result" ? (
          <>
            {/* P-53: النتيجة وQ19 لكل صندوق بفرق. */}
            <p className="micro-manage-card__line">{t("d.recon_done")}</p>
            {unexplained.map(entry => (
              <p key={entry.kind} className="micro-manage-card__line micro-manage-card__line--secondary">
                {(twoBoxes ? `${entry.kind === "cash" ? t("f.cash") : t("f.account")} · ` : "") + entry.text}
              </p>
            ))}
          </>
        ) : null}
      </div>
      <div className="micro-manage-sheet__save">
        {/* #51 (المرحلة 2-أ): رسالة فشل الحفظ داخل شريط الحفظ فوق الزر —
         * لا آخر المحتوى تحت الشريط الثابت فتبقى مخفية عن الشاشة. */}
        {formError ? (
          <Notice tone="error" role="alert">
            {formError}
          </Notice>
        ) : null}
        {step === "balances" ? (
          <Button
            action="commit"
            block
            disabled={!allBoxesAnswered}
            loading={busy}
            onClick={() => void onNext()}
          >
            {t("a.next")}
          </Button>
        ) : null}
        {step === "questions" ? (
          <Button
            action="commit"
            block
            loading={busy}
            onClick={() => {
              const counted = countedOf();
              if (counted.error !== null) {
                setFormError(counted.error);
                return;
              }
              void runFinish(counted.boxes, diff);
            }}
          >
            {t("r.finish")}
          </Button>
        ) : null}
        {step === "result" ? (
          <Button action="commit" block onClick={() => navigate(originPath)}>
            {t("a.ok")}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
