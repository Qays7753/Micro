/**
 * M5.3 (UX P-23 «المنتج (إضافة/تعديل)» + P-24 «تأكيد الأرشفة»): ورقة عمق
 * كاملة — الاسم (إجباري)، الوحدة (اختياري)، سعر البيع للوحدة (C-01،
 * إجباري)، والمكوّنات (صف «المكوّن» + «التكلفة» C-01، الصف الناقص يُشال
 * عند الحفظ) مع «تكلفة الوحدة» تتحدث مع الكتابة (§8.2) — رقم خادمي حصراً
 * (تدقيق ما بعد التنفيذ R-23 V1: قراءة product-draft بجسم؛ لا Σ في
 * الواجهة إطلاقاً — IMPACT §279).
 *
 * R-17: حفظ المنتج تحديث مباشر بلا عملية ولا قيد — ما يغيّر ولا طلب سابق
 * (INV-7). الأرشفة (P-24): بطاقة تأكيد داخل الورقة (نافذة غير معلنة
 * الحوارية — بلا دور حواري)؛ إلغاء الأرشفة فوري.
 *
 * م3 (أمر «المكونات المحفوظة» 31/12/2026): «اختر من مكوناتي» بجانب «أضف
 * مكوّن» — الاختيار يضيف صفاً مربوطاً باسم المكوّن وتكلفة الواحد وحقل
 * «العدد» (الافتراضي 1، كسور حتى 3 منازل، أرقام عربية-هندية تُطبَّع)
 * وتكلفة الصف — كلها أرقام خادمية من قراءة product-draft (لا حساب في
 * الواجهة). عند الحفظ يرسل العميل معرّف المكوّن والعدد فقط — التكلفة يقرأها
 * الخادم بنفسه. الصف الحر يبقى كما هو وعليه «احفظه في مكوناتي»: ينشئ
 * المكوّن المحفوظ ويربط الصف بعدد 1، وإن وُجد الاسم نفسه ربطه بالموجود
 * ولا ينشئ ثانياً. والمكوّن نفسه مرتين في المنتج يزيد العدد في الصف
 * الموجود.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useParams, useSearch } from "wouter";
import { Trash2 } from "lucide-react";
import { Button, Notice } from "@/components/primitives";
import { AmountField } from "@/components/manage/AmountField";
import { t } from "@/application/manage/strings";
import { normalizeAsciiNumericInput } from "@/application/input";
import { useBeforeUnloadGuard } from "@/components/forms/useBeforeUnloadGuard";
import { useFormDirty } from "@/components/forms/useFormDirty";
import { jodInputText, manageErrorText, parseJodInputToFils } from "@/application/manage/presentation";
import {
  archiveManageProduct,
  fetchManageProducts,
  fetchProductDraft,
  fetchSavedComponents,
  findOrCreateSavedComponent,
  saveManageProduct,
  type ProductItem,
  type SavedComponentItem,
} from "@/application/manage/api";

interface ComponentDraft {
  name: string;
  costText: string;
  /** م3: الصف مربط بمكوّن محفوظ — العدد نص (الافتراضي «1»). */
  savedComponentId?: string;
  quantityText?: string;
  /* ت1 (تصحيحات مراجعة PR 501): علامة الاختيار الحديث — صف اختاره
   * المستخدم في هذه الجلسة (حذف ثم اختيار من جديد قبل الحفظ)؛ ترسل مع
   * المسودة والحفظ فيسعّرهما الخادم بسعر المكوّن الحالي. منطقية بلا مبلغ. */
  newlyChosen?: boolean;
}

interface ProductDraft {
  productId: string | null;
  name: string;
  unitLabel: string;
  priceText: string;
  components: ComponentDraft[];
  nameError: string | null;
  priceError: string | null;
}

const emptyDraft = (): ProductDraft => ({
  productId: null,
  name: "",
  unitLabel: "",
  priceText: "",
  components: [],
  nameError: null,
  priceError: null,
});

