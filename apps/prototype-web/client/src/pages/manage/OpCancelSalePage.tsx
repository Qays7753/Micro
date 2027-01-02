/**
 * M5.9 (UX P-73 «إلغاء الطلب» + §5 OP-CANCEL-SALE): ورقة عمق من P-21/P-12.
 * «سيُلغى الطلب.» ثم إن عليه دفعات: سؤال واحد «ماذا يحدث للمبلغ الذي دفعه
 * الزبون؟» بثلاثة أجوبة (أرجعه كاملاً / أحتفظ بجزء وأرجع الباقي / أحتفظ به
 * كاملاً) — لا شيء مُختار مسبقاً (أمر أساس القالب، البند 7)، ولا يُرسل
 * الإلغاء قبل اختيار. إن كان المرجَّع أقل من المدفوع: سؤال الرد (الآن
 * بصندوقه أو لاحقاً). الإلغاء نهائي فيُقال قبل الزر (البند 8). C-04 تاريخ
 * الإلغاء (الافتراضي اليوم، بلا مستقبل).
 *
 * أمر أساس القالب (البند 6): النموذج على القالب المشترك — سطر الأثر
 * يُطلب بالجسم نفسه الذي يُرسل بعد اكتمال الاختيار، والحفظ بحقيقة الشبكة.
 * العميل لا يحسب مالاً: ما يُحتفظ به رقمٌ يكتبه المستخدم أو الدفعات كما
 * جاءت من الخادم، والأثر (الأرقام) من الخادم وحده.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useParams, useSearch } from "wouter";
import { useBeforeUnloadGuard } from "@/components/forms/useBeforeUnloadGuard";
import { useFormDirty } from "@/components/forms/useFormDirty";
import { Button, Notice } from "@/components/primitives";
import { AmountField } from "@/components/manage/AmountField";
import { BoxPicker, DateLine, type BoxKind } from "@/components/manage/opFormParts";
import { ManageFormFrame } from "@/components/manage/ManageFormFrame";
import { useManageForm } from "@/components/manage/useManageForm";
import { t, type ManageStringKey } from "@/application/manage/strings";
import { announceSave } from "@/application/manage";
import { jodInputText, parseJodInputToFils } from "@/application/manage/presentation";
import { todayInAmman } from "@/application/time";
import {
  cancelSale,
  fetchManageFiguresWithoutLists,
  fetchSaleDetails,
  isNetworkFailure,
  type ManageFiguresResponse,
  type SaleDetailsResponse,
} from "@/application/manage/api";

type RefundChoice = "now" | "later";
type PrepayChoice = "return_all" | "keep_part" | "keep_all";

const PREPAY_CHOICES: ReadonlyArray<{ value: PrepayChoice; label: ManageStringKey }> = [
  { value: "return_all", label: "f.prepay_return_all" },
  { value: "keep_part", label: "f.prepay_keep_part" },
  { value: "keep_all", label: "f.prepay_keep_all" },
];

export default function OpCancelSalePage() {
  const [, navigate] = useLocation();
  const search = useSearch();
  const params = new URLSearchParams(search);
  const routeParams = useParams<{ saleId: string }>();
  const saleId = routeParams.saleId ?? "";
  const fromPath = params.get("from");

  const [phase, setPhase] = useState<"loading" | "ready" | "missing" | "error">("loading");
  const [fatalError, setFatalError] = useState<string | null>(null);
  const [figures, setFigures] = useState<ManageFiguresResponse | null>(null);
  const [details, setDetails] = useState<SaleDetailsResponse | null>(null);
  const [prepayChoice, setPrepayChoice] = useState<PrepayChoice | null>(null);
  const [keepText, setKeepText] = useState("");
  /* C-04 تاريخ الإلغاء (تدقيق M4) — الافتراضي اليوم. */
  const [dateText, setDateText] = useState("");
  const [refund, setRefund] = useState<RefundChoice | null>(null);
  const [box, setBox] = useState<BoxKind>("cash");
  const requestId = useRef(globalThis.crypto?.randomUUID() ?? `cancel-${Math.random()}`);
  const [formResetToken, setFormResetToken] = useState(0);
  /* ت4 (أمر المالك 28/12/2026 — live-trial-round1): حماية النموذج من
   * الفقد الصامت عند التحديث/الإغلاق — dirty بلقطة بعد اكتمال التعبئة. */
  const dirty = useFormDirty([prepayChoice, keepText, dateText, refund, box, formResetToken], formResetToken);
  useBeforeUnloadGuard(dirty);

  const load = useCallback(async () => {
    try {
      const data = await fetchManageFiguresWithoutLists();
      setFigures(data);
      const activeBoxes = data.boxes.filter(row => row.status === "active");
      setBox(
        (data.lastBoxKind as BoxKind | null) ?? (activeBoxes[0]?.kind === "account" ? "account" : "cash"),
      );
      setDetails(await fetchSaleDetails(saleId));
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
  }, [saleId]);
  useEffect(() => {
    void load();
  }, [load]);

  const prepayments = details?.sale.prepaymentFils ?? 0;
  const keepFils = keepText.length === 0 ? null : parseJodInputToFils(keepText);
  const backTo = () =>
    fromPath !== null && (fromPath.startsWith("/manage/") || fromPath === "/")
      ? fromPath
      : `/manage/sale/${saleId}`;

  /* جسم الحفظ كما يُرسل حرفياً، أو null قبل اكتمال الاختيار: لا أثر ولا
   * إلغاء قبل أن يقرر المستخدم ما يحدث للدفعات (وللرد إن لزم). */
  const input = useCallback((): Record<string, unknown> | null => {
    let keptFils: number;
    if (prepayments <= 0) {
      keptFils = 0;
    } else {
      if (prepayChoice === null) return null;
      if (prepayChoice === "return_all") keptFils = 0;
      else if (prepayChoice === "keep_all") keptFils = prepayments;
      else {
        if (keepFils === null || keepFils < 0 || keepFils > prepayments) return null;
        keptFils = keepFils;
      }
    }
    const needsRefund = keptFils < prepayments;
    if (needsRefund && refund === null) return null;
    return {
      requestId: requestId.current,
      saleId,
      keptFils,
      ...(needsRefund && refund === "now" ? { refund: { mode: "now", box } } : {}),
      ...(needsRefund && refund === "later" ? { refund: { mode: "later" } } : {}),
      ...(dateText.length > 0 ? { effectiveOn: dateText } : {}),
    };
  }, [prepayments, prepayChoice, keepFils, refund, box, dateText, saleId, requestId]);

  const form = useManageForm({
    kind: "cancel-sale",
    /* الحالة الخاصة «انتهاء الجلسة» (البند 4): ما كُتب هنا يبقى في الذاكرة
     * ويُستعاد بعد الدخول مجدداً إن انتهت الجلسة وهو مكتوب. */
    draft: {
      key: "op/cancel-sale",
      values: [prepayChoice, keepText, dateText, refund, box],
      restore: values => {
        setPrepayChoice(values[0] as typeof prepayChoice);
        setKeepText(values[1] as typeof keepText);
        setDateText(values[2] as typeof dateText);
        setRefund(values[3] as typeof refund);
        setBox(values[4] as typeof box);
      },
    },
    input,
    send: body => cancelSale(body as never),
    /* أمر «تم الحفظ» (ت2): إلغاء الطلب نهائي — «تم الحفظ» بلا تراجع. */
    onSaved: () => {
      announceSave({ text: "saved", target: backTo() });
      navigate(backTo());
    },
  });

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
          <Button action="secondary" block onClick={() => navigate(backTo())}>
            {t("a.back")}
          </Button>
        </div>
      </div>
    );
  }

  const twoBoxes = (figures?.boxes.filter(row => row.status === "active").length ?? 0) > 1;
  const keptForView =
    prepayChoice === "return_all" ? 0 : prepayChoice === "keep_all" ? prepayments : (keepFils ?? 0);
  /* سؤال الرد يظهر إذا كان المرجَّع أقل من الدفعات (مقارنة قرار عرض). */
  const refundVisible = prepayments > 0 && prepayChoice !== null && keptForView < prepayments;

  return (
    <ManageFormFrame
      {...form.frame}
      title={t("op.cancel_sale")}
      mainLabel={t("op.cancel_sale")}
      mainDisabled={!form.complete}
      final
      dirty={dirty}
      onBack={() => navigate(backTo())}
      testId="manage-cancel"
    >
      {/* 1. الجملة. */}
      <p className="micro-manage-card__line" data-testid="manage-cancel-sentence">
        {t("d.cancel_sale")}
      </p>

      {/* 2. ماذا يحدث للدفعات؟ — ثلاثة أجوبة ولا شيء مُختار مسبقاً. */}
      {prepayments > 0 ? (
        <>
          <div className="micro-manage-choice" role="group" data-testid="manage-cancel-prepay">
            <p className="micro-manage-field__label">{t("f.cancel_prepay_question")}</p>
            {PREPAY_CHOICES.map(choice => (
              <label
                className="micro-manage-choice__option"
                key={choice.value}
                data-testid={`manage-cancel-prepay-${choice.value.replace("_", "-")}`}
              >
                <input
                  type="radio"
                  name="cancel-prepay"
                  checked={prepayChoice === choice.value}
                  onChange={() => {
                    setPrepayChoice(choice.value);
                    setRefund(null);
                  }}
                />
                <span>{t(choice.label)}</span>
              </label>
            ))}
          </div>
          {prepayChoice === "keep_part" ? (
            <AmountField
              label={t("f.keep_amount")}
              value={keepText}
              error={form.fieldError("amount")}
              testId="manage-cancel-keep"
              onTextChange={setKeepText}
            />
          ) : null}
        </>
      ) : null}

      {/* 4. C-04 تاريخ الإلغاء (تدقيق M4 — الافتراضي اليوم، بلا مستقبل). */}
      <DateLine value={dateText} onChange={setDateText} max={todayInAmman()} testId="manage-cancel-date" />

      {/* 3. سؤال الرد إذا كان المرجَّع أقل من الدفعات. */}
      {refundVisible ? (
        <>
          <div className="micro-manage-choice" role="group" data-testid="manage-cancel-refund">
            <label className="micro-manage-choice__option">
              <input
                type="radio"
                name="cancel-refund"
                checked={refund === "now"}
                onChange={() => setRefund("now")}
              />
              <span>{t("f.refund_now")}</span>
            </label>
            <label className="micro-manage-choice__option">
              <input
                type="radio"
                name="cancel-refund"
                checked={refund === "later"}
                onChange={() => setRefund("later")}
              />
              <span>{t("f.refund_later")}</span>
            </label>
          </div>
          {refund === "now" && twoBoxes ? (
            <BoxPicker value={box} onChange={setBox} testId="manage-cancel-box" />
          ) : null}
        </>
      ) : null}
    </ManageFormFrame>
  );
}
