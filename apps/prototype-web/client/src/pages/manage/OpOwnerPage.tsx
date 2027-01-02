/**
 * M5.8 (UX P-65 «إيداع أو سحب شخصي» + §5 Q10–Q13): فلوس المالك داخلة أو
 * طالعة وما بتأثر على الربح — ورقة عمق كاملة: مفتاح إيداع/سحب + C-01 +
 * C-02 + المصدر/النوع (مال شخصي أو مستدان باسم / سحب شخصي أو سلفة باسم)
 * + C-04.
 *
 * أوضاع القفل:
 *  - مطابقة (P-52 ?recon=1&mode=...): النوع والمفتاح مقفولان حسب السؤال
 *    (سحب شخصي / سلفة لشخص / إيداع شخصي / مبلغ مستدان) والتاريخ مقفول
 *    على اليوم والمبلغ |Δ| (G-21).
 *  - تصحيح (?correct=): الحقول معبّأة من الحركة الأصلية (OP-CORRECT).
 * حقل «ملاحظة» غير موجود عمدًا: عقد §5 لعمليات المالك مغلق بلا ملاحظة.
 *
 * أمر أساس القالب 2/1/2027 (البند 6 و8): النموذج على القالب المشترك —
 * سطر «ماذا سيتغير» فوق الزر بجسم الحفظ نفسه، وحقيقة الشبكة من
 * useManageSave، وسؤال واحد «ماذا حدث؟» أعلى الصفحة (ف23)، وبعد الحفظ
 * «الرصيد الجديد».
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
import { useManageForm } from "@/components/manage/useManageForm";
import { restoreWith } from "@/components/manage/useManageFormDraft";
import {
  CorrectionRefusedView,
  blockingOperationsOf,
  type BlockingOperation,
} from "@/components/manage/CorrectionRefusedView";
import { t } from "@/application/manage/strings";
import { boxesAfterDetail, jodInputText, parseJodInputToFils } from "@/application/manage/presentation";
import { announceSave } from "@/application/manage";
import { todayInAmman } from "@/application/time";
import {
  correctOperation,
  fetchManageFiguresWithoutLists,
  fetchNameSuggestions,
  fetchOperationDetails,
  isNetworkFailure,
  ownerDeposit,
  ownerWithdrawal,
  type ManageEffect,
  type ManageFiguresResponse,
  type OperationVersion,
} from "@/application/manage/api";

type Side = "deposit" | "withdraw";
/** مصدر الإيداع/نوع السحب: شخصي أو باسم (مستدان/سلفة). */
type KindChoice = "personal" | "named";

/** نتيجة الحفظ كما يسلّمها الإرسال للنموذج (قبل أي انتقال). */
type OwnerSaveResult = { kind: "correct"; operationId: string } | { kind: "saved"; operationId: string };

