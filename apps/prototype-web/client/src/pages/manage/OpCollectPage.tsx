/**
 * M5.8 (UX P-63 «تحصيل أو سداد» + §5 OP-COLLECT/OP-PAY): استلام مبلغ لك
 * أو دفع مبلغ عليك — ورقة عمق كاملة بثلاثة أوضاع:
 *
 *  - حر (C-07): مفتاح تحصيل/سداد + C-05 الاسم (اقتراحات الأسماء ذات
 *    الخطوط المفتوحة بنفس الاتجاه من قراءة collect-context، وتحتها
 *    «بقي {amount}» بمجموع متبقي الاسم — رقم الخادم) + خيار «مستحق
 *    سابق»/«التزام سابق» + C-01 + C-02 + C-04.
 *  - مقفول على خط (P-45/P-21/P-20 ?line=/?sale=/?refund=): الاسم
 *    للقراءة والمبلغ الافتراضي كامل المتبقي (نص الخادم) والمفتاح مخفي؛
 *    ?pay=1 يقفل على السداد.
 *  - مطابقة (P-52 r.more.collect/r.less.pay ?recon=1): المبلغ |Δ|
 *    مقفلًا والصندوق صندوق الفرق والتاريخ مقفول على اليوم (G-21).
 *
 * الحفظ: OP-COLLECT (توزيع من الأقدم) أو OP-PAY. M5.9: نافذتا الموقف
 * مدمجتان — P-71 «تحصيل أقل من المتبقي» تظهر قبل التسجيل إذا التحصيل
 * على خط واحد والمبلغ أقل من متبقيه (الخط المقفول، أو اسم له خط واحد
 * مفتوح §5 OP-COLLECT) بأزرارها الثلاثة («يبقى مستحقاً» = التحصيل فقط؛
 * «لن يُحصَّل» = التحصيل + Q17 بالباقي في العملية نفسها)؛ وP-72 «الزيادة
 * المحصَّلة» تظهر بعد التسجيل من نتيجة الرفيق (S-OVERPAY-KEPT بنصها).
 * «بقي {amount}» رقم خادمي من collect-context (لا طرح في الواجهة).
 * حقل «ملاحظة» غير موجود عمدًا: عقد §5 مغلق بلا ملاحظة (المواصفة ملزمة).
 * R-25/T55 لكل محاولة.
 *
 * أمر أساس القالب 2/1/2027 (البند 6 و8): النموذج على القالب المشترك —
 * سطر «ماذا سيتغير» فوق الزر بجسم الحفظ نفسه (تحصيل/سداد/تصحيح)، وحقيقة
 * الشبكة من useManageSave، وسؤال واحد أعلى الصفحة، وبعد الحفظ «مدفوع
 * بالكامل» أو الباقي (ف19) حيث كان التحصيل على طلب.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useSearch } from "wouter";
import { useBeforeUnloadGuard } from "@/components/forms/useBeforeUnloadGuard";
import { useFormDirty } from "@/components/forms/useFormDirty";
import { Button, Notice } from "@/components/primitives";
import { AmountField } from "@/components/manage/AmountField";
import { BoxPicker, DateLine, type BoxKind } from "@/components/manage/opFormParts";
import { NameField } from "@/components/manage/NameField";
import { ManageFormFrame } from "@/components/manage/ManageFormFrame";
import { effectLineStateOf, useManageForm } from "@/components/manage/useManageForm";
import { useManageEffect } from "@/components/manage/useManageEffect";
import { EffectLine } from "@/components/manage/EffectLine";
import { restoreWith } from "@/components/manage/useManageFormDraft";
import {
  CorrectionRefusedView,
  blockingOperationsOf,
  type BlockingOperation,
} from "@/components/manage/CorrectionRefusedView";
import { t } from "@/application/manage/strings";
import {
  fill,
  formatDateR21,
  jodInputText,
  manageErrorText,
  parseJodInputToFils,
  saleRemainingDetail,
} from "@/application/manage/presentation";
import { todayInAmman } from "@/application/time";
import { withSavedOperations } from "@/application/manage/returnFlow";
import { announceSave } from "@/application/manage";
import {
  collectPayment,
  correctOperation,
  fetchCollectContext,
  fetchManageFigures,
  fetchNameSuggestions,
  fetchOperationDetails,
  isNetworkFailure,
  manageErrorCode,
  payDebt,
  type CollectContextResponse,
  type ManageEffect,
  type ManageOperationMessages,
  type ManageFiguresResponse,
  type OperationVersion,
} from "@/application/manage/api";

type Direction = "to_me" | "by_me";
/* M-29 (المرحلة 2-ج — القرار 12): تنبيه لا منع — تحصيل باقي طلب بتاريخ
 * قبل يوم تسليمه الفعّال يسأل قبل الإرسال («نعم، احفظ» يرسل و«غيّر
 * التاريخ» يعيد للنموذج)؛ الخادم يقبل التاريخ كما اليوم. */
type Step = "form" | "shortfall" | "overpaid" | "before_delivery";

/** نية الضغطة: قرار الباقي من شاشة النقص إن أُخِذ. */
interface CollectIntent {
  shortfall?: "write_off";
}

/** نتيجة الحفظ كما يسلّمها الإرسال للنموذج (قبل أي انتقال). */
type CollectSaveResult =
  | { kind: "correct"; operationId: string }
  | { kind: "saved"; operationIds: string[] }
  | { kind: "overpaid"; overpayKeptText: string; operationId: string };

