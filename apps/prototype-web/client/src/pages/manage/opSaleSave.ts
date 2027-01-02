/**
 * أمر أساس القالب 2/1/2027 (البند 6): أجسام حفظ نموذج البيع — بنّاء واحد
 * لكل طلب يستعمله الإرسال وطلب الأثر معاً، فلا يختلف الأثر عن المحفوظ:
 *  - تعديل الطلب ← جسم sale-fields كما هو؛
 *  - «حفظ وتم التسليم» ← فعل واحد بطلب واحد (س3)؛
 *  - «حفظ فقط»/الطلب المستقبلي ← سلسلة: إنشاء، ثم دفعة مقدمة، ثم تكلفة
 *    توصيل — كل طلب بمفتاح تكراره (R-25/T56)، وأثرها خطواتها نفسها.
 * دوال خالصة من صورة النموذج (لا React): الصفحة تمرّر صورتها، والإرسال
 * يعيد نتيجة واحدة يعلنها النموذج قبل الانتقال. لا حساب مالي هنا: كل مبلغ
 * كما كتبه المستخدم أو كنص الخادم.
 */
import { isDefiniteRefusal } from "@/application/manage";
import { manageErrorText, parseJodInputToFils } from "@/application/manage/presentation";
import {
  CHAIN_CREATED_SALE,
  addSaleDeliveryCost,
  createSale,
  manageErrorCode,
  recordPrepayment,
  saveDeliveredSale,
  updateSaleFields,
  type ManageEffectStep,
} from "@/application/manage/api";
import type { BoxKind } from "@/components/manage/opFormParts";

export type SaleMoneyChoice = "full" | "part" | "none";

/** نية الحفظ كما ضُغطت: تسليم أو حفظ فقط، وقرار الباقي من شاشة النقص. */
export interface SaleIntent {
  deliver: boolean;
  shortfall?: "write_off";
}

/** نتيجة سلسلة الحفظ كما يسلّمها الإرسال للنموذج (قبل أي انتقال). */
export type SaleSaveResult =
  | { kind: "edit" }
  | { kind: "delivered"; saleId: string; overpayKeptText: string | null }
  | { kind: "created"; saleId: string; requestIds: string[] }
  | { kind: "incomplete" };

/** صورة النموذج التي تُبنى منها الأجسام — كل ما يرسله الطلب، بلا شيء آخر. */
export interface SaleSaveState {
  mode: "new" | "edit" | "recon";
  editSaleId: string | null;
  /** بنود الإرسال كما تُرسل، أو null عند مدخل فاسد. */
  apiLines: Array<Record<string, unknown>> | null;
  plannedDate: string;
  isFuture: boolean;
  hasPrice: boolean;
  effectivePriceFils: number | null;
  customerName: string;
  titleInput: string;
  registeredText: string;
  noteText: string;
  /** بعد التسليم: البنود والسعر والتاريخ للقراءة فقط (E-LINES-LOCKED). */
  editLocked: boolean;
  moneyChoice: SaleMoneyChoice;
  partText: string;
  box: BoxKind;
  paymentDate: string;
  trackTouched: boolean;
  trackToggle: boolean;
  deliveryText: string;
  /** مصدر تكلفة التوصيل كما حُلّ في النموذج (نقد/حساب/مال شخصي). */
  deliverySource: "cash" | "account" | "personal";
  /** مفاتيح التكرار الثابتة لمحاولة الحفظ هذه (R-25). */
  requestIds: { sale: string; money: string; delivery: string };
}

const COMMON = (s: SaleSaveState) => ({
  ...(s.customerName.trim().length === 0 ? {} : { customerName: s.customerName.trim() }),
  ...(s.titleInput.trim().length === 0 ? {} : { title: s.titleInput.trim() }),
  ...(s.registeredText.length > 0 ? { registeredOn: s.registeredText } : {}),
  ...(s.noteText.trim().length > 0 ? { note: s.noteText.trim() } : {}),
});

/** تعديل الطلب (R-17): الحقول المتاحة حسب الحالة — جسم sale-fields حرفياً. */
export function saleEditBody(s: SaleSaveState): Record<string, unknown> | null {
  if (s.apiLines === null || s.editSaleId === null) return null;
  return {
    saleId: s.editSaleId,
    customerName: s.customerName.trim().length === 0 ? null : s.customerName.trim(),
    /* ق2: العنوان دائم الإرسال في التعديل — والفراغ يمسحه (R-17). */
    title: s.titleInput.trim().length === 0 ? null : s.titleInput.trim(),
    ...(s.registeredText.length === 0 ? {} : { registeredOn: s.registeredText }),
    note: s.noteText.trim().length === 0 ? null : s.noteText.trim(),
    ...(s.editLocked
      ? {}
      : {
          plannedDeliveryOn: s.plannedDate,
          ...(s.hasPrice ? { finalPriceFils: s.effectivePriceFils ?? undefined } : { finalPriceFils: null }),
          lines: s.apiLines,
        }),
  };
}

