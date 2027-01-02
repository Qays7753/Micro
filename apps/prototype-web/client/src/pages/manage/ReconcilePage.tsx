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
import { useBeforeUnloadGuard } from "@/components/forms/useBeforeUnloadGuard";
import { useFormDirty } from "@/components/forms/useFormDirty";
import { useNetworkSession } from "@/app/useNetworkSession";
import { Button, Notice } from "@/components/primitives";
import { AmountField } from "@/components/manage/AmountField";
import { EffectLine } from "@/components/manage/EffectLine";
import { useManageEffect } from "@/components/manage/useManageEffect";
import { useManageFormDraft } from "@/components/manage/useManageFormDraft";
import { useManageSave } from "@/components/manage/useManageSave";
import { effectLines } from "@/application/manage/presentation";
import { t } from "@/application/manage/strings";
import { fill, jodInputText, manageErrorText, parseJodInputToFils } from "@/application/manage/presentation";
import { visibleMoneyText } from "@/lib/moneyVisibility";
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
  type ManageEffect,
  type ReconcileDiffResponse,
} from "@/application/manage/api";

/** مسودة صندوق في الخطوة 1: النص الخام + «مطابق». */
interface CountDraft {
  amountText: string;
  matched: boolean;
}

/** الرصيد المسجَّل لحظة أول «التالي» لكل نوع صندوق (#1 — null للمجهول). */
type RecordedAtStart = { cash: number | null; account: number | null };

/** قيمة الصندوق عند بداية التسجيل — نوع الصندوق يصل كسلسلة من القراءة،
 * والمفتاحان المعروفان هما cash وaccount فقط. */
function recordedAtStartOf(recorded: RecordedAtStart | null, kind: string): number | null {
  if (kind === "cash") return recorded?.cash ?? null;
  if (kind === "account") return recorded?.account ?? null;
  return null;
}

type ReconcileFinishContext = "routine" | "first_unknown_opening" | "return_after_absence";

/** سياق الإنهاء — قاعدة واحدة للإرسال وطلب الأثر: العودة بعد انقطاع
 * تغلب، ثم المجهول، ثم الروتين (#20). */
function finishContextOf(contextParam: string | null, unknownPresent: boolean): ReconcileFinishContext {
  if (contextParam === "return_after_absence") return "return_after_absence";
  return unknownPresent ? "first_unknown_opening" : "routine";
}

