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
  saveManageProduct,
  type ProductItem,
} from "@/application/manage/api";

interface ComponentDraft {
  name: string;
  costText: string;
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
        components: product.components.map(c => ({
          name: c.name,
          costText: jodInputText(c.costFils),
        })),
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

  /* R-23 (تدقيق ما بعد التنفيذ V1): كل تغيير بالمكوّنات يطلب Σ الخادم
   * (قراءة بجسم) بعد مهلة قصيرة — نمط sale-draft نفسه؛ فشل القراءة يعني
   * «غير معروفة» (لا رقم قديم مضلل). العميل يرسل النص مفروساً (تحليل
   * فقط) والخادم يقرر أي صف كامل. */
  useEffect(() => {
    if (draft === null) return;
    const components = draft.components;
    const timer = setTimeout(() => {
      const request = ++draftRequest.current;
      fetchProductDraft({
        components: components.map(component => ({
          name: component.name,
          costFils: parseJodInputToFils(component.costText),
        })),
      })
        .then(result => {
          if (request === draftRequest.current) setUnitCostText(result.unitCostText);
        })
        .catch(() => {
          if (request === draftRequest.current) setUnitCostText(null);
        });
    }, 250);
    return () => clearTimeout(timer);
  }, [draft?.components]);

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
    setSaving(true);
    try {
      await saveManageProduct({
        productId: draft.productId ?? globalThis.crypto.randomUUID(),
        name: draft.name.trim(),
        ...(draft.unitLabel.trim().length > 0 ? { unitLabel: draft.unitLabel.trim() } : {}),
        unitPriceFils: priceFils,
        /* الصف الناقص (اسم أو تكلفة) يُشال عند الحفظ (عقد P-23). */
        components: draft.components.flatMap(c => {
          const costFils = parseJodInputToFils(c.costText);
          /* الصف الناقص (اسم أو تكلفة) يُشال عند الحفظ (عقد P-23). */
          if (c.name.trim().length === 0 || costFils === null) return [];
          return [{ name: c.name.trim(), costFils }];
        }),
      });
      /* بعد الحفظ: رجوع لقائمة منتجاتي — بلا رسالة نجاح (قاعدة عامة). */
      navigate("/manage/products");
    } catch (error) {
      setFormError(manageErrorText(error));
      setSaving(false);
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

        {/* المكوّنات: صفوف «المكوّن» + «التكلفة» مع حذف لكل صف. */}
        <section className="micro-manage-section">
          <h2 className="micro-manage-section__title">{t("f.component_name")}</h2>
          {draft.components.map((component, index) => (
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
                onClick={() =>
                  setDraft({
                    ...draft,
                    components: draft.components.filter((_, i) => i !== index),
                  })
                }
              >
                <Trash2 size={16} aria-hidden="true" />
              </button>
            </div>
          ))}
          <Button
            action="secondary"
            onClick={() =>
              setDraft({ ...draft, components: [...draft.components, { name: "", costText: "" }] })
            }
          >
            {t("a.add_component")}
          </Button>
          {/* «تكلفة الوحدة» تتحدث مع الكتابة (§8.2) — نص الخادم حصراً (R-23). */}
          <p className="micro-manage-card__line micro-manage-card__line--secondary">
            {t("f.unit_cost")}:{" "}
            {unitCostText === null ? t("l.unit_cost_unknown") : `${unitCostText} ${t("l.currency")}`}
          </p>
        </section>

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