/** «حفظ وتم التسليم»: فعل سيرفر واحد — إنشاء وتسليم وقبض فوري وتوصيل. */
export function saleDeliverBody(
  s: SaleSaveState,
  shortfall: "write_off" | undefined = undefined,
): Record<string, unknown> | null {
  if (s.apiLines === null || s.apiLines.length === 0) return null;
  const partFilsNow = s.moneyChoice === "part" ? parseJodInputToFils(s.partText) : null;
  /* «جزء» بلا مبلغ صالح: حقل إلزامي ناقص — لا جسم ولا أثر. */
  if (s.moneyChoice === "part" && partFilsNow === null) return null;
  const collectFils =
    s.moneyChoice === "full" ? s.effectivePriceFils : s.moneyChoice === "part" ? partFilsNow : null;
  const deliveryFilsNow = s.deliveryText.length > 0 ? parseJodInputToFils(s.deliveryText) : null;
  return {
    requestId: s.requestIds.sale,
    lines: s.apiLines,
    plannedDeliveryOn: s.plannedDate,
    ...(s.hasPrice ? { finalPriceFils: s.effectivePriceFils ?? undefined } : {}),
    ...COMMON(s),
    /* ق3 (27/12/2026): «حفظ وتم التسليم» يرسل tracked: false ما لم يختر
     * المستخدم غير ذلك — البيع الفوري المسلَّم لا يدخل «الطلبات». */
    ...(s.trackTouched ? { tracked: s.trackToggle } : { tracked: false }),
    ...(collectFils !== null && collectFils > 0
      ? {
          collection: {
            amountFils: collectFils,
            box: s.box,
            ...(shortfall === undefined ? {} : { shortfall }),
          },
        }
      : {}),
    ...(deliveryFilsNow !== null && deliveryFilsNow > 0
      ? { deliveryCost: { amountFils: deliveryFilsNow, source: s.deliverySource } }
      : {}),
  };
}

/** أول خطوة في «حفظ فقط»: إنشاء الطلب (OP-SALE-CREATE) — لا مال بعده. */
export function saleCreateBody(s: SaleSaveState): Record<string, unknown> | null {
  if (s.apiLines === null || s.apiLines.length === 0) return null;
  return {
    requestId: s.requestIds.sale,
    lines: s.apiLines,
    plannedDeliveryOn: s.plannedDate,
    ...(s.hasPrice ? { finalPriceFils: s.effectivePriceFils ?? undefined } : {}),
    ...COMMON(s),
    /* #28 (المرحلة 2-أ): tracked يُرسل إذا لمس المستخدم المفتاح لا بمجرد
     * فتح اللوحة. */
    ...(s.trackTouched ? { tracked: s.trackToggle } : {}),
  };
}

/** هل ستُرسل خطوة المال (دفعة مقدمة) في سلسلة «حفظ فقط»؟ */
export function salePrepaymentDue(s: SaleSaveState): boolean {
  if (s.moneyChoice === "none") return false;
  const fils = s.moneyChoice === "full" ? s.effectivePriceFils : parseJodInputToFils(s.partText);
  return s.moneyChoice === "full" ? s.hasPrice && fils !== null && fils > 0 : fils !== null && fils > 0;
}

/** هل ستُرسل خطوة تكلفة التوصيل في السلسلة؟ */
export function saleDeliveryCostDue(s: SaleSaveState): boolean {
  if (s.deliveryText.length === 0) return false;
  const fils = parseJodInputToFils(s.deliveryText);
  return fils !== null && fils > 0;
}

/** خطوة الدفعة المقدمة (OP-PREPAYMENT) — saleId محدد أو «$created» في الأثر. */
export function salePrepaymentStep(s: SaleSaveState, saleId: string): Record<string, unknown> {
  const partFils = s.moneyChoice === "part" ? parseJodInputToFils(s.partText) : null;
  return {
    requestId: s.requestIds.money,
    saleId,
    amountFils: s.moneyChoice === "full" ? s.effectivePriceFils : partFils,
    box: s.box,
    ...(s.isFuture && s.paymentDate.length > 0 ? { effectiveOn: s.paymentDate } : {}),
  };
}

/** خطوة تكلفة التوصيل (OP-SALE-DELIVERY-COST). */
export function saleDeliveryCostStep(s: SaleSaveState, saleId: string): Record<string, unknown> {
  return {
    requestId: s.requestIds.delivery,
    saleId,
    amountFils: parseJodInputToFils(s.deliveryText),
    source: s.deliverySource,
  };
}