export default function OpOwnerPage() {
  const [, navigate] = useLocation();
  const search = useSearch();
  const params = new URLSearchParams(search);
  const today = todayInAmman();
  const reconMode = params.get("recon") === "1";
  const correctId = params.get("correct");
  const modeParam = params.get("mode");
  const reconBox = params.get("box") === "account" ? "account" : "cash";
  const reconAmountText = (params.get("amount") ?? "").replace(/[^\d.,]/g, "");
  const fromPath = params.get("from");

  /* قفل السؤال (r.less.withdraw=سحب شخصي، r.less.lend=سلفة،
   * r.more.deposit=إيداع شخصي، r.more.borrow=مستدان). */
  const lock =
    modeParam === "withdraw" ||
    modeParam === "withdraw_loan" ||
    modeParam === "deposit" ||
    modeParam === "deposit_borrowed"
      ? modeParam
      : null;
  const lockedSide: Side | null =
    lock === "withdraw" || lock === "withdraw_loan"
      ? "withdraw"
      : lock === "deposit" || lock === "deposit_borrowed"
        ? "deposit"
        : null;
  const lockedKind: KindChoice | null =
    lock === "withdraw" || lock === "deposit"
      ? "personal"
      : lock === "withdraw_loan" || lock === "deposit_borrowed"
        ? "named"
        : null;

  const [phase, setPhase] = useState<"loading" | "ready" | "missing" | "error">("loading");
  const [fatalError, setFatalError] = useState<string | null>(null);
  const [figures, setFigures] = useState<ManageFiguresResponse | null>(null);
  const [correctOriginal, setCorrectOriginal] = useState<OperationVersion | null>(null);
  const [side, setSide] = useState<Side>(lockedSide ?? "deposit");
  const [kind, setKind] = useState<KindChoice>(lockedKind ?? "personal");
  const [amountText, setAmountText] = useState(reconMode ? reconAmountText : "");
  const [box, setBox] = useState<BoxKind>(reconBox);
  const [name, setName] = useState("");
  /* C-05/R-14 (تدقيق H2): أسماء الأشخاص السابقة — قراءة واحدة. */
  const [nameSuggestions, setNameSuggestions] = useState<string[]>([]);
  const [nameError, setNameError] = useState<string | null>(null);
  const [dateText, setDateText] = useState("");
  /* P-65 بند 6 (تدقيق M3): «إظهار المزيد» ← «ملاحظة». */
  const [note, setNote] = useState("");
  const [amountError, setAmountError] = useState<string | null>(null);
  /* #30 (المرحلة 2-ج): رفض التعديل المكسور للتوازن — P-80 بقائمة الحركات. */
  const [refused, setRefused] = useState<BlockingOperation[] | null>(null);
  const requestId = useRef(globalThis.crypto?.randomUUID() ?? `owner-${Math.random()}`);
  const rawEffectRef = useRef<ManageEffect | null>(null);
  const [formResetToken, setFormResetToken] = useState(0);
  /* ت4 (أمر المالك 28/12/2026 — live-trial-round1): حماية النموذج من
   * الفقد الصامت عند التحديث/الإغلاق — dirty بلقطة بعد اكتمال التعبئة
   * (formResetToken يرتفع عندها فالقيم المعبأة تلقائياً ليست إدخالاً). */
  const dirty = useFormDirty(
    [side, kind, amountText, box, name, dateText, note, formResetToken],
    formResetToken,
  );
  useBeforeUnloadGuard(dirty);

  const load = useCallback(async () => {
    try {
      const data = await fetchManageFiguresWithoutLists();
      /* C-05 (تدقيق H2): الأسماء السابقة بلا أثر أعمال — الفشل الصامت. */
      fetchNameSuggestions()
        .then(response => setNameSuggestions(response.names))
        .catch(() => undefined);
      setFigures(data);
      if (!reconMode && correctId === null) {
        /* #10 (المرحلة 2-أ): بلا أي قيمة من lastBoxKind في وضع التعديل —
         * الصندوق يأتي من inputs الحركة نفسها أدناه. */
        const activeBoxes = data.boxes.filter(box => box.status === "active");
        setBox(
          (data.lastBoxKind as BoxKind | null) ?? (activeBoxes[0]?.kind === "account" ? "account" : "cash"),
        );
      }
      if (correctId !== null) {
        const details = await fetchOperationDetails(correctId);
        setCorrectOriginal(details);
        const sideOfEdit = details.kind === "OP-OWNER-WITHDRAWAL" ? "withdraw" : "deposit";
        setSide(sideOfEdit);
        /* #37/#10 (المرحلة 2-أ): كل حقل من inputs المحفوظة وحدها — النوع
         * (شخصي/مسمّى) والاسم والمبلغ والصندوق والتاريخ والملاحظة. */
        const inputs = details.inputs;
        if (inputs !== null) {
          const sourceOrType = (sideOfEdit === "deposit" ? inputs.source : inputs.type) as
            { type?: unknown; name?: unknown } | undefined;
          setKind(
            sourceOrType?.type === "borrowed" || sourceOrType?.type === "loan_given" ? "named" : "personal",
          );
          if (typeof sourceOrType?.name === "string" && sourceOrType.name.length > 0) {
            setName(sourceOrType.name);
          } else if (details.name !== null) {
            setName(details.name);
          }
          if (typeof inputs.amountFils === "number" && inputs.amountFils > 0) {
            setAmountText(jodInputText(inputs.amountFils));
          } else if (details.amountText !== null) {
            setAmountText(details.amountText.replace(` ${t("l.currency")}`, ""));
          }
          if (inputs.box === "cash" || inputs.box === "account") {
            setBox(inputs.box);
          }
          if (typeof inputs.effectiveOn === "string" && inputs.effectiveOn.length > 0) {
            setDateText(inputs.effectiveOn);
          } else {
            setDateText(details.effectiveOn);
          }
          if (typeof inputs.note === "string" && inputs.note.length > 0) {
            setNote(inputs.note);
          }
        } else {
          setKind(details.variant !== null && details.variant !== "personal" ? "named" : "personal");
          if (details.name !== null) setName(details.name);
          if (details.amountText !== null)
            setAmountText(details.amountText.replace(` ${t("l.currency")}`, ""));
          setDateText(details.effectiveOn);
        }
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
  }, [correctId, reconMode]);
  useEffect(() => {
    void load();
  }, [load]);

  const earlyAmountFils = amountText.length === 0 ? null : parseJodInputToFils(amountText);
  const earlyBackTo =
    fromPath !== null && (fromPath.startsWith("/manage/") || fromPath === "/")
      ? fromPath
      : "/manage/activity";
  const reconBackTo =
    fromPath !== null && fromPath.startsWith("/manage/reconcile") ? fromPath : "/manage/reconcile";
  /* أمر أساس القالب (البند 6): جسم الحفظ كما يُرسل حرفياً — بنّاء واحد
   * يستعمله الإرسال وطلب الأثر (إيداع/سحب/تصحيح). null ما دام المبلغ أو
   * الاسم الإلزامي (للمستدان والسلفة) ناقصاً — ف23: الاسم قبل الحفظ. */
  const buildBody = useCallback((): Record<string, unknown> | null => {
    if (earlyAmountFils === null || earlyAmountFils <= 0) return null;
    if (kind === "named" && name.trim().length === 0) return null;
    const sourceOrType =
      side === "deposit"
        ? { source: kind === "named" ? { type: "borrowed", name: name.trim() } : { type: "personal" } }
        : { type: kind === "named" ? { type: "loan_given", name: name.trim() } : { type: "personal" } };
    if (correctId !== null && correctOriginal !== null) {
      return {
        requestId: requestId.current,
        operationId: correctId,
        inputs: {
          amountFils: earlyAmountFils,
          box,
          ...sourceOrType,
          ...(dateText.length > 0 ? { effectiveOn: dateText } : {}),
          /* #29 (المرحلة 2-ج): الملاحظة تُرسل في جسم التصحيح كما في الإنشاء. */
          ...(note.trim().length > 0 ? { note: note.trim() } : {}),
        },
      };
    }
    return {
      requestId: requestId.current,
      amountFils: earlyAmountFils,
      box,
      ...sourceOrType,
      ...(dateText.length > 0 ? { effectiveOn: dateText } : {}),
      ...(note.trim().length > 0 ? { note: note.trim() } : {}),
    };
  }, [earlyAmountFils, kind, name, side, correctId, correctOriginal, box, dateText, note, requestId]);
  const input = useCallback((): Record<string, unknown> | null => buildBody(), [buildBody]);
  const send = useCallback(
    async (body: Record<string, unknown>): Promise<OwnerSaveResult> => {
      if (correctId !== null && correctOriginal !== null) {
        const outcome = await correctOperation(body as never);
        return { kind: "correct", operationId: outcome.result.operationId };
      }
      const api = side === "deposit" ? ownerDeposit : ownerWithdrawal;
      const outcome = await api(body as never);
      return { kind: "saved", operationId: outcome.result.operationId };
    },
    [correctId, correctOriginal, side],
  );
  const form = useManageForm<OwnerSaveResult>({
    kind: correctId !== null ? "correct" : side === "deposit" ? "owner-deposit" : "owner-withdrawal",
    /* «انتهاء الجلسة» (البند 4): ما كُتب هنا يُستعاد بعد الدخول مجدداً. */
    draft: {
      key: "op/owner",
      values: [side, kind, amountText, box, name, dateText, note],
      restore: restoreWith([setSide, setKind, setAmountText, setBox, setName, setDateText, setNote]),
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
      /* أمر «تم الحفظ» مع «تراجع» (ت2): «تم الحفظ» مع «تراجع»؛ وف23: معها
       * «الرصيد الجديد». */
      announceSave({
        text: "saved",
        undo: { type: "operations", operationIds: [result.operationId] },
        target,
        silent: reconMode,
        detail: boxesAfterDetail(rawEffectRef.current) ?? undefined,
      });
      navigate(target);
    },
  });
  rawEffectRef.current = form.rawEffect;
  /* #30 (المرحلة 2-ج): رفض تعديل مكسور للتوازن — P-80 بقائمة الحركات. */
  useEffect(() => {
    if (form.saveState.status !== "refused") return;
    const blocked = blockingOperationsOf(form.saveState.error);
    if (blocked !== null) setRefused(blocked);
  }, [form.saveState.status, form.saveState.error]);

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
  const amountFils = earlyAmountFils;
  const backTo = earlyBackTo;

  /** الحفظ: فحص الحقول الإلزامية بجانب خانتها، ثم إرسال واحد بالقالب. */
  function onSave(): void {
    if (amountFils === null || amountFils <= 0) {
      setAmountError(t("E-AMOUNT"));
      return;
    }
    /* ف23: الاسم يُطلب قبل الحفظ لا بعده. */
    if (kind === "named" && name.trim().length === 0) {
      setNameError(t("E-NAME-REQUIRED"));
      return;
    }
    setAmountError(null);
    setNameError(null);
    void form.submit();
  }

  /* #30 (المرحلة 2-ج) — P-80 رفض التعديل (المكوّن المشترك). */
  if (refused !== null) {
    return (
      <CorrectionRefusedView
        title={t("op.owner")}
        operations={refused}
        testId="manage-owner"
        onOk={() => setRefused(null)}
        onOpenOperation={id => navigate(`/manage/activity/${id}`)}
      />
    );
  }

  /* أمر أساس القالب (البند 6): النموذج على القالب المشترك — سؤال «ماذا
   * حدث؟» (ف23) والخيارات الأربعة تحته، و«الملاحظة» حقل نادر تحت «إظهار المزيد». */
  const serverNameError = form.fieldError("name");
  const noteField = (
    <div className="micro-manage-field">
      <label className="micro-manage-field__label" htmlFor="manage-owner-note">
        {t("f.note")}
      </label>
      <input
        id="manage-owner-note"
        data-testid="manage-owner-note"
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
      title={t("op.owner")}
      question={t(correctId !== null ? "q.correct" : "q.owner")}
      mainLabel={t("a.save")}
      onMain={onSave}
      more={noteField}
      moreTestId="manage-owner-more"
      /* ف23 (مرجع الرحلات): الفرق بين السحب والمصروف مذكور في السحب الشخصي
       * وحده — جملة من الكتالوج، لا رقم يحسبه العميل. */
      notice={
        correctId === null && side === "withdraw" && kind === "personal" ? (
          <p className="micro-manage-card__line micro-manage-card__line--secondary">
            {t("l.withdraw_no_profit")}
          </p>
        ) : undefined
      }
      dirty={dirty}
      onBack={() => navigate(reconMode ? reconBackTo : backTo)}
      testId="manage-owner-form"
    >
      {/* 1. المفتاح إيداع/سحب — مقفول حسب سؤال المطابقة. */}
      {lockedSide === null && correctId === null ? (
        <div className="micro-manage-choice" role="group" data-testid="manage-owner-side">
          <label className="micro-manage-choice__option">
            <input
              type="radio"
              name="owner-side"
              checked={side === "deposit"}
              onChange={() => {
                setSide("deposit");
                setKind("personal");
              }}
            />
            <span>{t("op.deposit")}</span>
          </label>
          <label className="micro-manage-choice__option">
            <input
              type="radio"
              name="owner-side"
              checked={side === "withdraw"}
              onChange={() => {
                setSide("withdraw");
                setKind("personal");
              }}
            />
            <span>{t("op.withdraw")}</span>
          </label>
        </div>
      ) : null}

      {/* 2. المبلغ (C-01). */}
      <AmountField
        label={t("f.amount")}
        value={amountText}
        autoFocus
        error={amountError ?? form.fieldError("amount")}
        testId="manage-owner-amount"
        onTextChange={text => {
          setAmountText(text);
          setAmountError(null);
        }}
      />

      {/* 3. C-02 الصندوق — مقفول على صندوق الفرق ومخفي في وضع المطابقة (G-21). */}
      {twoBoxes && !reconMode ? <BoxPicker value={box} onChange={setBox} testId="manage-owner-box" /> : null}

      {/* 4. المصدر/النوع — مقفول حسب سؤال المطابقة. */}
      {lockedKind === null && correctId === null ? (
        <div className="micro-manage-choice" role="group" data-testid="manage-owner-kind">
          <label className="micro-manage-choice__option">
            <input
              type="radio"
              name="owner-kind"
              checked={kind === "personal"}
              onChange={() => setKind("personal")}
            />
            <span>{t(side === "deposit" ? "f.source_personal" : "f.withdraw_personal")}</span>
          </label>
          <label className="micro-manage-choice__option">
            <input
              type="radio"
              name="owner-kind"
              checked={kind === "named"}
              onChange={() => setKind("named")}
            />
            <span>{t(side === "deposit" ? "f.source_borrowed" : "f.withdraw_loan")}</span>
          </label>
        </div>
      ) : (
        <p className="micro-manage-card__line">
          {t(
            side === "deposit"
              ? kind === "personal"
                ? "f.source_personal"
                : "f.source_borrowed"
              : kind === "personal"
                ? "f.withdraw_personal"
                : "f.withdraw_loan",
          )}
        </p>
      )}
      {kind === "named" ? (
        <NameField
          label={t("f.name")}
          value={name}
          error={nameError ?? serverNameError}
          testId="manage-owner-name"
          onTextChange={text => {
            setName(text);
            setNameError(null);
          }}
          suggestions={nameSuggestions}
        />
      ) : null}

      {/* 5. C-04 التاريخ — مقفول على تاريخ المطابقة/الأصلي. */}
      {!reconMode ? (
        <DateLine value={dateText} onChange={setDateText} max={today} testId="manage-owner-date" />
      ) : null}
    </ManageFormFrame>
  );
}
