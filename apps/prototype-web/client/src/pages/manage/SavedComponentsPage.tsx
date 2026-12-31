/**
 * أمر «المكونات المحفوظة» (31/12/2026 — م2): صفحة «مكوناتي» المفتوحة من
 * «منتجاتي» — قائمة (الاسم والتكلفة والوحدة و«مستعمل في {N} منتجات»)،
 * وإضافة وتعديل وأرشفة بتأكيد، والمؤرشف في قسم مطوي قابل لإلغاء الأرشفة.
 *
 * الحالات الأربع: تحميل، وفارغ بجملة وزر، وخطأ مع إعادة محاولة، وانقطاع
 * (نمط P-22 نفسه: classifyManageLoadFailure — #26/#27). حقول المبلغ بحقل
 * C-01 (AmountField) والحماية من فقد النموذج (ت4) وإخفاء المبالغ كما في
 * محرر المنتج. R-17: حفظ المكوّن تحديث مباشر — بلا عملية ولا قيد ولا
 * أثر على أي منتج أو طلب (INV-7).
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { Button, EmptyState, Notice } from "@/components/primitives";
import { AmountField } from "@/components/manage/AmountField";
import { t } from "@/application/manage/strings";
import { jodInputText, manageErrorText, parseJodInputToFils } from "@/application/manage/presentation";
import { normalizeAsciiNumericInput } from "@/application/input";
import { visibleMoneyText } from "@/lib/moneyVisibility";
import { useBeforeUnloadGuard } from "@/components/forms/useBeforeUnloadGuard";
import { useFormDirty } from "@/components/forms/useFormDirty";
import { classifyManageLoadFailure, manageErrorCode } from "@/application/manage/api";
import {
  archiveSavedComponent,
  fetchSavedComponents,
  saveSavedComponent,
  type SavedComponentItem,
} from "@/application/manage/api";
import { useNetworkSession } from "@/app/useNetworkSession";

/** مسودة المحرر: مكوّن جديد (null معرّف) أو تعديل موجود. م4: تكلفة
 * التحميل الأصلية لسؤال تحديث المنتجات عند تغيّرها. */
interface SavedComponentDraft {
  savedComponentId: string | null;
  name: string;
  unitLabel: string;
  costText: string;
  nameError: string | null;
  costError: string | null;
  archived: boolean;
  usageCount: number;
  updatedAt: string;
  originalCostFils: number | null;
}

