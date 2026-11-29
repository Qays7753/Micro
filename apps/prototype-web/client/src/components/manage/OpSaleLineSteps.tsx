/**
 * M5.9 (UX P-61 «اختيار بند» + P-62 «تعديل البند» — قسمة سطح من OpSalePage):
 * خطوتا البند في تدفق «بيع أو طلب» — اللوحة (البحث والمنتجات النشطة
 * والأوصاف السابقة وصف «وصف نصي» عند عدم التطابق التام) والتحرير (الوصف
 * والكمية والسعر ومكونات هذا الطلب فقط INV-7 وتكلفة الوحدة من الخادم).
 * عرض خالص: كل تسمية من الكتالوج وكل رقم نص خادم جاهز.
 */
import { useEffect, useState } from "react";
import { Trash2 } from "lucide-react";
import { Button, Notice } from "@/components/primitives";
import { AmountField } from "@/components/manage/AmountField";
import { t } from "@/application/manage/strings";
import { jodInputText, manageErrorText, parseJodInputToFils } from "@/application/manage/presentation";
import {
  fetchLineSuggestions,
  fetchManageProducts,
  type LineSuggestionsResponse,
} from "@/application/manage/api";

/** M5.9 (قسمة سطح P-60–P-62): مسودة بند البيع المشتركة بين النموذج
 * وخطوتيه — يصدّرها المكوّن والصفحة تستوردها (الاتجاه المسموح R7). */
export interface LineDraft {
  key: string;
  productId: string | null;
  description: string;
  quantityText: string;
  unitPriceText: string;
  unitLabel: string | null;
  /** مكونات معدَّلة لهذا الطلب فقط (§3.5) — null = لم تُعدَّل بعد. */
  editedComponents: Array<{ name: string; costText: string }> | null;
}

/* ── P-61: لوحة اختيار البند ──────────────────────────────────────────── */

export function LinePickerStep(props: { onPick: (line: LineDraft) => void; onBack: () => void }) {
  const [query, setQuery] = useState("");
  const [suggestions, setSuggestions] = useState<LineSuggestionsResponse | null>(null);
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      fetchLineSuggestions(query)
        .then(response => {
          if (active) {
            setSuggestions(response);
            setOffline(false);
          }
        })
        .catch(() => {
          if (active) setOffline(true);
        });
    }, 200);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query]);

  const trimmed = query.trim();

  return (
    <div className="micro-manage-sheet" dir="rtl">
      <h1 className="micro-manage-sheet__title">{t("a.add_product")}</h1>
      <div className="micro-manage-sheet__body">
        <div className="micro-manage-field">
          <label className="micro-manage-field__label" htmlFor="manage-picker-search">
            {t("t.line_search")}
          </label>
          <input
            id="manage-picker-search"
            data-testid="manage-picker-search"
            type="text"
            autoFocus
            autoComplete="off"
            value={query}
            onChange={event => setQuery(event.target.value)}
            className="micro-manage-field__input"
          />
        </div>
        {offline ? (
          <Notice tone="error" role="alert">
            {t("E-OFFLINE")}
          </Notice>
        ) : null}
        <div className="micro-manage-picker">
          {/* المنتجات النشطة المطابقة (الأكثر استخداماً أولًا). */}
          {suggestions?.products.map(product => (
            <button
              key={product.productId}
              type="button"
              className="micro-manage-picker__row"
              data-testid={`manage-picker-product-${product.name}`}
              onClick={() =>
                props.onPick({
                  key: globalThis.crypto?.randomUUID() ?? `line-${Math.random()}`,
                  productId: product.productId,
                  description: product.name,
                  quantityText: "1",
                  unitPriceText: product.unitPriceText,
                  unitLabel: product.unitLabel,
                  editedComponents: null,
                })
              }
            >
              <span className="micro-manage-line__desc">{product.name}</span>
              <span className="micro-manage-line__meta">{`${product.unitPriceText} ${t("l.currency")}`}</span>
            </button>
          ))}
          {/* الأوصاف النصية السابقة المطابقة. */}
          {suggestions?.descriptions.map(item => (
            <button
              key={item.description}
              type="button"
              className="micro-manage-picker__row micro-manage-picker__row--muted"
              data-testid={`manage-picker-description-${item.description}`}
              onClick={() =>
                props.onPick({
                  key: globalThis.crypto?.randomUUID() ?? `line-${Math.random()}`,
                  productId: null,
                  description: item.description,
                  quantityText: "1",
                  unitPriceText: "",
                  unitLabel: null,
                  editedComponents: null,
                })
              }
            >
              <span className="micro-manage-line__desc">{item.description}</span>
              <span className="micro-manage-line__meta">{t("t.description")}</span>
            </button>
          ))}
          {/* النص غير المطابق تمامًا: صف «وصف نصي» جديد. */}
          {suggestions !== null && trimmed.length > 0 && !suggestions.exactMatch ? (
            <button
              type="button"
              className="micro-manage-picker__row micro-manage-picker__row--muted"
              data-testid="manage-picker-free-text"
              onClick={() =>
                props.onPick({
                  key: globalThis.crypto?.randomUUID() ?? `line-${Math.random()}`,
                  productId: null,
                  description: trimmed,
                  quantityText: "1",
                  unitPriceText: "",
                  unitLabel: null,
                  editedComponents: null,
                })
              }
            >
              <span className="micro-manage-line__desc">{trimmed}</span>
              <span className="micro-manage-line__meta">{t("t.description")}</span>
            </button>
          ) : null}
          {/* لا منتجات: تلميح دون زر — الإضافة من P-22 فقط. */}
          {suggestions !== null && suggestions.products.length === 0 && trimmed.length === 0 ? (
            <p className="micro-manage-card__line micro-manage-card__line--secondary">
              {t("e.empty_products")}
            </p>
          ) : null}
        </div>
      </div>
      <div className="micro-manage-sheet__save">
        <Button action="quiet" block onClick={props.onBack}>
          {t("a.back")}
        </Button>
      </div>
    </div>
  );
}