/** أثر «حفظ فقط»: الخطوات نفسها التي سترسلها السلسلة بالترتيب نفسه،
 *  و«$created» يعود بالطلب الذي تنشئه الخطوة الأولى. */
export function saleChainSteps(s: SaleSaveState): ManageEffectStep[] | null {
  const body = saleCreateBody(s);
  if (body === null) return null;
  const steps: ManageEffectStep[] = [{ kind: "sale-create", body }];
  if (salePrepaymentDue(s))
    steps.push({ kind: "prepayment", body: salePrepaymentStep(s, CHAIN_CREATED_SALE) });
  if (saleDeliveryCostDue(s)) {
    steps.push({ kind: "sale-delivery-cost", body: saleDeliveryCostStep(s, CHAIN_CREATED_SALE) });
  }
  return steps;
}

/**
 * الإرسال: سلسلة الطلبات الحقيقية كلٌ بمفتاح تكراره. الخطأ قبل الإنشاء يُرمى
 * للقالب (حقيقة الشبكة)؛ وفشل خطوة بعد الإنشاء (#46) يُخبر الصفحة لتنقل
 * لصفحة الطلب المحفوظ بالنص المعتمد ويعيد «غير مكتمل» لا خطأ.
 */
export async function runSaleSave(
  s: SaleSaveState,
  intent: SaleIntent,
  hooks: { onIncomplete: (saleId: string, step: "prepayment" | "delivery-cost", reason: string) => void },
): Promise<SaleSaveResult> {
  if (s.mode === "edit") {
    const body = saleEditBody(s);
    if (body === null) throw new Error("E-NO-LINES");
    await updateSaleFields(body as never);
    return { kind: "edit" };
  }
  if (intent.deliver) {
    const body = saleDeliverBody(s, intent.shortfall);
    if (body === null) throw new Error("E-NO-LINES");
    const outcome = await saveDeliveredSale(body as never);
    /* P-72: زيادة محصَّلة على متبقي الطلب — من نتيجة الفعل (الرفيق مسطَّح). */
    if (outcome.result.messages?.includes("S-OVERPAY-KEPT") === true) {
      return {
        kind: "delivered",
        saleId: outcome.result.saleId,
        overpayKeptText: outcome.result.overpayKeptText ?? "",
      };
    }
    return { kind: "delivered", saleId: outcome.result.saleId, overpayKeptText: null };
  }
  const body = saleCreateBody(s);
  if (body === null) throw new Error("E-NO-LINES");
  const created = await createSale(body as never);
  const saleId = String(created.result.data?.saleId ?? "");
  if (saleId.length === 0) throw new Error("no sale id");
  /* أمر «تم الحفظ» مع «تراجع» (ت3): معرّفات طلبات هذا الحفظ — تُرسل مع
   * «تراجع» فيطابقها السيرفر مع حجوزات manage_v2_idempotency. */
  const saveRequestIds: string[] = [s.requestIds.sale];
  /* #46: الخطوة الجارية بعد الإنشاء — تُضبط قبل كل طلب لاحق. */
  let stepAfterCreation: "prepayment" | "delivery-cost" | null = null;
  try {
    if (salePrepaymentDue(s)) {
      stepAfterCreation = "prepayment";
      await recordPrepayment(salePrepaymentStep(s, saleId) as never);
      saveRequestIds.push(s.requestIds.money);
    }
    stepAfterCreation = null;
    if (saleDeliveryCostDue(s)) {
      stepAfterCreation = "delivery-cost";
      await addSaleDeliveryCost(saleDeliveryCostStep(s, saleId) as never);
      saveRequestIds.push(s.requestIds.delivery);
    }
    stepAfterCreation = null;
  } catch (error) {
    /* س4: رفض الاسم قراره بعد كل الكتابات → الحقل والرسالة عنده (القالب). */
    if (manageErrorCode(error) === "E-NAME-REQUIRED-FOR-DEBT") throw error;
    if (stepAfterCreation !== null) {
      /* مراجعة الـDiff (البند 2): نتيجة الخطوة مجهولة (ضاع الرد أو مهلة) فلا
       * يُقال إنها لم تُحفظ ولا يُترك الطلب ليُعاد بمفتاح جديد — يُرمى الخطأ
       * للقالب: «لم نتأكد بعد» و«تحقّق الآن» يعيد السلسلة بالرقم نفسه فلا
       * تُحفظ الخطوة مرتين. أما الرفض المؤكد فلم يُحفظ به شيء، ويُكمَّل من
       * صفحة الطلب بالنص المعتمد (#46). */
      if (!isDefiniteRefusal(error)) throw error;
      hooks.onIncomplete(saleId, stepAfterCreation, manageErrorText(error));
      return { kind: "incomplete" };
    }
    throw error;
  }
  return { kind: "created", saleId, requestIds: saveRequestIds };
}