export default function SavedComponentsPage() {
  const [, navigate] = useLocation();
  const { refresh: refreshSession } = useNetworkSession();
  const [active, setActive] = useState<SavedComponentItem[] | null>(null);
  const [archived, setArchived] = useState<SavedComponentItem[]>([]);
  const [showArchived, setShowArchived] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /* المحرر داخل الصفحة: ورقة عمق (نمط P-23) بلا مسار خاص — الإضافة
   * والتعديل من القائمة نفسها. */
  const [draft, setDraft] = useState<SavedComponentDraft | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmArchive, setConfirmArchive] = useState(false);
  /* م4: سؤال تحديث المنتجات عند تغيّر سعر مكوّن مستعمل — لا خيار محدد
   * مسبقاً (زرّان حيّان فقط). */
  const [confirmUpdate, setConfirmUpdate] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formResetToken, setFormResetToken] = useState(0);
  /* ت4: حماية النموذج من الفقد الصامت — dirty بلقطة بعد اكتمال التعبئة. */
  useBeforeUnloadGuard(useFormDirty([draft], formResetToken));

  const load = useCallback(async () => {
    const listing = await fetchSavedComponents();
    setActive(listing.active);
    setArchived(listing.archived);
    setError(null);
  }, []);
  const reload = useCallback(() => {
    load().catch((cause: unknown) => {
      const failure = classifyManageLoadFailure(cause);
      if (failure === "auth") {
        void refreshSession();
        return;
      }
      if (failure === "project-missing") {
        navigate("/manage/start");
        return;
      }
      setError(manageErrorText(cause));
    });
  }, [load, navigate, refreshSession]);
  useEffect(() => {
    reload();
  }, [reload]);

  /** فتح المحرر: جديد فارغ أو موجود معبّأ (الاسم والتكلفة والوحدة). */
  function openDraft(component: SavedComponentItem | null) {
    setDraft(
      component === null
        ? {
            savedComponentId: null,
            name: "",
            unitLabel: "",
            costText: "",
            nameError: null,
            costError: null,
            archived: false,
            usageCount: 0,
            updatedAt: "",
            originalCostFils: null,
          }
        : {
            savedComponentId: component.savedComponentId,
            name: component.name,
            unitLabel: component.unitLabel ?? "",
            costText: jodInputText(component.costFils),
            nameError: null,
            costError: null,
            archived: component.archived,
            usageCount: component.usageCount,
            updatedAt: component.updatedAt,
            originalCostFils: component.costFils,
          },
    );
    setConfirmArchive(false);
    setConfirmUpdate(false);
    setFormError(null);
    setFormResetToken(token => token + 1);
  }

  async function onSave() {
    if (draft === null) return;
    setFormError(null);
    if (draft.name.trim().length === 0) {
      setDraft({ ...draft, nameError: t("E-NAME-REQUIRED") });
      return;
    }
    const costFils = parseJodInputToFils(draft.costText);
    if (costFils === null) {
      setDraft({ ...draft, costError: t("E-COST-REQUIRED") });
      return;
    }
    /* م4: حين يتغير سعر مكوّن مستعمل يُسأل قبل الحفظ — «عدّل المكوّن وحده»
     * أو «عدّله وحدّث المنتجات» (لا اختيار محدد مسبقاً). تغيّر الاسم أو
     * الوحدة وحده لا يسأل. */
    if (
      draft.savedComponentId !== null &&
      draft.originalCostFils !== null &&
      costFils !== draft.originalCostFils &&
      draft.usageCount > 0
    ) {
      setConfirmUpdate(true);
      return;
    }
    await persistDraft(costFils, false);
  }

  /** م4: الحفظ الفعلي بخيار سؤال التحديث — مع المعرّف الزمني المحمّل لكشف
   * «تغيّر المكوّن من جهاز آخر» (رسالة واضحة وإعادة تحميل بلا كتابة فوقه). */
  async function persistDraft(costFils: number, updateProducts: boolean) {
    if (draft === null) return;
    setSaving(true);
    try {
      await saveSavedComponent({
        savedComponentId: draft.savedComponentId ?? globalThis.crypto.randomUUID(),
        name: draft.name.trim(),
        ...(draft.unitLabel.trim().length > 0 ? { unitLabel: draft.unitLabel.trim() } : {}),
        costFils,
        ...(updateProducts ? { updateProducts: true } : {}),
        ...(draft.savedComponentId !== null ? { expectedUpdatedAt: draft.updatedAt } : {}),
      });
      setDraft(null);
      setSaving(false);
      setConfirmUpdate(false);
      reload();
    } catch (cause) {
      /* تكرار الاسم بين الفعّالة: خطأ واضح على حقل الاسم نفسه (أمر م1)،
       * وكل رفض آخر برسالة النموذج العامة. */
      if (manageErrorCode(cause) === "E-SAVED-COMPONENT-NAME") {
        setDraft({ ...draft, nameError: t("E-SAVED-COMPONENT-NAME") });
      } else if (manageErrorCode(cause) === "E-SAVED-COMPONENT-CHANGED") {
        /* م4: تغيّر من جهاز آخر — رسالة واضحة وإعادة تحميل، بلا كتابة فوقه:
         * القائمة والورقة يعادان من الخادم. */
        setFormError(t("E-SAVED-COMPONENT-CHANGED"));
        setSaving(false);
        setConfirmUpdate(false);
        refreshAfterConflict(draft.savedComponentId);
      } else {
        setFormError(manageErrorText(cause));
      }
      setSaving(false);
    }
  }

  /** م4: إعادة تحميل المكوّن من الخادم بعد تعارض جهاز آخر — الورقة تعاد
   * تعبئتها بالقيم الحية ولا يُكتب فوق أحد. */
  async function refreshAfterConflict(savedComponentId: string | null) {
    try {
      const listing = await fetchSavedComponents();
      setActive(listing.active);
      setArchived(listing.archived);
      const fresh = [...listing.active, ...listing.archived].find(
        component => component.savedComponentId === savedComponentId,
      );
      if (fresh !== undefined) {
        setDraft({
          savedComponentId: fresh.savedComponentId,
          name: fresh.name,
          unitLabel: fresh.unitLabel ?? "",
          costText: jodInputText(fresh.costFils),
          nameError: null,
          costError: null,
          archived: fresh.archived,
          usageCount: fresh.usageCount,
          updatedAt: fresh.updatedAt,
          originalCostFils: fresh.costFils,
        });
        setFormResetToken(token => token + 1);
      }
    } catch {
      /* فشل الإعادة: الرسالة الأصلية باقية والقائمة عند إعادة المحاولة. */
    }
  }

  /** ت2 (تصحيحات مراجعة PR #501): أرشفة/إلغاء الأرشفة من الورقة — الفشل
   * يعرض رسالة (الاسم المحجوز برمزه الواضح، والانقطاع بـE-OFFLINE) ويبقي
   * النموذج مفتوحاً، والزر معطّل أثناء الإرسال (لا كتابة فوق أحد). */
  async function archiveFromSheet(archived: boolean) {
    if (draft === null || draft.savedComponentId === null) return;
    setSaving(true);
    try {
      await archiveSavedComponent(draft.savedComponentId, archived);
      setDraft(null);
      setSaving(false);
      setConfirmArchive(false);
      reload();
    } catch (cause) {
      setFormError(manageErrorText(cause));
      setSaving(false);
    }
  }

  /* فشل التحميل: رسالة مع إعادة محاولة — لا فراغاً كاذباً. */
  if (error !== null) {
    return (
      <div className="micro-manage-page">
        <Notice tone="error" role="alert">
          {error}
        </Notice>
        <Button action="secondary" onClick={reload}>
          {t("a.retry")}
        </Button>
      </div>
    );
  }

  return (
    <div className="micro-manage-page">
      <header className="micro-manage-head">
        <h1 className="micro-manage-head__title">{t("s.saved_components")}</h1>
        <Button action="create" onClick={() => openDraft(null)}>
          {t("a.saved_component_add")}
        </Button>
      </header>

      {active === null ? (
        <span className="micro-manage-page__loading" />
      ) : active.length === 0 && archived.length === 0 ? (
        <EmptyState
          title={t("d.saved_components_empty")}
          action={
            <Button action="create" onClick={() => openDraft(null)}>
              {t("a.saved_component_add")}
            </Button>
          }
        />
      ) : (
        <div className="micro-manage-rows">
          {active.map(component => (
            <button
              key={component.savedComponentId}
              type="button"
              className="micro-manage-row"
              data-testid="saved-component-row"
              onClick={() => openDraft(component)}
            >
              <span className="micro-manage-row__main">
                <span className="micro-manage-row__title">{component.name}</span>
                <span className="micro-manage-row__amount">
                  {visibleMoneyText(jodInputText(component.costFils))} {t("l.currency")}
                </span>
              </span>
              <span className="micro-manage-row__meta">
                {`${t("l.saved_component_used_in").replace("{N}", String(component.usageCount))}${
                  component.unitLabel === null ? "" : ` · ${component.unitLabel}`
                }`}
              </span>
            </button>
          ))}
        </div>
      )}

      {/* المؤرشف في قسم مطوي — قابل لإلغاء الأرشفة من المحرر. */}
      {archived.length > 0 ? (
        <section className="micro-manage-section">
          <button
            type="button"
            className="micro-manage-link"
            aria-expanded={showArchived}
            onClick={() => setShowArchived(open => !open)}
          >
            {`${t("l.saved_components_archived")} (${archived.length})`}
          </button>
          {showArchived ? (
            <div className="micro-manage-rows">
              {archived.map(component => (
                <button
                  key={component.savedComponentId}
                  type="button"
                  className="micro-manage-row"
                  data-testid="saved-component-row"
                  onClick={() => openDraft(component)}
                >
                  <span className="micro-manage-row__main">
                    <span className="micro-manage-row__title">
                      {component.name} · {t("l.archived")}
                    </span>
                    <span className="micro-manage-row__amount">
                      {visibleMoneyText(jodInputText(component.costFils))} {t("l.currency")}
                    </span>
                  </span>
                  <span className="micro-manage-row__meta">
                    {t("l.saved_component_used_in").replace("{N}", String(component.usageCount))}
                  </span>
                </button>
              ))}
            </div>
          ) : null}
        </section>
      ) : null}

      {/* المحرر: ورقة عمق داخل الصفحة (نمط P-23) — الإضافة والتعديل. */}
      {draft !== null ? (
        <div className="micro-manage-sheet" dir="rtl">
          <h1 className="micro-manage-sheet__title">{t("s.saved_components")}</h1>
          <div className="micro-manage-sheet__body">
            <div className="micro-manage-field">
              <label className="micro-manage-field__label" htmlFor="manage-saved-component-name">
                {t("f.component_name")}
              </label>
              <input
                id="manage-saved-component-name"
                data-testid="manage-saved-component-name"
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
              <label className="micro-manage-field__label" htmlFor="manage-saved-component-unit">
                {t("f.unit_label")}
              </label>
              <input
                id="manage-saved-component-unit"
                data-testid="manage-saved-component-unit"
                type="text"
                value={draft.unitLabel}
                onChange={event => setDraft({ ...draft, unitLabel: event.target.value })}
                className="micro-manage-field__input"
              />
            </div>
            <AmountField
              label={t("f.component_cost")}
              value={draft.costText}
              error={draft.costError ?? undefined}
              testId="manage-saved-component-cost"
              onTextChange={text => setDraft({ ...draft, costText: text, costError: null })}
            />

            {/* م4: سؤال تحديث المنتجات عند تغيّر سعر مكوّن مستعمل — خياران
             * حيّان بلا اختيار محدد مسبقاً. */}
            {confirmUpdate && draft.savedComponentId !== null ? (
              <section className="micro-manage-card">
                <p className="micro-manage-card__line">
                  {t("d.saved_component_used_confirm").replace("{N}", String(draft.usageCount))}
                </p>
                <div className="micro-manage-card__actions">
                  <Button
                    action="secondary"
                    disabled={saving}
                    onClick={() => void persistDraft(parseJodInputToFils(draft.costText)!, false)}
                  >
                    {t("a.saved_component_update_alone")}
                  </Button>
                  <Button
                    action="secondary"
                    disabled={saving}
                    onClick={() => void persistDraft(parseJodInputToFils(draft.costText)!, true)}
                  >
                    {t("a.saved_component_update_and_products")}
                  </Button>
                </div>
              </section>
            ) : null}

            {/* تأكيد الأرشفة: بطاقة داخل الورقة (نمط P-24 غير المعلن الحواري). */}
            {confirmArchive && draft.savedComponentId !== null ? (
              <section className="micro-manage-card">
                <p className="micro-manage-card__line">{t("d.saved_component_archive")}</p>
                <div className="micro-manage-card__actions">
                  <Button action="quiet" onClick={() => setConfirmArchive(false)}>
                    {t("a.back")}
                  </Button>
                  <Button action="destructive" disabled={saving} onClick={() => void archiveFromSheet(true)}>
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
            <Button action="quiet" onClick={() => setDraft(null)}>
              {t("a.back")}
            </Button>
            {/* مكوّن موجود غير مؤرشف ← «أرشفة» بتأكيد؛ مؤرشف ← «إلغاء الأرشفة» فوري. */}
            {draft.savedComponentId !== null && !draft.archived ? (
              <Button action="secondary" onClick={() => setConfirmArchive(true)}>
                {t("a.archive")}
              </Button>
            ) : null}
            {draft.savedComponentId !== null && draft.archived ? (
              <Button action="secondary" disabled={saving} onClick={() => void archiveFromSheet(false)}>
                {t("a.unarchive")}
              </Button>
            ) : null}
            <Button action="save" block loading={saving} onClick={() => void onSave()}>
              {t("a.save")}
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