/** مق2 (أمر المالك 27/12/2026 — «حفظ البند النصي كمنتج»): تعبئة الإنشاء
 * من «احفظه كمنتج» في تفاصيل الطلب — الاسم وسعر الوحدة بالفلس من
 * الرابط (قراءة عرض عند الفتح فقط ولا تدخل أي حالة محفوظة — عقد
 * EXE-016)؛ القيمة غير الصحيحة تُهمل فيبقى الحقل فارغاً، والمستخدم
 * يراجع ثم يحفظ — لا إنشاء تلقائي (R-17 عند الحفظ وحده). */
function prefilledDraft(search: string): ProductDraft {
  const params = new URLSearchParams(search);
  const name = params.get("name") ?? "";
  const priceParam = params.get("unitPrice");
  const priceFils = priceParam !== null && /^\d+$/.test(priceParam) ? Number(priceParam) : null;
  return {
    ...emptyDraft(),
    name,
    priceText: priceFils !== null && Number.isSafeInteger(priceFils) ? jodInputText(priceFils) : "",
  };
}

/** م3: نص العدد من المِلّي — «3000» → «3»، «1500» → «1.5»، «333» → «0.333». */
function quantityTextOf(quantityMilli: number): string {
  return String(quantityMilli / 1000);
}

/** م3: العدد نصاً → مِلّي صحيح > 0 (نفس مقياس الفلس 1000 — القيم غير
 * الصحيحة أو الصفر/السالب تُرفض). */
function parseQuantityMilli(text: string): number | null {
  const parsed = parseJodInputToFils(text);
  return parsed !== null && parsed > 0 ? parsed : null;
}

/** الأرقام الحية للصف المربوط كما أجابت قراءة product-draft (خادمية حصراً). */
interface BoundRowFigures {
  name: string;
  unitCostFils: number;
  /* ت1: نص تكلفة الواحد من الخادم — المعروض في الصف من جوابه وحده. */
  unitCostText: string;
  rowCostText: string;
}