/** جسم الإنهاء — بنّاء واحد للإرسال وطلب الأثر (مراجعة الـDiff). */
function finishBodyOf(
  requestId: string,
  context: ReconcileFinishContext,
  boxes: Array<{ box: string; countedFils: number | null; recordedAtStartFils: number | null }>,
): Record<string, unknown> | null {
  return boxes.length === 0 ? null : { requestId, context, boxes };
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

/** #1: معامل رصيد البدء في رابط الرجوع (rc/ra) — الفارغ = مجهول الافتتاح
 * (لا رصيد مسجّل لحظة البدء)، وإلا فلس صحيح ≥ 0. */
function parseRecordedParam(raw: string): number | null {
  if (raw.length === 0) return null;
  const fils = Number.parseInt(raw, 10);
  return Number.isSafeInteger(fils) && fils >= 0 ? fils : null;
}

export default function ReconcilePage() {
  const [, navigate] = useLocation();
  /* #26/#27 (المرحلة 2-أ): عند 401 تُحدَّث الجلسة فتظهر شاشة الدخول الموجودة
   * (NetworkSessionGate) — لا شاشة ولا تحويل جديد؛ داخل القشرة يستهلك
   * الخطاف مزوّد الجلسة نفسه. */
  const { refresh: refreshSession } = useNetworkSession();
  const search = useSearch();
  const params = new URLSearchParams(search);
  /* رجوع لإجابة أخرى (P-52): الموجود محفوظ بلا إعادة إدخال — ومعه
   * الرصيد المسجَّل لحظة أول «التالي» (rc/ra — #1): الصفحة تنبنى من
   * جديد بعد الإجابة والإجابة حرّكت المسجَّل، فإعادة حسابه من رد فروق
   * جديد تعطي رصيد «لحظة الإنهاء» لا «لحظة البدء» (ممنوعة — §3.10/§7.2-5). */
  const returnToQuestions = params.get("step") === "questions";
  const contextParam = params.get("context") === "return_after_absence" ? "return_after_absence" : null;
  const fromParam = params.get("from");
  const returnCountedParam: Record<string, string> = {
    cash: params.get("c") ?? "",
    account: params.get("a") ?? "",
  };
  const returnRecordedParam: Record<string, string> = {
    cash: params.get("rc") ?? "",
    account: params.get("ra") ?? "",
  };
  /** مصدر الفتح («لاحقاً»/«حسناً» يرجعان إليه — §1.2/P-50). */
  const originPath =
    fromParam !== null && (fromParam === "/" || fromParam.startsWith("/manage/")) ? fromParam : "/";
  /* أمر «راجع فلوسك» 29/12/2026 (ر5): وجهة ما بعد «إنهاء» — المراجعة تفتح
   * العدّ بوجهة رجوع إليها (من=%2Fmanage%2Freview) فلا تُلفّ قبل الإنهاء،
   * وبعد «إنهاء» تعود إلى «مشروعي الآن» (done=/) لا إلى المراجعة؛ مسار
   * داخلي آمن حصراً وإلا الوجهة الأصلية كما اليوم. */
  const doneParam = params.get("done");
  const donePath =
    doneParam !== null && (doneParam === "/" || doneParam.startsWith("/manage/")) ? doneParam : originPath;
  const [step, setStep] = useState<Step>("balances");
  const [figures, setFigures] = useState<ManageFiguresResponse | null>(null);
  const [drafts, setDrafts] = useState<Record<string, CountDraft>>({});
  const [diff, setDiff] = useState<ReconcileDiffResponse | null>(null);
  /* #1: الرصيد المسجَّل لحظة أول «التالي» — يُلتقط من أول رد فروق فقط
   * ولا يُحدَّث بعده (لا بالتحويل ولا بالإجابات)، ويُمرَّر في رابط
   * الرجوع من نماذج الأسئلة (rc/ra). null حتى أول «التالي». */
  const [recordedAtStart, setRecordedAtStart] = useState<RecordedAtStart | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /* R-25/T55: مفتاح طلب واحد للإنهاء (إعادة المحاولة لا تكرر Q19). */
  const finishId = useRef(globalThis.crypto?.randomUUID() ?? `recon-${Math.random()}`);
  const transferId = useRef(globalThis.crypto?.randomUUID() ?? `trans-${Math.random()}`);
  const [unexplained, setUnexplained] = useState<Array<{ kind: string; text: string }>>([]);
  /* الحالة الخاصة «انتهاء الجلسة» (البند 4): المعدود في كل صندوق يبقى في
   * الذاكرة ويُستعاد بعد الدخول مجدداً إن انتهت الجلسة أثناء العدّ. */
  useManageFormDraft("reconcile", [drafts], values => {
    setDrafts(values[0] as typeof drafts);
  });
  const [formResetToken, setFormResetToken] = useState(0);
  /* ت4 (أمر المالك 28/12/2026 — live-trial-round1): حماية النموذج من
   * الفقد الصامت عند التحديث/الإغلاق — dirty بلقطة بعد اكتمال التعبئة
   * (formResetToken يرتفع عندها فالقيم المعبأة تلقائياً ليست إدخالاً). */
  useBeforeUnloadGuard(useFormDirty([drafts], formResetToken));
  /* أمر أساس القالب (البند 2 و6 و8): حقيقة الشبكة لكتابتَي المطابقة
   * (الإنهاء والتحويل)، وسطر «ماذا سيتغير» فوق الزر بجسم الإنهاء نفسه —
   * رصيد كل صندوق يصبح الموجود المكتوب — و«هذا الإجراء نهائي» قبله. */
  const finishSave = useManageSave<ManageWriteOutcome>();
  const transferSave = useManageSave<ManageWriteOutcome>();
  const reconcileContext: ReconcileFinishContext = finishContextOf(
    contextParam,
    figures?.flags.unknownBalance ?? false,
  );
  const finishBody = useCallback((): Record<string, unknown> | null => {
    if (figures === null) return null;
    const boxes: Array<{ box: string; countedFils: number | null; recordedAtStartFils: number | null }> = [];
    for (const box of figures.boxes.filter(b => b.status === "active")) {
      const draft = drafts[box.id] ?? { amountText: "", matched: false };
      if (draft.matched) {
        boxes.push({
          box: box.kind,
          countedFils: box.balanceFils ?? 0,
          recordedAtStartFils: recordedAtStartOf(recordedAtStart, box.kind) ?? box.balanceFils,
        });
        continue;
      }
      const fils = draft.amountText.length === 0 ? null : parseJodInputToFils(draft.amountText);
      if (fils === null) return null;
      boxes.push({
        box: box.kind,
        countedFils: fils,
        recordedAtStartFils: recordedAtStartOf(recordedAtStart, box.kind) ?? box.balanceFils,
      });
    }
    return finishBodyOf(finishId.current, reconcileContext, boxes);
  }, [figures, drafts, recordedAtStart, reconcileContext, finishId]);
  const finishEffect = useManageEffect(
    finishBody() === null ? null : { kind: "reconcile", body: finishBody()! },
  );
  const transferBody = useCallback((): Record<string, unknown> | null => {
    const proposal = diff?.transferProposal;
    if (proposal == null) return null;
    return {
      requestId: transferId.current,
      fromBox: proposal.fromBox,
      toBox: proposal.toBox,
      amountFils: proposal.amountFils,
    };
  }, [diff, transferId]);
  const transferEffect = useManageEffect(
    step === "transfer" && transferBody() !== null ? { kind: "transfer", body: transferBody()! } : null,
  );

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
       * (P-52: «بعد الحفظ: رجوع لـP-52 والفرق محسوب من جديد").
       * #1: الرصيد المسجَّل لحظة البدء من الرابط (rc/ra) كما حُفظ عند
       * أول «التالي» — لا يُعاد حسابه من هذا الرد الجديد. */
      const recordedFromLink: RecordedAtStart = {
        cash: parseRecordedParam(returnRecordedParam.cash),
        account: parseRecordedParam(returnRecordedParam.account),
      };
      if (returnToQuestions) {
        setRecordedAtStart(recordedFromLink);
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
        setFormResetToken(token => token + 1);
        const diffResponse = await fetchReconcileDiff(counted);
        setDiff(diffResponse);
        if (diffResponse.allZero) {
          /* #1: الإنهاء التلقائي يمرّر الأرقام المقروءة مباشرة (الرصيد
           * من الرابط) — حالة figures في إغلاق load ما زالت null فكان
           * السياق يُحدَّد غلطاً. */
          await runFinish(diffResponse, recordedFromLink);
        } else {
          setStep("questions");
        }
        return;
      }
      setDrafts(initial);
      setFormResetToken(token => token + 1);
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
  }, [
    navigate,
    refreshSession,
    returnToQuestions,
    returnCountedParam.cash,
    returnCountedParam.account,
    returnRecordedParam.cash,
    returnRecordedParam.account,
  ]);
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

  /** #1: الرصيد المسجَّل لحظة أول «التالي» كسلسلة معاملات (rc/ra) في
   * وجهة الرجوع نفسها — الصفحة تنبنى من جديد بعد الإجابة فهو الوحيد
   * الذي يعرف رصيد البدء (المفقود = مجهول الافتتاح). */
  function recordedQueryString(): string {
    if (recordedAtStart === null) return "";
    const parts: string[] = [];
    if (recordedAtStart.cash !== null) parts.push(`rc=${recordedAtStart.cash}`);
    if (recordedAtStart.account !== null) parts.push(`ra=${recordedAtStart.account}`);
    return parts.join("&");
  }

  /** #1: التقاط الرصيد المسجَّل من رد الفروق — من أول «التالي» فقط
   * (null للمجهول)، ولا يُحدَّث بعده: الإجابة والتحويل يحرّكان المسجَّل
   * فيصير رصيد «لحظة الإنهاء» لا «لحظة البدء» (§3.10 و§7.2-5). */
  function recordedOfDiff(response: ReconcileDiffResponse): RecordedAtStart {
    const recorded: RecordedAtStart = { cash: null, account: null };
    for (const box of response.boxes) {
      recorded[box.kind] = box.recordedFils;
    }
    return recorded;
  }

  /** الإنهاء من زر «إنهاء» أو الرجوع المفلق للفرق — بأخطاء وحالة إرسال
   * (T56: انقطاع = E-OFFLINE ولا يُحفظ شيء؛ لا رفض صامت). #1: يمرّر
   * رصيد البدء صراحة — استدعاء load التلقائي في نفس نبضة setState
   * يقرأ الحالة القديمة. */
  async function runFinish(
    diffForResult: ReconcileDiffResponse | null,
    recordedSource: RecordedAtStart | null,
  ): Promise<void> {
    if (diffForResult === null) return;
    setFormError(null);
    await doFinish(diffForResult, recordedSource);
  }

  /** «التالي»: فروق الخادم تقرر الوجهة (الكل صفر ← إنهاء ← P-53؛ فرقان
   *  بعكس بعض ← P-51؛ وإلا ← P-52). #1: أول رد فروق هو مصدر رصيد
   *  البدء (recordedFils لكل صندوق) ويُحفظ قبل أي إنهاء تلقائي. */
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
      /* #1: الالتقاط مرة واحدة عند أول «التالي» فقط — رصيد البدء. */
      const captured = recordedAtStart ?? recordedOfDiff(response);
      setRecordedAtStart(captured);
      if (response.allZero) {
        await doFinish(response, captured);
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
   *  ثم تدفق العودة §7.2-5، وإلا روتين.
   *  #1: جسم الطلب حرفياً كما يطلب الخادم — {box: النوع، countedFils،
   *  recordedAtStartFils} — والسياق يُقرأ من الرد المُمرَّر مباشرة
   *  (الإنهاء التلقائي داخل load كان يقرأ figures من إغلاق قديم = null
   *  فيتحدد غلطاً)؛ ورصيد البدء من الالتقاط/الرابط لا من رد فروق لاحق
   *  (احتياط رابط قديم بلا rc/ra: قيمة الرد الحي). */
  async function doFinish(
    diffForResult: ReconcileDiffResponse,
    recordedSource: RecordedAtStart | null,
  ): Promise<void> {
    const unknownPresent = diffForResult.boxes.some(box => box.recordedFils === null);
    /* #20 (المرحلة 2-ب): سياق العودة يغلب المجهول — الشاشة تبعت
     * return_after_absence إذا جاية من العودة (والسيرفر يسمح بالمجهول
     * فيها بنفس حساب §7.3)، وإلا first_unknown_opening للمجهول، وإلا
     * روتين. كان المجهول يغلب سياق العودة فتُرسل first_unknown_opening
     * بلا حدث انقطاع مفتوح فيرفضها السيرفر. */
    const context = finishContextOf(contextParam, unknownPresent);
    /* الجسم من البنّاء نفسه الذي يبني طلب الأثر (مراجعة الـDiff). */
    const body = finishBodyOf(
      finishId.current,
      context,
      diffForResult.boxes.map(box => ({
        box: box.kind,
        countedFils: box.countedFils,
        recordedAtStartFils:
          box.recordedFils === null ? null : (recordedSource?.[box.kind] ?? box.recordedFils),
      })),
    );
    if (body === null) return;
    const outcome = await finishSave.run(() => finishReconcile(body as never));
    if (outcome.status !== "saved") {
      /* رفض موصوف: نصّه فوق الزر؛ ولم يُرسل/لم نتأكد: نصوص القالب من الحالة. */
      if (outcome.status === "refused") setFormError(manageErrorText(outcome.error));
      return;
    }
    /* تدقيق M11 (P-53): جملتا النتيجة الحرفيتان — «يوجد نقص {amount} غير
     * مفسَّر» / «توجد زيادة {amount} غير مفسَّرة» (|Δ| نص الخادم بلا إشارة). */
    setUnexplained(
      (diffForResult.boxes as ReconcileBoxDiff[])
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

  /** «تحقّق الآن» حين ضاع رد الإنهاء: الطلب نفسه، ثم النتيجة كما كانت. */
  async function onCheckFinish(): Promise<void> {
    const outcome = await finishSave.check();
    if (outcome.status !== "saved" || diff === null) return;
    setUnexplained(
      (diff.boxes as ReconcileBoxDiff[])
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
      const transferred = await transferSave.run(() =>
        transferBetweenBoxes({
          requestId: transferId.current,
          fromBox: proposal.fromBox as "cash" | "account",
          toBox: proposal.toBox as "cash" | "account",
          amountFils: proposal.amountFils,
        }),
      );
      if (transferred.status !== "saved") {
        if (transferred.status === "refused") setFormError(manageErrorText(transferred.error));
        setBusy(false);
        return;
      }
      const counted = countedOf();
      const response = await fetchReconcileDiff(counted.boxes);
      setDiff(response);
      if (response.allZero) {
        /* #1: رصيد البدء من الالتقاط عند «التالي» — التحويل حرّك
         * المسجَّل فلا يُعاد حسابه من هذا الرد. */
        await doFinish(response, recordedAtStart);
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
                box.balanceFils === null ? t("l.unknown_balance") : visibleMoneyText(box.textDashboard ?? "")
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
                      (known
                        ? `: ${visibleMoneyText(box.textDashboard ?? "")}`
                        : `: ${t("l.unknown_balance")}`)}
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
                {t("op.transfer")}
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
                      /* #35 (المرحلة 2-ب): «سداد» بس إذا في سطر by_me
                       * مفتوح (§7.1-3 «only if open by_me lines exist»)
                       * — كان الشرط payables وهو يجمع الدفعات المقدمة
                       * (§8) فيظهر السؤال وما في التزامات أصلاً. */
                      .filter(
                        item =>
                          item.requiresOpenPayables !== true ||
                          (figures?.balanceLines.some(
                            line => line.direction === "by_me" && line.outstandingFils > 0,
                          ) ??
                            false),
                      )
                      .map(item => (
                        <Button
                          key={item.key}
                          action="secondary"
                          onClick={() =>
                            navigate(
                              `${item.to}?recon=1&box=${box.kind}&amount=${encodeURIComponent(
                                box.deltaText,
                              )}${item.lock}&from=${encodeURIComponent(
                                /* #1: وجهة الرجوع تحمل الموجود المحفوظ
                                 * (c/a) ورصيد البدء (rc/ra) — الصفحة
                                 * تنبنى من جديد بعد الإجابة.
                                 * #43: ومعهما from الأصلي — رابط الرجوع
                                 * كان يفقد مصدر فتح المطابقة فترجع
                                 * الإجابةُ دائماً إلى «مشروعي الآن» حتى
                                 * لو فُتحت من «الصناديق» (§1.2/P-50:
                                 * الرجوع بعد النهاية للصفحة اللي فتحتها). */
                                `/manage/reconcile?step=questions${
                                  contextParam === null ? "" : "&context=return_after_absence"
                                }&${countedQueryString()}&${recordedQueryString()}&from=${encodeURIComponent(
                                  originPath,
                                )}`,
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
                {(twoBoxes ? `${entry.kind === "cash" ? t("f.cash") : t("f.account")} · ` : "") +
                  visibleMoneyText(entry.text)}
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
        {/* أمر أساس القالب (البند 6 و8): سطر الأثر في مكان ثابت فوق الزر —
           رصيد كل صندوق يصبح الموجود المكتوب (الإنهاء) أو بعد التحويل
           المقترح — و«هذا الإجراء نهائي» قبل الزر حيث يُنهي (الخادم لا
           يعكس المطابقة)، ونصوص حقيقة الشبكة من الكتالوج. */}
        {step === "balances" || step === "questions" ? (
          <EffectLine
            state={{
              status: finishEffect.status,
              lines: finishEffect.effect === null ? [] : effectLines(finishEffect.effect as ManageEffect),
              errorText: finishEffect.error === null ? undefined : manageErrorText(finishEffect.error),
            }}
          />
        ) : null}
        {step === "transfer" ? (
          <EffectLine
            state={{
              status: transferEffect.status,
              lines: transferEffect.effect === null ? [] : effectLines(transferEffect.effect as ManageEffect),
              errorText: transferEffect.error === null ? undefined : manageErrorText(transferEffect.error),
            }}
          />
        ) : null}
        {(step === "balances" || step === "questions") && finishSave.status !== "unconfirmed" ? (
          <p className="micro-manage-form__final">{t("d.final")}</p>
        ) : null}
        {finishSave.status === "not-sent" || transferSave.status === "not-sent" ? (
          <Notice tone="error">{t("s.not_sent")}</Notice>
        ) : null}
        {finishSave.status === "unconfirmed" || transferSave.status === "unconfirmed" ? (
          <Notice tone="error">{t("s.unconfirmed")}</Notice>
        ) : null}
        {finishSave.status === "checking" || transferSave.status === "checking" ? (
          <p className="micro-manage-form__status" role="status">
            {t("s.checking")}
          </p>
        ) : null}
        {finishSave.status === "unconfirmed" ? (
          <Button action="commit" block loading={busy} onClick={() => void onCheckFinish()}>
            {t("a.check_now")}
          </Button>
        ) : null}
        {step === "balances" ? (
          <Button
            action="commit"
            block
            disabled={!allBoxesAnswered || finishSave.status === "unconfirmed"}
            loading={busy}
            onClick={() => void onNext()}
          >
            {t("a.next")}
          </Button>
        ) : null}
        {step === "questions" && finishSave.status !== "unconfirmed" ? (
          <Button
            action="commit"
            block
            loading={busy}
            onClick={() => {
              /* حارس العرض فقط (نص غير صالح لا يصل هنا عملياً — مسودات
               * خطوة الأسئلة معبّأة من معاملات الرابط)؛ رصيد البدء من
               * الحالة (التقاط «التالي» أو الرابط #1). */
              const counted = countedOf();
              if (counted.error !== null) {
                setFormError(counted.error);
                return;
              }
              void runFinish(diff, recordedAtStart);
            }}
          >
            {t("r.finish")}
          </Button>
        ) : null}
        {step === "result" ? (
          <Button action="commit" block onClick={() => navigate(donePath)}>
            {t("a.ok")}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