export default function OpCollectPage() {
  const [, navigate] = useLocation();
  const search = useSearch();
  const params = new URLSearchParams(search);
  const today = todayInAmman();

  /* الأقفال: خط مباشر، أو طلب (بقية تسليمه/ردّه)، أو وضع مطابقة. */
  const lineParam = params.get("line");
  const saleParam = params.get("sale");
  const refundParam = params.get("refund");
  const reconMode = params.get("recon") === "1";
  /* أمر «راجع فلوسك» 29/12/2026 (ر4): وضع المراجعة — «دفعت» من دين له
   * تاريخ فات: نموذج السداد معبّأً (المبلغ من القراءة) والمبلغ قابل
   * للتعديل، فلا يُسجَّل شيء قبل «حفظ» (L2). */
  const reviewMode = params.get("review") === "1";
  const reviewAmountFils = Number.parseInt(params.get("amountFils") ?? "", 10);
  const correctId = params.get("correct");
  const payLock = params.get("pay") === "1" || refundParam !== null;
  const reconBox = params.get("box") === "account" ? "account" : "cash";
  const reconAmountText = (params.get("amount") ?? "").replace(/[^\d.,]/g, "");
  const fromPath = params.get("from");

  const [phase, setPhase] = useState<"loading" | "ready" | "missing" | "error">("loading");
  const [fatalError, setFatalError] = useState<string | null>(null);
  const [figures, setFigures] = useState<ManageFiguresResponse | null>(null);
  const [context, setContext] = useState<CollectContextResponse | null>(null);
  const [correctOriginal, setCorrectOriginal] = useState<OperationVersion | null>(null);
  const [direction, setDirection] = useState<Direction>(payLock ? "by_me" : "to_me");
  const [name, setName] = useState("");
  /* C-05/R-14 (تدقيق H2): الأسماء السابقة — تحمَّل مرة عند الفتح وتُفلتر
   * محليًا أثناء الكتابة («المطابقة بعد حذف المسافات»). */
  const [nameSuggestions, setNameSuggestions] = useState<string[]>([]);
  const [nameError, setNameError] = useState<string | null>(null);
  const [prior, setPrior] = useState(false);
  const [amountText, setAmountText] = useState(
    reconMode
      ? reconAmountText
      : reviewMode && Number.isSafeInteger(reviewAmountFils) && reviewAmountFils > 0
        ? jodInputText(reviewAmountFils)
        : "",
  );
  const [box, setBox] = useState<BoxKind>(reconBox);
  const [dateText, setDateText] = useState("");
  const [note, setNote] = useState("");
  const [amountError, setAmountError] = useState<string | null>(null);
  /* #30 (المرحلة 2-ج): رفض التعديل المكسور للتوازن — P-80 بقائمة الحركات. */
  const [refused, setRefused] = useState<BlockingOperation[] | null>(null);
  const [step, setStep] = useState<Step>("form");
  /* M-29: يوم التسليم الفعّال للسؤال (مخزون لحظة إطلاقه). */
  const [beforeDeliveryOn, setBeforeDeliveryOn] = useState<string | null>(null);
  /* #39 (المرحلة 2-ج): جواب سؤال P-71 في وضع التعديل — معبأ من
   * inputs.shortfall للأصل، و«يبقى مستحقاً» الافتراضي. */
  const [shortfallChoice, setShortfallChoice] = useState<"keep_outstanding" | "write_off" | null>(null);
  /* ت2 (أمر المالك 28/12/2026 — live-trial-round1): سطر بلا اسم اختير من
   * الاقتراحات — يقفل النموذج على lineId (المسار القائم نفسه عند الدخول
   * من صفحة السطر ?line=). */
  const [pickedLineId, setPickedLineId] = useState<string | null>(null);
  const [overpayText, setOverpayText] = useState<string | null>(null);
  /* تصحيح المالك (أمر «تم الحفظ»): رسالة «تم الحفظ» المؤجَّلة لشاشة «زيادة
   * محصَّلة» — تُعلَن عند زر الإغلاق فيها كالمسار العادي. */
  const [overpayNotice, setOverpayNotice] = useState<{
    text: "saved";
    undo: { type: "operations"; operationIds: string[] };
    target: string;
    silent?: boolean;
  } | null>(null);
  /* س4 (أمر المالك 29/12/2026 — customer-debt-name): اسم دين الزبون في
   * وضع التصحيح — يظهر عند رفض الخادم E-NAME-REQUIRED-FOR-DEBT (التصحيح
   * إلى أقل أعاد ديناً على بيع مسلَّم بلا اسم) والتأكيد الثاني يرسله. */
  const [debtName, setDebtName] = useState("");
  const [debtNameShown, setDebtNameShown] = useState(false);
  const [debtNameError, setDebtNameError] = useState<string | null>(null);
  const requestId = useRef(globalThis.crypto?.randomUUID() ?? `collect-${Math.random()}`);
  const intent = useRef<CollectIntent>({});
  const rawEffectRef = useRef<ManageEffect | null>(null);
  const [formResetToken, setFormResetToken] = useState(0);
  /* ت4 (أمر المالك 28/12/2026 — live-trial-round1): حماية النموذج من
   * الفقد الصامت عند التحديث/الإغلاق — dirty بلقطة بعد اكتمال التعبئة
   * (formResetToken يرتفع عندها فالقيم المعبأة تلقائياً ليست إدخالاً). */
  const dirty = useFormDirty(
    [direction, name, prior, amountText, box, dateText, note, formResetToken],
    formResetToken,
  );
  useBeforeUnloadGuard(dirty);

  /* الخط المقفول من الطلب: بقية تسليم (لك) أو رد لعميل (عليك). */
  const lockedBySale = useCallback(
    (data: ManageFiguresResponse): { lineId: string; pay: boolean } | null => {
      if (saleParam === null && refundParam === null) return null;
      const wantDirection: Direction = refundParam !== null ? "by_me" : "to_me";
      const wantedSale = refundParam ?? saleParam;
      const line = data.balanceLines.find(
        row => row.saleId === wantedSale && row.direction === wantDirection && row.outstandingFils > 0,
      );
      if (line === undefined) return null;
      return { lineId: line.id, pay: wantDirection === "by_me" };
    },
    [saleParam, refundParam],
  );

  const load = useCallback(async () => {
    try {
      const data = await fetchManageFigures("month");
      setFigures(data);
      const saleLock = lockedBySale(data);
      /* #39 (المرحلة 2-ج): وضع التعديل — تفاصيل الأصل تُقرأ أولاً (الاتجاه
       * منها)، وسياق التحصيل يستثني الحركة الأصلية فيُحسب سؤال P-71 على
       * المتبقي بعد استثناء الأصل (رقم الخادم لا حساب في الشاشة). */
      let correctDetails: OperationVersion | null = null;
      if (correctId !== null) {
        correctDetails = await fetchOperationDetails(correctId);
        setCorrectOriginal(correctDetails);
        setDirection(correctDetails.kind === "OP-PAY" ? "by_me" : "to_me");
      }
      /* #8 (المرحلة 2-ب): في وضع المطابقة كان الاتجاه ثابتاً "to_me" —
       * فسؤال «هل سددت التزاماً؟» (pay=1) يفتح «تحصيل» (اتجاه لك) بدل
       * «سداد» (عليك). صار payLock يقلب الاتجاه في وضع المطابقة أيضاً
       * (P-52/G-21: النوع مقفول حسب السؤال). */
      const effectiveDirection: Direction =
        correctDetails !== null
          ? correctDetails.kind === "OP-PAY"
            ? "by_me"
            : "to_me"
          : lineParam !== null || saleLock !== null
            ? payLock || saleLock?.pay === true
              ? "by_me"
              : "to_me"
            : reconMode
              ? payLock
                ? "by_me"
                : "to_me"
              : direction;
      const response = await fetchCollectContext({
        direction: effectiveDirection,
        /* #15 (المرحلة 2-ج): أرسل lineId من قفل الطلب (?sale=/?refund=)
         * أيضاً — بدونه يبقى locked فارغاً فلا يظهر سؤال التحصيل الناقص
         * (P-71) أصلاً من صفحة الطلب، ولا رقم «بقي» للخط المقفول. */
        /* #39 (المرحلة 2-ج): وضع التعديل — استثناء الحركة الأصلية؛ سطرها
         * يعود مقروءاً بمتبقيه بعد الاستثناء حتى لو كان متبقيه صفراً. */
        ...(correctId !== null ? { excludeOperationId: correctId } : {}),
        ...(lineParam !== null
          ? { lineId: lineParam }
          : saleLock !== null
            ? { lineId: saleLock.lineId }
            : {}),
      });
      setContext(response);
      /* C-05 (تدقيق H2): الأسماء السابقة — قراءة واحدة، بلا أثر أعمال. */
      if (saleParam === null && refundParam === null) {
        setNameSuggestions((await fetchNameSuggestions()).names);
      }
      const activeBoxes = data.boxes.filter(box => box.status === "active");
      if (!reconMode && correctId === null) {
        /* #10 (المرحلة 2-أ): بلا أي قيمة من lastBoxKind في وضع التعديل —
         * الصندوق يأتي من inputs الحركة نفسها أدناه. */
        setBox(
          (data.lastBoxKind as BoxKind | null) ?? (activeBoxes[0]?.kind === "account" ? "account" : "cash"),
        );
      }
      /* القفل: الاسم للقراءة والمبلغ كامل المتبقي (نص الخادم). */
      const lockedLine = lineParam !== null ? response.locked : null;
      if (lockedLine !== null) {
        setName(lockedLine.name ?? "");
        setAmountText(
          lockedLine.remainingFils > 0 ? lockedLine.remainingText.replace(` ${t("l.currency")}`, "") : "",
        );
      } else if (saleLock !== null) {
        const saleLine = data.balanceLines.find(row => row.id === saleLock.lineId);
        setName(saleLine?.counterpartyName ?? "");
        if (saleLine !== undefined && saleLine.outstandingFils > 0) {
          setAmountText(saleLine.text.replace(` ${t("l.currency")}`, ""));
        }
        setDirection(effectiveDirection);
      } else {
        setDirection(effectiveDirection);
      }
      /* وضع التصحيح: الحقول معبّأة من الحركة الأصلية (قُرئت أعلاه — #39). */
      if (correctDetails !== null) {
        const details = correctDetails;
        setDirection(details.kind === "OP-PAY" ? "by_me" : "to_me");
        /* #37/#10 (المرحلة 2-أ): كل حقل من inputs المحفوظة وحدها —
         * الصندوق من الحركة نفسها لا آخر صندوق، والمبلغ من رقمه لا نص
         * العرض، والاسم من inputs وإلا عمود الاسم (سطر تصحيح قبل #4)،
         * والملاحظة والتاريخ كما حفظا. تدقيق M10 (P-42): C-04 يظهر
         * دائمًا بالتاريخ الأصلي — كما في كل النماذج الشقيقة. */
        const inputs = details.inputs;
        if (inputs !== null) {
          if (typeof inputs.amountFils === "number" && inputs.amountFils > 0) {
            setAmountText(jodInputText(inputs.amountFils));
          } else if (details.amountText !== null) {
            setAmountText(details.amountText.replace(` ${t("l.currency")}`, ""));
          }
          if (inputs.box === "cash" || inputs.box === "account") {
            setBox(inputs.box);
          }
          if (typeof inputs.counterpartyName === "string" && inputs.counterpartyName.length > 0) {
            setName(inputs.counterpartyName);
          } else if (details.name !== null) {
            setName(details.name);
          }
          if (typeof inputs.note === "string" && inputs.note.length > 0) {
            setNote(inputs.note);
          }
          /* #39 (المرحلة 2-ج): تعبئة الاختيار من inputs.shortfall — أصلٌ
           * فيه شطب يفتح على «لن يُحصَّل» معبأً. */
          if (inputs.shortfall === "write_off" || inputs.shortfall === "keep_outstanding") {
            setShortfallChoice(inputs.shortfall);
          }
        } else {
          if (details.amountText !== null) {
            setAmountText(details.amountText.replace(` ${t("l.currency")}`, ""));
          }
          if (details.name !== null) setName(details.name);
        }
        setDateText(details.effectiveOn);
      }
      setPhase("ready");
      setFormResetToken(token => token + 1);
    } catch (error) {
      if (isNetworkFailure(error)) {
        setFatalError(t("E-OFFLINE"));
        setPhase("error");
        return;
      }
      setPhase("missing");
    }
  }, [correctId, direction, lineParam, lockedBySale, payLock, reconMode]);
  useEffect(() => {
    void load();
  }, [load]);

  /* اشتقاقات ما بعد الإرجاعات الشرطية نفسها، هنا قبلها لأن جسم الحفظ (خطاف)
   * يُبنى قبل أي إرجاع. */
  const earlyLocked =
    (lineParam !== null && context?.locked !== null) ||
    pickedLineId !== null ||
    saleParam !== null ||
    refundParam !== null;
  const earlyLockedLineId = lineParam ?? pickedLineId;
  const earlyTrimmedName = name.trim();
  const earlyAmountFils = amountText.length === 0 ? null : parseJodInputToFils(amountText);
  const earlyCorrectedRemaining = correctId !== null ? (context?.locked?.remainingFils ?? null) : null;
  const earlyCorrectionShortfallDue =
    correctId !== null &&
    correctOriginal?.kind === "OP-COLLECT" &&
    direction === "to_me" &&
    earlyAmountFils !== null &&
    earlyAmountFils > 0 &&
    earlyCorrectedRemaining !== null &&
    earlyCorrectedRemaining > 0 &&
    earlyAmountFils < earlyCorrectedRemaining;
  const earlyBackTo =
    fromPath !== null && (fromPath.startsWith("/manage/") || fromPath === "/")
      ? fromPath
      : earlyLocked
        ? "/manage/balances"
        : "/";
  const reconBackTo =
    fromPath !== null && fromPath.startsWith("/manage/reconcile") ? fromPath : "/manage/reconcile";
  /* أمر أساس القالب (البند 6): جسم الحفظ كما يُرسل حرفياً — بنّاء واحد
   * يستعمله الإرسال وطلب الأثر: تصحيح، أو تحصيل، أو سداد. null ما دام
   * المبلغ أو الاسم الإلزامي ناقصاً. */
  const buildBody = useCallback(
    (shortfall: "write_off" | undefined): Record<string, unknown> | null => {
      if (earlyAmountFils === null) return null;
      if (!earlyLocked && !reconMode && earlyTrimmedName.length === 0) return null;
      if (correctId !== null && correctOriginal !== null) {
        return {
          requestId: requestId.current,
          operationId: correctId,
          /* س1: اسم دين الزبون الاختياري يُحفظ على بيع الحركة في المعاملة نفسها. */
          ...(debtName.trim().length > 0 ? { customerName: debtName.trim() } : {}),
          inputs: {
            amountFils: earlyAmountFils,
            box,
            ...(correctOriginal.kind === "OP-COLLECT" || correctOriginal.kind === "OP-PAY"
              ? lineParam !== null
                ? { balanceLineId: lineParam }
                : {}
              : {}),
            ...(dateText.length > 0 ? { effectiveOn: dateText } : {}),
            /* #39 (المرحلة 2-ج): جواب سؤال P-71 بالتعديل يمر مع التصحيح. */
            ...(earlyCorrectionShortfallDue && shortfallChoice !== null
              ? { shortfall: shortfallChoice }
              : {}),
            ...(note.trim().length > 0 ? { note: note.trim() } : {}),
          },
        };
      }
      const lineRef =
        earlyLocked && earlyLockedLineId !== null
          ? { balanceLineId: earlyLockedLineId }
          : saleParam !== null && figures !== null
            ? { balanceLineId: lockedBySale(figures)?.lineId }
            : refundParam !== null && figures !== null
              ? { balanceLineId: lockedBySale(figures)?.lineId }
              : {};
      return {
        requestId: requestId.current,
        amountFils: earlyAmountFils,
        box,
        ...(dateText.length > 0 ? { effectiveOn: dateText } : {}),
        /* «ملاحظة» اختيارية (تدقيق M2) — الفارغة غير مرسلة. */
        ...(note.trim().length > 0 ? { note: note.trim() } : {}),
        ...lineRef,
        ...(!earlyLocked && earlyTrimmedName.length > 0 ? { counterpartyName: earlyTrimmedName } : {}),
        ...(prior ? { priorBalance: true } : {}),
        ...(direction === "to_me" && shortfall !== undefined ? { shortfall } : {}),
      };
    },
    [
      earlyAmountFils,
      earlyLocked,
      reconMode,
      earlyTrimmedName,
      correctId,
      correctOriginal,
      debtName,
      box,
      lineParam,
      dateText,
      earlyCorrectionShortfallDue,
      shortfallChoice,
      note,
      earlyLockedLineId,
      saleParam,
      refundParam,
      figures,
      lockedBySale,
      prior,
      direction,
      requestId,
    ],
  );
  const input = useCallback((): Record<string, unknown> | null => buildBody(undefined), [buildBody]);
  const send = useCallback(
    async (_body: Record<string, unknown>): Promise<CollectSaveResult> => {
      const body = buildBody(intent.current.shortfall);
      if (body === null) throw new Error("E-AMOUNT");
      if (correctId !== null && correctOriginal !== null) {
        const outcome = await correctOperation(body as never);
        return { kind: "correct", operationId: outcome.result.operationId };
      }
      if (direction === "to_me") {
        const outcome = await collectPayment(body as never);
        /* P-72: زيادة محصَّلة على متبقي طلب — من نتيجة الرفيق (T23). */
        const data = outcome.result.data as ManageOperationMessages | undefined;
        if (data?.messages?.includes("S-OVERPAY-KEPT") === true) {
          return {
            kind: "overpaid",
            overpayKeptText: data.overpayKeptText ?? "",
            operationId: outcome.result.operationId,
          };
        }
        return { kind: "saved", operationIds: [outcome.result.operationId] };
      }
      const outcome = await payDebt(body as never);
      return { kind: "saved", operationIds: [outcome.result.operationId] };
    },
    [buildBody, correctId, correctOriginal, direction],
  );
  /* مراجعة الـDiff: قرار «لن يُحصَّل» يغيّر الربح وما لك، فله أثره الخاص
   * المطلوب من الخادم بالبنّاء نفسه + قرار النقص، ويُعرض على شاشة القرار. */
  const collectKind = correctId !== null ? "correct" : direction === "to_me" ? "collect" : "pay";
  const writeOffBody = useCallback((): Record<string, unknown> | null => {
    if (direction !== "to_me") return null;
    return buildBody("write_off");
  }, [buildBody, direction]);
  const writeOffEffectState = useManageEffect(
    step === "shortfall" && writeOffBody() !== null
      ? { kind: collectKind as "collect" | "pay" | "correct", body: writeOffBody()! }
      : null,
  );
  const form = useManageForm<CollectSaveResult>({
    kind: collectKind,
    /* «انتهاء الجلسة» (البند 4): ما كُتب هنا يُستعاد بعد الدخول مجدداً. */
    draft: {
      key: "op/collect",
      values: [direction, name, prior, amountText, box, dateText, note],
      restore: restoreWith([setDirection, setName, setPrior, setAmountText, setBox, setDateText, setNote]),
    },
    input,
    send,
    onSaved: result => {
      if (result.kind === "correct") {
        /* #50 (المرحلة 2-أ): بعد التعديل تظهر العملية الجديدة غير ملغاة،
         * والرجوع لا يعيد نموذج التعديل (replace). وت2: بلا تراجع. */
        announceSave({ text: "saved", target: `/manage/activity/${result.operationId}` });
        navigate(`/manage/activity/${result.operationId}`, { replace: true });
        return;
      }
      const target = reconMode ? reconBackTo : earlyBackTo;
      if (result.kind === "overpaid") {
        setOverpayText(result.overpayKeptText);
        setOverpayNotice({
          text: "saved",
          undo: { type: "operations", operationIds: [result.operationId] },
          target,
          silent: reconMode,
        });
        setStep("overpaid");
        return;
      }
      /* أمر «تم الحفظ» مع «تراجع» (ت2): التحصيل والسداد «تم الحفظ» مع
       * «تراجع» للعملية المفردة؛ وف19: بعد التحصيل «مدفوع بالكامل» أو
       * الباقي (من أثر الخادم حيث كان التحصيل على طلب). */
      const remainingDetail = saleRemainingDetail(rawEffectRef.current);
      announceSave({
        /* تصحيح المالك: السداد المفتوح من موعد دفع (review=1 وpay=1) نصه
         * «سُجّل الدفع» لا «تم الحفظ». */
        text: reviewMode && payLock ? "payment" : "saved",
        undo: { type: "operations", operationIds: result.operationIds },
        target,
        silent: reconMode,
        ...(remainingDetail === null
          ? {}
          : remainingDetail === t("fx.remaining_none")
            ? { detail: t("f.pay_full") }
            : { detail: remainingDetail }),
      });
      /* أمر «راجع فلوسك» 29/12/2026 (ر4): جواب المراجعة يرجع إليها حاملاً
       * معرّف العملية فتعرض رسالة «تراجع» (ر3). */
      navigate(withSavedOperations(target, result.operationIds, "payment"));
    },
  });
  rawEffectRef.current = form.rawEffect;
  const busy = form.saveState.status === "saving" || form.saveState.status === "checking";
  /* رفض من الخادم: س4 اسم دين الزبون في وضع التصحيح (الحقل يظهر والرسالة
   * عنده)، أو #30 رفض تعديل مكسور للتوازن (قائمة الحركات المانعة). */
  useEffect(() => {
    if (form.saveState.status !== "refused") return;
    const error = form.saveState.error;
    if (correctId !== null && manageErrorCode(error) === "E-NAME-REQUIRED-FOR-DEBT") {
      setDebtNameShown(true);
      return;
    }
    const blocked = blockingOperationsOf(error);
    if (blocked !== null) setRefused(blocked);
  }, [form.saveState.status, form.saveState.error, correctId]);

  if (phase === "loading") {
    return (
      <div className="micro-manage-sheet" dir="rtl" aria-busy="true">
        <span className="micro-manage-page__loading" />
      </div>
    );
  }
  if (phase === "error" || phase === "missing") {
    return (
      <div className="micro-manage-sheet" dir="rtl">
        <div className="micro-manage-sheet__body">
          <Notice tone="error" role="alert">
            {phase === "error" ? fatalError : t("e.empty_search")}
          </Notice>
        </div>
        <div className="micro-manage-sheet__save">
          <Button action="secondary" block onClick={() => navigate(fromPath ?? "/")}>
            {t("a.back")}
          </Button>
        </div>
      </div>
    );
  }

  const twoBoxes = (figures?.boxes.filter(box => box.status === "active").length ?? 0) > 1;
  /* C-05 (تدقيق H2/M13): مصدرا الاقتراحات — أسماء الخطوط المفتوحة بنفس
   * الاتجاه أولًا (بمتبقياتها الخادمية)، ثم الأسماء السابقة (R-14) التي
   * ليست منها. تركيب قوائم عرض — لا حساب. */
  const openLineNames = new Map((context?.names ?? []).map(row => [row.name, row]));
  const collectSuggestions = [
    ...openLineNames.keys(),
    ...nameSuggestions.filter(previous => !openLineNames.has(previous)),
  ];
  const rowMeta = (candidate: string): string | null => {
    const open = openLineNames.get(candidate);
    return open === undefined ? null : fill("d.short_remaining", { amount: open.remainingText });
  };

  /* نفس الاشتقاقات المحسوبة قبل الإرجاعات الشرطية (جسم الحفظ يستعملها). */
  const locked = earlyLocked;
  /* ت2: الخط المقفول الفعلي — من الرابط أو من اختيار سطر بلا اسم. */
  const lockedLineId = earlyLockedLineId;
  /* الاسم المطابق (بعد قصّ الفراغ) — «بقي {amount}» من قراءة السياق. */
  const trimmedName = earlyTrimmedName;
  const nameEntry = context?.names.find(row => row.name === trimmedName) ?? null;
  const amountFils = earlyAmountFils;
  const backTo = earlyBackTo;

  /** شرط P-71 (§5): تحصيل على خط واحد (مقفول أو اسم ذي خط واحد مفتوح)
   *  والمبلغ أقل من متبقيه — سؤال «يبقى مستحقاً/لن يُحصَّل» قبل التسجيل. */
  function shortfallDue(): boolean {
    /* #39 (المرحلة 2-ج): وضع التعديل — سؤال P-71 اختيار داخل النموذج
     * (بالمتبقي بعد استثناء الأصل) لا نافذة خطوات. */
    if (correctId !== null) return false;
    if (direction !== "to_me" || prior || amountFils === null || amountFils <= 0) return false;
    if (locked) {
      const remaining = context?.locked?.remainingFils ?? 0;
      return remaining > 0 && amountFils < remaining;
    }
    if (reconMode) return false;
    const entry = context?.names.find(row => row.name === trimmedName);
    return (
      entry !== undefined &&
      entry.linesCount === 1 &&
      entry.remainingFils > 0 &&
      amountFils < entry.remainingFils
    );
  }

  /* #39 (المرحلة 2-ج): سؤال P-71 بالتعديل — المتبقي بعد استثناء الحركة
   * الأصلية (رقم الخادم من locked السياق المستثنى)؛ المقارنة قرار عرض
   * لا حساب. */
  const correctedRemaining = correctId !== null ? (context?.locked?.remainingFils ?? null) : null;
  const correctionShortfallDue =
    correctId !== null &&
    correctOriginal?.kind === "OP-COLLECT" &&
    direction === "to_me" &&
    amountFils !== null &&
    amountFils > 0 &&
    correctedRemaining !== null &&
    correctedRemaining > 0 &&
    amountFils < correctedRemaining;

  /* M-29 (المرحلة 2-ج — القرار 12 المعتمد): التاريخ المكتوب قبل يوم
   * التسليم الفعّال للطلب — تحصيل باقي طلب (سطر sale_remainder مقفول
   * بـ?line= أو ?sale= أو وضع التعديل) بسؤال قبل الإرسال. المقارنة
   * النصية قرار عرض لا حساب مالي. */
  function beforeDeliveryDue(): boolean {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateText)) return false;
    const saleLock = figures !== null ? lockedBySale(figures) : null;
    const effectiveLineId =
      lockedLineId !== null
        ? lockedLineId
        : saleParam !== null
          ? (saleLock?.lineId ?? null)
          : correctId !== null
            ? (context?.locked?.lineId ?? null)
            : null;
    if (effectiveLineId === null || figures === null) return false;
    const line = figures.balanceLines.find(row => row.id === effectiveLineId);
    if (line === undefined || line.kind !== "sale_remainder" || line.saleId === null) return false;
    const deliveredOn = figures.salesList.find(row => row.id === line.saleId)?.deliveredOn ?? null;
    if (deliveredOn === null) return false;
    if (dateText < deliveredOn) {
      setBeforeDeliveryOn(deliveredOn);
      return true;
    }
    return false;
  }

  /** بعد سؤال التاريخ (أو بلا شرطه): سؤال P-71 إن استحق ثم الحفظ. */
  function continueAfterDateCheck(): void {
    if (shortfallDue()) {
      /* جملة P-71 برقم خادمي: المتبقي بعد هذا التحصيل المرشَّح.
       * #15 (المرحلة 2-ج): أرسل collectFils في جسم الطلب، ومعه lineId
       * للخط المقفول (?line=) أو خط الطلب (?sale=) أو سطر الاسم الوحيد
       * المفتوح — بدونهما يظهر سؤال P-71 برقم فارغ من الخادم. */
      const saleLock = figures !== null ? lockedBySale(figures) : null;
      const singleNameLine =
        lineParam !== null || saleLock !== null
          ? undefined
          : figures?.balanceLines.find(
              row =>
                row.direction === direction &&
                row.outstandingFils > 0 &&
                row.counterpartyName === trimmedName,
            );
      void fetchCollectContext({
        direction,
        ...(lockedLineId !== null
          ? { lineId: lockedLineId }
          : saleLock !== null
            ? { lineId: saleLock.lineId }
            : singleNameLine !== undefined
              ? { lineId: singleNameLine.id }
              : {}),
        ...(amountFils === null ? {} : { collectFils: amountFils }),
      })
        .then(response => setContext(response))
        .catch(() => undefined);
      setStep("shortfall");
      return;
    }
    startSave();
  }

  function onValidate(): void {
    if (!locked && !reconMode && trimmedName.length === 0) {
      setNameError(t("E-NAME-REQUIRED"));
      return;
    }
    if (amountFils === null || amountFils <= 0) {
      setAmountError(t("E-AMOUNT"));
      return;
    }
    /* M-29: سؤال التاريخ قبل الإرسال يسبق سؤال P-71 (نعم ← يكمل إليه). */
    if (beforeDeliveryDue()) {
      setStep("before_delivery");
      return;
    }
    continueAfterDateCheck();
  }

  /** الحفظ: فحص واحد ثم إرسال واحد بالقالب (نية قرار الباقي تُقرأ وقت الإرسال). */
  function startSave(shortfall?: "write_off"): void {
    /* س4: الحقل ظهر والاسم فارغ → «أدخل الاسم» عند الحقل بلا إرسال. */
    if (correctId !== null && correctOriginal !== null && debtNameShown && debtName.trim().length === 0) {
      setDebtNameError(t("E-NAME-REQUIRED"));
      return;
    }
    setDebtNameError(null);
    setNameError(null);
    setAmountError(null);
    intent.current = shortfall === undefined ? {} : { shortfall };
    void form.submit();
  }

  /* #30 (المرحلة 2-ج) — P-80 رفض التعديل (المكوّن المشترك).
   * قبل كل خطوات step: الرفض قد يصل من الحفظ من أي خطوة (التاريخ
   * أو الناقص) فتُعرض قائمة الحركات المانعة مهما كانت الخطوة الحالية. */
  if (refused !== null) {
    return (
      <CorrectionRefusedView
        title={t(direction === "to_me" ? "op.collect" : "op.pay")}
        operations={refused}
        testId="manage-collect"
        onOk={() => setRefused(null)}
        onOpenOperation={id => navigate(`/manage/activity/${id}`)}
      />
    );
  }

  /* P-72 — الزيادة المحصَّلة (بعد التسجيل؛ من نتيجة الرفيق). */
  if (step === "overpaid") {
    return (
      <div className="micro-manage-sheet" dir="rtl">
        <div className="micro-manage-sheet__body">
          <p className="micro-manage-card__line" data-testid="manage-collect-overpaid">
            {t("S-OVERPAY-KEPT").replace("{amount}", overpayText ?? "")}
          </p>
        </div>
        <div className="micro-manage-sheet__save">
          <Button
            action="commit"
            block
            onClick={() => {
              /* تصحيح المالك: الرسالة تُعلَن من زر الإغلاق هنا كالمسار العادي. */
              if (overpayNotice !== null) announceSave(overpayNotice);
              navigate(reconMode ? reconBackTo : backTo);
            }}
          >
            {t("a.ok")}
          </Button>
        </div>
      </div>
    );
  }

  /* M-29 (المرحلة 2-ج — القرار 12): التاريخ قبل يوم التسليم — سؤال قبل
   * الإرسال؛ «نعم، احفظ» يكمل (إلى سؤال P-71 إن استحق ثم الحفظ) بتاريخه،
   * و«غيّر التاريخ» يعيد للنموذج بلا إرسال. */
  if (step === "before_delivery") {
    return (
      <div className="micro-manage-sheet" dir="rtl">
        <h1 className="micro-manage-sheet__title">{t("op.collect")}</h1>
        <div className="micro-manage-sheet__body">
          <p className="micro-manage-card__line" data-testid="manage-collect-before-delivery">
            {fill("d.before_delivery", { date: formatDateR21(beforeDeliveryOn ?? "") })}
          </p>
        </div>
        <div className="micro-manage-sheet__save">
          {form.frame.formError ? (
            <Notice tone="error" role="alert">
              {form.frame.formError}
            </Notice>
          ) : null}
          {form.saveState.status === "not-sent" ? <Notice tone="error">{t("s.not_sent")}</Notice> : null}
          {form.saveState.status === "unconfirmed" ? (
            <Notice tone="error">{t("s.unconfirmed")}</Notice>
          ) : null}
          {form.saveState.status === "checking" ? (
            <p className="micro-manage-form__status" role="status">
              {t("s.checking")}
            </p>
          ) : null}
          {form.saveState.status === "unconfirmed" ? (
            <Button action="commit" block loading={busy} onClick={() => void form.check()}>
              {t("a.check_now")}
            </Button>
          ) : (
            <>
              <Button action="commit" block loading={busy} onClick={() => continueAfterDateCheck()}>
                {t("a.save_anyway")}
              </Button>
              <Button action="secondary" block onClick={() => setStep("form")} disabled={busy}>
                {t("a.change_date")}
              </Button>
            </>
          )}
        </div>
      </div>
    );
  }

  /* P-71 — تحصيل أقل من المتبقي على خط واحد (قبل التسجيل). */
  if (step === "shortfall") {
    return (
      <div className="micro-manage-sheet" dir="rtl">
        <h1 className="micro-manage-sheet__title">{t("op.collect")}</h1>
        <div className="micro-manage-sheet__body">
          <p className="micro-manage-card__line" data-testid="manage-collect-shortfall">
            {t("d.short_remaining").replace("{amount}", context?.remainingAfterText ?? "")}
          </p>
        </div>
        <div className="micro-manage-sheet__save">
          {form.frame.formError ? (
            <Notice tone="error" role="alert">
              {form.frame.formError}
            </Notice>
          ) : null}
          {form.saveState.status === "not-sent" ? <Notice tone="error">{t("s.not_sent")}</Notice> : null}
          {form.saveState.status === "unconfirmed" ? (
            <Notice tone="error">{t("s.unconfirmed")}</Notice>
          ) : null}
          {form.saveState.status === "checking" ? (
            <p className="micro-manage-form__status" role="status">
              {t("s.checking")}
            </p>
          ) : null}
          {form.saveState.status === "unconfirmed" ? (
            <Button action="commit" block loading={busy} onClick={() => void form.check()}>
              {t("a.check_now")}
            </Button>
          ) : (
            <>
              {/* أثر كل قرار بجسمه نفسه: الباقي ديناً، أو «لن يُحصَّل». */}
              <EffectLine
                state={form.effect}
                caption={fill("s.effect_if", { action: t("f.short_remain") })}
                testId="manage-effect-remain"
              />
              <Button action="commit" block loading={busy} onClick={() => startSave()}>
                {t("f.short_remain")}
              </Button>
              <EffectLine
                state={effectLineStateOf(writeOffEffectState)}
                caption={fill("s.effect_if", { action: t("f.short_writeoff") })}
                testId="manage-effect-writeoff"
              />
              <Button action="secondary" block loading={busy} onClick={() => startSave("write_off")}>
                {t("f.short_writeoff")}
              </Button>
            </>
          )}
          <Button action="quiet" block onClick={() => setStep("form")} disabled={busy}>
            {t("a.back")}
          </Button>
        </div>
      </div>
    );
  }

  /* أمر أساس القالب (البند 6): النموذج على القالب المشترك — سؤال واحد
   * أعلى الصفحة حسب الاتجاه (ف19)، و«الملاحظة» حقل نادر تحت «إظهار المزيد». */
  const serverAmountError = form.fieldError("amount");
  const serverNameError = form.fieldError("name");
  const noteField = (
    <div className="micro-manage-field">
      <label className="micro-manage-field__label" htmlFor="manage-collect-note">
        {t("f.note")}
      </label>
      <input
        id="manage-collect-note"
        data-testid="manage-collect-note"
        type="text"
        value={note}
        onChange={event => setNote(event.target.value)}
        className="micro-manage-field__input"
      />
    </div>
  );
  return (
    <ManageFormFrame
      {...form.frame}
      title={t(direction === "to_me" ? "op.collect" : "op.pay")}
      question={t(correctId !== null ? "q.correct" : direction === "to_me" ? "q.collect" : "q.pay")}
      mainLabel={t("a.save")}
      onMain={onValidate}
      more={noteField}
      moreTestId="manage-collect-more"
      dirty={dirty}
      onBack={() => navigate(reconMode ? reconBackTo : backTo)}
      testId="manage-collect-form"
    >
      {/* 1. المفتاح — مخفي عند القفل أو المطابقة أو التصحيح. */}
      {!locked && !reconMode && correctId === null ? (
        <div className="micro-manage-choice" role="group" data-testid="manage-collect-direction">
          <label className="micro-manage-choice__option">
            <input
              type="radio"
              name="collect-direction"
              checked={direction === "to_me"}
              onChange={() => {
                setDirection("to_me");
                setPrior(false);
                void (async () => {
                  const response = await fetchCollectContext({ direction: "to_me" });
                  setContext(response);
                })();
              }}
            />
            <span>{t("op.collect")}</span>
          </label>
          <label className="micro-manage-choice__option">
            <input
              type="radio"
              name="collect-direction"
              checked={direction === "by_me"}
              onChange={() => {
                setDirection("by_me");
                setPrior(false);
                void (async () => {
                  const response = await fetchCollectContext({ direction: "by_me" });
                  setContext(response);
                })();
              }}
            />
            <span>{t("op.pay")}</span>
          </label>
        </div>
      ) : null}

      {/* 2. الاسم (C-05) — للقراءة عند القفل؛ الاقتراحات أثناء الكتابة
       * (تدقيق H2/M13): أسماء الخطوط المفتوحة بنفس الاتجاه أولًا
       * («بقي {amount}» الخادمية) ثم الأسماء السابقة — فلترة محلية بعد
       * حذف المسافات، والاختيار من الخطوط المفتوحة يعبّئ المبلغ أيضًا
       * (بلا تعبئة في وضع المطابقة: المبلغ مقفول على |Δ| G-21). */}
      {locked ? (
        <div className="micro-manage-field">
          <label className="micro-manage-field__label" htmlFor="manage-collect-name-locked">
            {t("f.name")}
          </label>
          <p className="micro-manage-card__line" data-testid="manage-collect-name-locked">
            {trimmedName}
          </p>
        </div>
      ) : (
        <NameField
          label={t("f.name")}
          value={name}
          error={nameError ?? undefined}
          testId="manage-collect-name"
          onTextChange={text => {
            setName(text);
            setNameError(null);
          }}
          suggestions={collectSuggestions}
          suggestionMeta={rowMeta}
          onPickSuggestion={pickedName => {
            const open = openLineNames.get(pickedName);
            if (open !== undefined && !reconMode) {
              setAmountText(open.remainingText.replace(` ${t("l.currency")}`, ""));
            }
          }}
        />
      )}
      {!locked && correctId === null && (context?.unnamedLines ?? []).length > 0 ? (
        /* ت2: ديون بلا اسم — سطر لكل دين بالشكل نفسه؛ الاختيار يقفل على
         * lineId (بلا جمع ولا مطابقة نص «بدون اسم»). */
        <div className="micro-manage-picker" data-testid="manage-collect-unnamed">
          {context!.unnamedLines.map(row => (
            <button
              key={row.lineId}
              type="button"
              className="micro-manage-picker__row"
              onClick={() => {
                setPickedLineId(row.lineId);
                void fetchCollectContext({ direction, lineId: row.lineId })
                  .then(response => setContext(response))
                  .catch(() => undefined);
                setName(t("l.no_name"));
                setAmountText(row.remainingText.replace(` ${t("l.currency")}`, ""));
                setFormResetToken(token => token + 1);
              }}
            >
              <span className="micro-manage-line__desc">{`${t("l.no_name")} — ${row.description}`}</span>
              <span className="micro-manage-line__meta">
                {fill("d.short_remaining", { amount: row.remainingText })}
              </span>
            </button>
          ))}
        </div>
      ) : null}
      {nameEntry !== null && trimmedName.length > 0 ? (
        <p className="micro-manage-card__line micro-manage-card__line--secondary">
          {fill("d.short_remaining", { amount: nameEntry.remainingText })}
        </p>
      ) : null}

      {/* 3. مستحق/التزام سابق — مخفي عند القفل والتصحيح فقط (تدقيق M1:
       * P-52 تحصيل «فيه مستحق سابق» — وضع المطابقة ليس قفل خط). */}
      {!locked && correctId === null ? (
        <label className="micro-manage-check">
          <input
            type="checkbox"
            checked={prior}
            onChange={event => setPrior(event.target.checked)}
            data-testid="manage-collect-prior"
          />
          <span>{t(direction === "to_me" ? "f.prior_receivable" : "f.prior_payable")}</span>
        </label>
      ) : null}
      {prior ? (
        <p className="micro-manage-card__line micro-manage-card__line--secondary">{t("l.prior_no_profit")}</p>
      ) : null}

      {/* 4. المبلغ (C-01) — الخطأ بجانب خانته. */}
      <AmountField
        label={t("f.amount")}
        value={amountText}
        error={amountError ?? serverAmountError}
        testId="manage-collect-amount"
        onTextChange={text => {
          setAmountText(text);
          setAmountError(null);
        }}
      />

      {/* س4 (أمر المالك 29/12/2026): اسم دين الزبون — يظهر عند رفض
       * الخادم E-NAME-REQUIRED-FOR-DEBT في وضع التصحيح، والتأكيد الثاني
       * يرسله مع العملية (مستقل عن حقل اسم الطرف أعلاه). */}
      {debtNameShown ? (
        <div className="micro-manage-field">
          <label className="micro-manage-field__label" htmlFor="manage-collect-debt-name">
            {t("f.customer")}
          </label>
          <input
            id="manage-collect-debt-name"
            data-testid="manage-collect-debt-name"
            type="text"
            value={debtName}
            onChange={event => {
              setDebtName(event.target.value);
              if (debtNameError !== null) setDebtNameError(null);
            }}
            className="micro-manage-field__input"
          />
          {debtNameError !== null || serverNameError !== undefined ? (
            <p
              className="micro-manage-field__error"
              role="alert"
              data-testid="manage-collect-debt-name-error"
            >
              {debtNameError ?? serverNameError}
            </p>
          ) : null}
        </div>
      ) : null}

      {/* #39 (المرحلة 2-ج): سؤال P-71 بالتعديل — المتبقي بعد استثناء
       * الحركة الأصلية (رقم الخادم) والاختيار معبأ من inputs.shortfall. */}
      {correctionShortfallDue ? (
        <>
          <p
            className="micro-manage-card__line micro-manage-card__line--secondary"
            data-testid="manage-collect-correct-remaining"
          >
            {fill("d.short_remaining", { amount: context?.locked?.remainingText ?? "" })}
          </p>
          <div className="micro-manage-choice" role="group" data-testid="manage-collect-correct-shortfall">
            <label className="micro-manage-choice__option">
              <input
                type="radio"
                name="correct-shortfall"
                checked={shortfallChoice !== "write_off"}
                onChange={() => setShortfallChoice("keep_outstanding")}
              />
              <span>{t("f.short_remain")}</span>
            </label>
            <label className="micro-manage-choice__option">
              <input
                type="radio"
                name="correct-shortfall"
                checked={shortfallChoice === "write_off"}
                onChange={() => setShortfallChoice("write_off")}
              />
              <span>{t("f.short_writeoff")}</span>
            </label>
          </div>
        </>
      ) : null}

      {/* 5. C-02 الصندوق — صندوقان وغير مطابقة. */}
      {twoBoxes && !reconMode ? (
        <BoxPicker value={box} onChange={setBox} testId="manage-collect-box" />
      ) : null}

      {/* 6. C-04 التاريخ — مقفول على تاريخ المطابقة/الأصلي؛ مخفي بالمطابقة. */}
      {!reconMode ? (
        <DateLine value={dateText} onChange={setDateText} max={today} testId="manage-collect-date" />
      ) : null}
    </ManageFormFrame>
  );
}