export default function ProductEditorPage() {
  const [, navigate] = useLocation();
  /* المرحلة 1 (ع2 — أمر 25/12/2026): الصفحة تُعرض من مسارين فقط — الحرفي
   * /manage/products/new (MicroRouter بلا :id فيصل params.id غير معرّف) ومسار
   * التعديل /manage/products/:id. كان الجديد يُعامَل كمنتج مفقود لأن الكشف
   * يقبل "new" وحده؛ غياب id في هاتين الصفحتين يعني حرفياً مسار الإنشاء. */
  const params = useParams<{ id?: string }>();
  const isNew = params.id === "new" || params.id === undefined;
  /* مق2 (27/12/2026): التعبئة من الرابط عند الإنشاء فقط — المسار الحرفي
   * /manage/products/new بلا معرفات ولا حالة محفوظة. */
  const search = useSearch();
  const [draft, setDraft] = useState<ProductDraft | null>(isNew ? prefilledDraft(search) : null);
  const [archived, setArchived] = useState(false);
  const [missing, setMissing] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [saving, setSaving] = useState(false);
  /* «تكلفة الوحدة» (§8.2): رقم الخادم حصراً — نص الحقل الجاهز (تحميل منتج
   * موجود: من قائمة المنتجات نفسها؛ وبعدها من قراءة product-draft). */
  const [unitCostText, setUnitCostText] = useState<string | null>(null);
  const [formResetToken, setFormResetToken] = useState(0);
  /* م3: قائمة «اختر من مكوناتي» (مفتوحة عند الطلب) وأرقام الصفوف المربوطة
   * من قراءة الخادم. */
  const [showPicker, setShowPicker] = useState(false);
  const [savedComponents, setSavedComponents] = useState<SavedComponentItem[] | null>(null);
  /* ت3 (تصحيحات مراجعة PR 501): فشل تحميل قائمة الاختيار — رسالة مع زر
   * إعادة محاولة، لا قائمة فارغة كاذبة؛ والعدّاد يعيد الطلب عند المحاولة. */
  const [pickerError, setPickerError] = useState<string | null>(null);
  const [pickerAttempt, setPickerAttempt] = useState(0);
  /* ت4 (تصحيحات مراجعة PR 501): «احفظه في مكوناتي» حين يوجد المكوّن بالاسم
   * نفسه بسعر مختلف — سؤال قبل الربط بخيارين (فارغ = لا سؤال معلقاً).
   * تصحيح المالك 31/12/2026 (أمر الجمع): البطاقة تحفظ رقم الصف، فإذا حُذف
   * صف قبله زاحت الصفوف وصار الرقم يشير إلى صف آخر — لذلك تُغلق عند حذف
   * أي صف، وعند تعديل اسم الصف المقصود أو تكلفته (تغيّر ما سُئل عنه). */
  const [existingChoice, setExistingChoice] = useState<{
    index: number;
    savedComponent: SavedComponentItem;
  } | null>(null);
  const [boundFigures, setBoundFigures] = useState<Record<string, BoundRowFigures>>({});
  /* ت4 (أمر المالك 28/12/2026 — live-trial-round1): حماية النموذج من
   * الفقد الصامت عند التحديث/الإغلاق — dirty بلقطة بعد اكتمال التعبئة
   * (formResetToken يرتفع عندها فالقيم المعبأة تلقائياً ليست إدخالاً). */
  useBeforeUnloadGuard(useFormDirty([draft, archived], formResetToken));

  const draftRequest = useRef(0);

  const load = useCallback(async () => {
    if (isNew) return;
    try {
      const listing = await fetchManageProducts();
      const product: ProductItem | undefined = [...listing.active, ...listing.archived].find(
        p => p.productId === params.id,
      );
      if (product === undefined) {
        setMissing(true);
        return;
      }
      setDraft({
        productId: product.productId,
        name: product.name,
        unitLabel: product.unitLabel ?? "",
        priceText: jodInputText(product.unitPriceFils),
        /* م3: الصف المربوط يُحمَّل بمعرّفه وعدده وتكلفة الواحد المخزنة. */
        components: product.components.map(c =>
          c.savedComponentId === null
            ? { name: c.name, costText: jodInputText(c.costFils) }
            : {
                name: c.name,
                costText: jodInputText(c.unitCostFils ?? c.costFils),
                savedComponentId: c.savedComponentId,
                quantityText: quantityTextOf(c.quantityMilli ?? 1000),
              },
        ),
        nameError: null,
        priceError: null,
      });
      setArchived(product.archived);
      setUnitCostText(product.unitCostFils === null ? null : jodInputText(product.unitCostFils));
      setFormResetToken(token => token + 1);
    } catch {
      setMissing(true);
    }
  }, [isNew, params.id]);
  useEffect(() => {
    void load();
  }, [load]);

  /* م3: فتح «اختر من مكوناتي» يحمل الفعّالة مرة واحدة (كل فتح)؛ وت3: الفشل
   * رسالة مع إعادة محاولة (العدّاد يعيد الطلب) — لا «لا مكوّنات» كاذبة. */
  useEffect(() => {
    if (!showPicker || savedComponents !== null) return;
    let cancelled = false;
    fetchSavedComponents()
      .then(listing => {
        if (cancelled) return;
        setSavedComponents(listing.active);
        setPickerError(null);
      })
      .catch((cause: unknown) => {
        if (cancelled) return;
        setPickerError(manageErrorText(cause));
      });
    return () => {
      cancelled = true;
    };
  }, [showPicker, savedComponents, pickerAttempt]);

  /* R-23 (تدقيق ما بعد التنفيذ V1): كل تغيير بالمكوّنات يطلب Σ الخادم
   * (قراءة بجسم) بعد مهلة قصيرة — نمط sale-draft نفسه؛ فشل القراءة يعني
   * «غير معروفة» (لا رقم قديم مضلل). العميل يرسل النص مفروساً (تحليل
   * فقط) والخادم يقرر أي صف كامل؛ والصف المربوط يرسل معرّفه وعدده فقط —
   * التكلفة يقرأها الخادم من المكوّن نفسه (م3). */
  useEffect(() => {
    if (draft === null) return;
    const components = draft.components;
    const productId = draft.productId;
    const timer = setTimeout(() => {
      const request = ++draftRequest.current;
      fetchProductDraft({
        /* ت1: معرّف المنتج المُحرَّر — منه يقرأ الخادم تكلفة الواحد المخزنة
         * للصف القائم (الجديد: غياب). */
        ...(productId === null ? {} : { productId }),
        components: components.map(component =>
          component.savedComponentId === undefined
            ? {
                name: component.name,
                costFils: parseJodInputToFils(component.costText),
              }
            : {
                name: component.name,
                costFils: null,
                savedComponentId: component.savedComponentId,
                quantityMilli: parseQuantityMilli(component.quantityText ?? "") ?? undefined,
                /* ت1: علامة الاختيار الحديث — منطقية بلا أي مبلغ. */
                ...(component.newlyChosen === true ? { newlyChosen: true } : {}),
              },
        ),
      })
        .then(result => {
          if (request !== draftRequest.current) return;
          setUnitCostText(result.unitCostText);
          const figures: Record<string, BoundRowFigures> = {};
          for (const row of result.boundRows) {
            figures[row.savedComponentId] = {
              name: row.name,
              unitCostFils: row.unitCostFils,
              unitCostText: row.unitCostText,
              rowCostText: row.rowCostText,
            };
          }
          setBoundFigures(figures);
        })
        .catch(() => {
          if (request !== draftRequest.current) return;
          setUnitCostText(null);
          setBoundFigures({});
        });
    }, 250);
    return () => clearTimeout(timer);
  }, [draft?.productId, draft?.components]);

  if (missing) {
    return (
      <div className="micro-manage-page">
        <Button action="secondary" onClick={() => navigate("/manage/products")}>
          {t("a.back")}
        </Button>
      </div>
    );
  }
  if (draft === null) {
    return (
      <div className="micro-manage-page" aria-busy="true">
        <span className="micro-manage-page__loading" />
      </div>
    );
  }

  async function onSave() {
    if (draft === null) return;
    setFormError(null);
    if (draft.name.trim().length === 0) {
      setDraft({ ...draft, nameError: t("E-NAME-REQUIRED") });
      return;
    }
    const priceFils = parseJodInputToFils(draft.priceText);
    if (priceFils === null) {
      setDraft({ ...draft, priceError: t("E-UNIT-PRICE-REQUIRED") });
      return;
    }
    /* م3: العدد غير الصحيح لصف مربوط يمنع الحفظ برسالة واضحة — لا إسقاط
     * بصمت لصف ربطه المستخدم بيده (تغيّر التكلفة خفيةً). */
    for (const component of draft.components) {
      if (component.savedComponentId === undefined) continue;
      if (parseQuantityMilli(component.quantityText ?? "") === null) {
        setFormError(t("E-AMOUNT"));
        return;
      }
    }
    setSaving(true);
    try {
      /* الصف الحر الناقص (اسم أو تكلفة) يُشال عند الحفظ (عقد P-23)؛ والصف
       * المربوط يرسل المعرّف والعدد فقط — التكلفة من الخادم (م3). */
      const components: Array<
        | { name: string; costFils: number }
        | { savedComponentId: string; quantityMilli: number; newlyChosen?: boolean }
      > = [];
      for (const component of draft.components) {
        if (component.savedComponentId !== undefined) {
          components.push({
            savedComponentId: component.savedComponentId,
            quantityMilli: parseQuantityMilli(component.quantityText ?? "")!,
            /* ت1: علامة الاختيار الحديث — منطقية بلا أي مبلغ (التكلفة يقرأها
             * الخادم في كل حال). */
            ...(component.newlyChosen === true ? { newlyChosen: true } : {}),
          });
          continue;
        }
        const costFils = parseJodInputToFils(component.costText);
        if (component.name.trim().length === 0 || costFils === null) continue;
        components.push({ name: component.name.trim(), costFils });
      }
      await saveManageProduct({
        productId: draft.productId ?? globalThis.crypto.randomUUID(),
        name: draft.name.trim(),
        ...(draft.unitLabel.trim().length > 0 ? { unitLabel: draft.unitLabel.trim() } : {}),
        unitPriceFils: priceFils,
        components,
      });
      /* بعد الحفظ: رجوع لقائمة منتجاتي — بلا رسالة نجاح (قاعدة عامة). */
      navigate("/manage/products");
    } catch (error) {
      setFormError(manageErrorText(error));
      setSaving(false);
    }
  }

  /** م3: اختيار مكوّن من «مكوناتي» — المكوّن نفسه مرتين في المنتج يزيد
   * العدد في الصف الموجود؛ والجديد صف مربوط بعدد 1 وتكلفة الواحد المعروضة. */
  function chooseComponent(component: SavedComponentItem) {
    setDraft(current => {
      if (current === null) return current;
      const existing = current.components.findIndex(
        row => row.savedComponentId === component.savedComponentId,
      );
      if (existing >= 0) {
        const quantity = parseQuantityMilli(current.components[existing]!.quantityText ?? "1") ?? 1000;
        const components = [...current.components];
        components[existing] = {
          ...components[existing]!,
          quantityText: quantityTextOf(quantity + 1000),
        };
        return { ...current, components };
      }
      return {
        ...current,
        components: [
          ...current.components,
          {
            name: component.name,
            costText: jodInputText(component.costFils),
            savedComponentId: component.savedComponentId,
            quantityText: "1",
            /* ت1: اختيار حديث في هذه الجلسة — يسعّره الخادم بسعر المكوّن
             * الحالي في المسودة والحفظ معاً. */
            newlyChosen: true,
          },
        ],
      };
    });
  }

  /** ت4: ربط صف حر بمكوّن محفوظ (اختيار حديث — يسعّره الخادم بسعره الحالي). */
  function bindRowToSavedComponent(index: number, savedComponent: SavedComponentItem) {
    setDraft(current => {
      if (current === null) return current;
      const components = [...current.components];
      components[index] = {
        name: savedComponent.name,
        costText: jodInputText(savedComponent.costFils),
        savedComponentId: savedComponent.savedComponentId,
        quantityText: "1",
        newlyChosen: true,
      };
      return { ...current, components };
    });
    setExistingChoice(null);
  }

  /** م3: «احفظه في مكوناتي» على الصف الحر الكامل — ينشئ المكوّن المحفوظ
   * ويربط الصف بعدد 1؛ وإن وُجد الاسم نفسه ربطه بالموجود ولا ينشئ ثانياً.
   * ت4 (تصحيحات مراجعة PR 501): إن كان سعر الموجود مختلفاً عن سعر الصف
   * يُسأل قبل الربط — «استخدم المكوّن المحفوظ» أو «أبقِ الصف كما هو»؛
   * وإن تساوى السعر يُربط مباشرة. الموجود لا يُكتب عليه شيء في الحالتين. */
  async function saveRowAsSavedComponent(index: number) {
    if (draft === null) return;
    const component = draft.components[index]!;
    const costFils = parseJodInputToFils(component.costText);
    if (component.name.trim().length === 0 || costFils === null) return;
    try {
      const { savedComponent } = await findOrCreateSavedComponent({
        savedComponentId: globalThis.crypto.randomUUID(),
        name: component.name.trim(),
        costFils,
      });
      setSavedComponents(null); /* القائمة تُعاد عند الفتح التالي */
      if (savedComponent.costFils !== costFils) {
        /* سعر مختلف: السؤال قبل الربط — التكلفة من جواب الخادم نفسه. */
        setExistingChoice({ index, savedComponent });
        return;
      }
      bindRowToSavedComponent(index, savedComponent);
    } catch (error) {
      setFormError(manageErrorText(error));
    }
  }

  return (
    <div className="micro-manage-sheet" dir="rtl">
      <h1 className="micro-manage-sheet__title">{t("s.products")}</h1>
      <div className="micro-manage-sheet__body">
        <div className="micro-manage-field">
          <label className="micro-manage-field__label" htmlFor="manage-product-name">
            {t("f.name")}
          </label>
          <input
            id="manage-product-name"
            data-testid="manage-product-name"
            type="text"
            value={draft.name}
            onChange={event => setDraft({ ...draft, name: event.target.value, nameError: null })}
            className="micro-manage-field__input"
          />
          {draft.nameError ? (
            <p className="micro-manage-field__error" role="alert">
              {draft.nameError}
            </p>
          ) : null}
        </div>
        <div className="micro-manage-field">
          <label className="micro-manage-field__label" htmlFor="manage-product-unit">
            {t("f.unit_label")}
          </label>
          <input
            id="manage-product-unit"
            data-testid="manage-product-unit"
            type="text"
            value={draft.unitLabel}
            onChange={event => setDraft({ ...draft, unitLabel: event.target.value })}
            className="micro-manage-field__input"
          />
        </div>
        <AmountField
          label={t("f.unit_price")}
          value={draft.priceText}
          error={draft.priceError ?? undefined}
          testId="manage-product-price"
          onTextChange={text => setDraft({ ...draft, priceText: text, priceError: null })}
        />

        {/* المكوّنات: صفوف «المكوّن» + «التكلفة» مع حذف لكل صف — والصف
         * المربوط (م3) اسمه وعدده وتكلفة صفه أرقام خادمية. */}
        <section className="micro-manage-section">
          <h2 className="micro-manage-section__title">{t("f.component_name")}</h2>
          {draft.components.map((component, index) =>
            component.savedComponentId === undefined ? (
              <div key={index} className="micro-manage-row">
                <input
                  type="text"
                  value={component.name}
                  placeholder={t("f.component_name")}
                  aria-label={t("f.component_name")}
                  onChange={event => {
                    const components = [...draft.components];
                    components[index] = { ...component, name: event.target.value };
                    setDraft({ ...draft, components });
                    if (existingChoice?.index === index) setExistingChoice(null);
                  }}
                  className="micro-manage-field__input"
                />
                <span className="micro-manage-amount">
                  <input
                    type="text"
                    inputMode="decimal"
                    dir="ltr"
                    lang="en"
                    autoComplete="off"
                    value={component.costText}
                    placeholder={t("f.component_cost")}
                    aria-label={t("f.component_cost")}
                    onChange={event => {
                      const components = [...draft.components];
                      /* ت5 (أمر المالك 28/12/2026): تطبيع الأرقام العربية-
                       * الهندية والفواصل فوراً عند الكتابة. */
                      components[index] = {
                        ...component,
                        costText: normalizeAsciiNumericInput(event.target.value),
                      };
                      setDraft({ ...draft, components });
                      if (existingChoice?.index === index) setExistingChoice(null);
                    }}
                    className="micro-manage-amount__input"
                  />
                  <span className="micro-manage-amount__suffix" aria-hidden="true">
                    {t("l.currency")}
                  </span>
                </span>
                <button
                  type="button"
                  className="micro-manage-icon-button"
                  aria-label={t("a.delete_line")}
                  onClick={() => {
                    /* حذف أي صف يزيح أرقام الصفوف بعده: السؤال المعلقاً يُغلق. */
                    setExistingChoice(null);
                    setDraft({
                      ...draft,
                      components: draft.components.filter((_, i) => i !== index),
                    });
                  }}
                >
                  <Trash2 size={16} aria-hidden="true" />
                </button>
                {/* م3: «احفظه في مكوناتي» — للصف الحر الكامل وحده. */}
                {component.name.trim().length > 0 && parseJodInputToFils(component.costText) !== null ? (
                  <Button action="secondary" onClick={() => void saveRowAsSavedComponent(index)}>
                    {t("a.save_to_saved_components")}
                  </Button>
                ) : null}
              </div>
            ) : (
              <div key={index} className="micro-manage-row">
                <span className="micro-manage-row__main">
                  <span className="micro-manage-row__title">
                    {boundFigures[component.savedComponentId]?.name ?? component.name}
                  </span>
                  <span className="micro-manage-row__amount">
                    {t("f.row_cost")}: {boundFigures[component.savedComponentId]?.rowCostText ?? "—"}{" "}
                    {t("l.currency")}
                  </span>
                </span>
                <span className="micro-manage-row__meta">
                  {`${t("f.component_cost")}: ${
                    /* ت1: تكلفة الواحد المعروضة من جواب الخادم نفسه؛ تكلفة
                     * التحميل المخزنة احتياط عند فشل القراءة فقط. */
                    boundFigures[component.savedComponentId]?.unitCostText ?? component.costText
                  } ${t("l.currency")} · ${t("f.saved_component_quantity")}: `}
                  <input
                    type="text"
                    inputMode="decimal"
                    dir="ltr"
                    lang="en"
                    autoComplete="off"
                    data-testid="manage-component-quantity"
                    aria-label={t("f.saved_component_quantity")}
                    value={component.quantityText ?? ""}
                    onChange={event => {
                      const components = [...draft.components];
                      /* م3: أرقام عربية-هندية تُطبَّع فوراً عند الكتابة (ت5). */
                      components[index] = {
                        ...component,
                        quantityText: normalizeAsciiNumericInput(event.target.value),
                      };
                      setDraft({ ...draft, components });
                    }}
                    className="micro-manage-amount__input"
                  />
                </span>
                <button
                  type="button"
                  className="micro-manage-icon-button"
                  aria-label={t("a.delete_line")}
                  onClick={() => {
                    /* حذف أي صف يزيح أرقام الصفوف بعده: السؤال المعلقاً يُغلق. */
                    setExistingChoice(null);
                    setDraft({
                      ...draft,
                      components: draft.components.filter((_, i) => i !== index),
                    });
                  }}
                >
                  <Trash2 size={16} aria-hidden="true" />
                </button>
              </div>
            ),
          )}
          <div className="micro-manage-card__actions">
            <Button
              action="secondary"
              onClick={() =>
                setDraft({ ...draft, components: [...draft.components, { name: "", costText: "" }] })
              }
            >
              {t("a.add_component")}
            </Button>
            {/* م3: «اختر من مكوناتي» بجانب «أضف مكوّن». */}
            <Button action="secondary" onClick={() => setShowPicker(open => !open)}>
              {t("a.choose_from_saved_components")}
            </Button>
          </div>
          {/* م3: قائمة المكوّنات المحفوظة الفعّالة للاختيار — كبسة تضيف صف
           * مربوطاً (أو تزيد العدد للموجود)، وتبقى مفتوحة لاختيار آخر. */}
          {showPicker ? (
            <div className="micro-manage-rows" data-testid="saved-components-picker">
              {pickerError !== null ? (
                /* ت3: فشل التحميل — رسالة مع إعادة محاولة، لا فراغاً كاذباً. */
                <div className="micro-manage-card__line">
                  <Notice tone="error" role="alert">
                    {pickerError}
                  </Notice>
                  <Button action="secondary" onClick={() => setPickerAttempt(attempt => attempt + 1)}>
                    {t("a.retry")}
                  </Button>
                </div>
              ) : savedComponents === null ? (
                <span className="micro-manage-page__loading" />
              ) : savedComponents.length === 0 ? (
                <p className="micro-manage-card__line micro-manage-card__line--secondary">
                  {t("l.saved_components_empty_short")}
                </p>
              ) : (
                savedComponents.map(component => (
                  <button
                    key={component.savedComponentId}
                    type="button"
                    className="micro-manage-row"
                    onClick={() => chooseComponent(component)}
                  >
                    <span className="micro-manage-row__main">
                      <span className="micro-manage-row__title">{component.name}</span>
                      <span className="micro-manage-row__amount">
                        {jodInputText(component.costFils)} {t("l.currency")}
                      </span>
                    </span>
                    <span className="micro-manage-row__meta">{component.unitLabel ?? ""}</span>
                  </button>
                ))
              )}
            </div>
          ) : null}
          {/* «تكلفة الوحدة» تتحدث مع الكتابة (§8.2) — نص الخادم حصراً (R-23). */}
          <p className="micro-manage-card__line micro-manage-card__line--secondary">
            {t("f.unit_cost")}:{" "}
            {unitCostText === null ? t("l.unit_cost_unknown") : `${unitCostText} ${t("l.currency")}`}
          </p>
        </section>

        {/* ت4: «احفظه في مكوناتي» والاسم موجود بسعر مختلف — سؤال قبل الربط
         * بخيارين (بطاقة داخل الورقة — نمط P-24 غير المعلن الحواري). */}
        {existingChoice !== null ? (
          <section className="micro-manage-card">
            <p className="micro-manage-card__line">
              {/* ت4: جملة الكتالوج تحمل خلة واحدة {المبلغ} — يُستعاض عن أول
               * خلة بنص تكلفة الموجود من جواب الخادم (لا حرفية عربية في
               * الكود: الرمز يعيش في نص الكتالوج نفسه). */}
              {t("d.saved_component_same_name").replace(
                /\{[^}]+\}/u,
                jodInputText(existingChoice.savedComponent.costFils),
              )}
            </p>
            <div className="micro-manage-card__actions">
              <Button
                action="secondary"
                onClick={() => bindRowToSavedComponent(existingChoice.index, existingChoice.savedComponent)}
              >
                {t("a.saved_component_use_existing")}
              </Button>
              <Button action="quiet" onClick={() => setExistingChoice(null)}>
                {t("a.saved_component_keep_row")}
              </Button>
            </div>
          </section>
        ) : null}

        {/* P-24 تأكيد الأرشفة: بطاقة داخل الورقة (نافذة غير معلنة الحوارية). */}
        {confirmArchive && draft.productId !== null ? (
          <section className="micro-manage-card">
            <p className="micro-manage-card__line">{t("d.archive_product")}</p>
            <div className="micro-manage-card__actions">
              <Button action="quiet" onClick={() => setConfirmArchive(false)}>
                {t("a.back")}
              </Button>
              <Button
                action="destructive"
                onClick={() => {
                  void archiveManageProduct(draft.productId!, true).then(() => navigate("/manage/products"));
                }}
              >
                {t("a.confirm")}
              </Button>
            </div>
          </section>
        ) : null}
      </div>
      <div className="micro-manage-sheet__save">
        {formError ? (
          <Notice tone="error" role="alert">
            {formError}
          </Notice>
        ) : null}
        <Button action="quiet" onClick={() => navigate("/manage/products")}>
          {t("a.back")}
        </Button>
        {/* منتج موجود غير مؤرشف ← «أرشفة» (P-24)؛ مؤرشف ← «إلغاء الأرشفة» فوري. */}
        {draft.productId !== null && !archived ? (
          <Button action="secondary" onClick={() => setConfirmArchive(true)}>
            {t("a.archive")}
          </Button>
        ) : null}
        {draft.productId !== null && archived ? (
          <Button
            action="secondary"
            onClick={() => {
              void archiveManageProduct(draft.productId!, false).then(() => navigate("/manage/products"));
            }}
          >
            {t("a.unarchive")}
          </Button>
        ) : null}
        <Button action="save" block loading={saving} onClick={() => void onSave()}>
          {t("a.save")}
        </Button>
      </div>
    </div>
  );
}