/* ── P-62: تحرير البند ────────────────────────────────────────────────── */

export function LineEditStep(props: {
  line: LineDraft;
  unitCostText: string | null;
  locked: boolean;
  onSave: (line: LineDraft) => void;
  onDelete: () => void;
  onBack: () => void;
}) {
  const [description, setDescription] = useState(props.line.description);
  const [quantityText, setQuantityText] = useState(props.line.quantityText);
  const [priceText, setPriceText] = useState(props.line.unitPriceText);
  const [components, setComponents] = useState<Array<{ name: string; costText: string }>>(
    props.line.editedComponents ?? [],
  );
  const [componentsLoaded, setComponentsLoaded] = useState(props.line.editedComponents !== null);
  const [error, setError] = useState<string | null>(null);

  /* بند منتج لم تُعدَّل مكوناته بعد: مكونات المنتج الحالية نقطة الانطلاق. */
  useEffect(() => {
    if (props.line.productId === null || componentsLoaded) return;
    let active = true;
    fetchManageProducts()
      .then(response => {
        if (!active) return;
        const product = [...response.active, ...response.archived].find(
          item => item.productId === props.line.productId,
        );
        if (product !== undefined) {
          setComponents(
            product.components.map(component => ({
              name: component.name,
              costText: jodInputText(component.costFils),
            })),
          );
        }
        setComponentsLoaded(true);
      })
      .catch(() => {
        if (active) setComponentsLoaded(true);
      });
    return () => {
      active = false;
    };
  }, [props.line.productId, componentsLoaded]);

  const isProductLine = props.line.productId !== null;

  function save(): void {
    /* الكمية موجبة حصرًا (R-3): الصفر والنص الفاسد يرفضان فورًا —
     * الخادم يعيد التحقق على كل حال. */
    const quantityMilli = parseJodInputToFils(quantityText);
    if (quantityMilli === null || quantityText.length === 0 || quantityMilli <= 0) {
      setError(t("E-QTY"));
      return;
    }
    if (priceText.length > 0 && parseJodInputToFils(priceText) === null) {
      setError(t("E-AMOUNT"));
      return;
    }
    props.onSave({
      ...props.line,
      description: isProductLine ? props.line.description : description.trim(),
      quantityText,
      unitPriceText: priceText,
      ...(isProductLine ? { editedComponents: components } : {}),
    });
  }

  return (
    <div className="micro-manage-sheet" dir="rtl">
      <h1 className="micro-manage-sheet__title">{t("a.edit")}</h1>
      <div className="micro-manage-sheet__body">
        {/* تلميح INV-7: التعديل لهذا الطلب فقط (بند من منتجاتي بس). */}
        {isProductLine ? (
          <p className="micro-manage-card__line micro-manage-card__line--secondary">
            {t("l.line_only_this")}
          </p>
        ) : null}

        {/* الوصف: بند منتج = الاسم للقراءة؛ بند نصي = قابل للتعديل. */}
        <div className="micro-manage-field">
          <span className="micro-manage-field__label">
            {isProductLine ? t("t.description") : t("t.description")}
          </span>
          {isProductLine ? (
            <p className="micro-manage-card__line">{props.line.description}</p>
          ) : (
            <input
              data-testid="manage-line-description"
              type="text"
              value={description}
              onChange={event => setDescription(event.target.value)}
              className="micro-manage-field__input"
            />
          )}
        </div>

        {/* الكمية (C-01 بلا لاحقة عملة — R-22 للمبالغ حصرًا؛ الكمية مقياس
         * الملي R-3 وليست مالًا). */}
        <AmountField
          label={t("f.quantity")}
          value={quantityText}
          hideCurrency
          testId="manage-line-quantity"
          onTextChange={setQuantityText}
        />

        {/* سعر البيع للوحدة (C-01). */}
        <AmountField
          label={t("f.unit_price")}
          value={priceText}
          testId="manage-line-price"
          onTextChange={setPriceText}
        />

        {/* المكونات (بند منتج بس) + تكلفة الوحدة من الخادم. */}
        {isProductLine ? (
          <div className="micro-manage-field">
            <span className="micro-manage-field__label">{t("f.component_name")}</span>
            <div className="micro-manage-components">
              {components.map((component, index) => (
                <div key={index} className="micro-manage-component">
                  <input
                    data-testid={`manage-line-component-name-${index}`}
                    type="text"
                    value={component.name}
                    onChange={event =>
                      setComponents(
                        components.map((row, i) =>
                          i === index ? { ...row, name: event.target.value } : row,
                        ),
                      )
                    }
                    className="micro-manage-field__input"
                  />
                  <AmountField
                    label={t("f.component_cost")}
                    value={component.costText}
                    testId={`manage-line-component-cost-${index}`}
                    onTextChange={text =>
                      setComponents(
                        components.map((row, i) => (i === index ? { ...row, costText: text } : row)),
                      )
                    }
                  />
                  <button
                    type="button"
                    className="micro-manage-icon-button"
                    aria-label={t("a.delete_line")}
                    onClick={() => setComponents(components.filter((_, i) => i !== index))}
                  >
                    <Trash2 size={16} aria-hidden="true" />
                  </button>
                </div>
              ))}
              <Button
                action="secondary"
                onClick={() => setComponents([...components, { name: "", costText: "" }])}
              >
                {t("a.add_component")}
              </Button>
            </div>
            <p
              className="micro-manage-card__line micro-manage-card__line--secondary"
              data-testid="manage-line-unit-cost"
            >
              {`${t("f.unit_cost")}: ${props.unitCostText ?? t("l.unit_cost_unknown")}`}
            </p>
          </div>
        ) : null}

        {error ? (
          <p className="micro-manage-field__error" role="alert">
            {error}
          </p>
        ) : null}
      </div>
      <div className="micro-manage-sheet__save">
        <Button action="commit" block onClick={save}>
          {t("a.save")}
        </Button>
        <Button action="secondary" block onClick={props.onDelete}>
          {t("a.delete_line")}
        </Button>
        <Button action="quiet" block onClick={props.onBack}>
          {t("a.back")}
        </Button>
      </div>
    </div>
  );
}
