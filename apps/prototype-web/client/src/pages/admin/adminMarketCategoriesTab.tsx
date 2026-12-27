/**
 * لوحة الإدارة — الموجة 7 (سوق Micro — أمر docs/market/orders/wave-7.md
 * الخطوة 3): تبويب الأقسام في شاشة مراجعة السوق الجديدة — الشجرة
 * الرئيسية والفرعية (GET /categories) وتحرير الحقول كما في الخطوة 1
 * (الاسم الكامل والمختصر حتى 12 حرفاً والأيقونة والنوع والترتيب
 * والتفعيل)، والخصائص (حتى 3 لكل رئيسي §6.3) بأسمائها وقيمها — إنشاء
 * وتحرير عبر نقاط الخطوة 1 (POST/PATCH). تنبيه الحدود (§6.1: 20
 * رئيسياً و8 فرعية لكل رئيسي و3 خصائص) يظهر عند الوصول (زر الإضافة
 * يتعطل مع نص الحد). لا حذف في هذه الموجة (الإيقاف بـ is_active=false
 * عبر PATCH). 320 بلا تمرير أفقي، ولا Toast، وكل نص من الكتالوج.
 */
import { useCallback, useEffect, useState } from "react";
import { t, tf } from "@/application/market/strings";
import { ApiError } from "@/application/network";
import {
  fetchAdminCategories,
  patchAdminCategory,
  patchAdminCategoryProperty,
  postAdminCategory,
  postAdminCategoryProperty,
  type AdminCategoryNode,
} from "@/application/admin";
import { Button, Notice } from "@/components/primitives";
import {
  CategoryForm,
  PropertyForm,
  formOf,
  parseValues,
  EMPTY_FORM,
  type CategoryFormState,
} from "./adminMarketCategoriesForm";

type Phase = "loading" | "ready" | "error";

/** قسـم واحد (رئيسي أو فرعي) في الشجرة — عرض وتحرير وتفعيل. */
function CategoryNodeBlock({
  node,
  isMain,
  onSaved,
  onFailed,
  onOpenSubForm,
  onOpenPropForm,
}: {
  node: AdminCategoryNode;
  isMain: boolean;
  onSaved: () => void;
  onFailed: (message: string) => void;
  onOpenSubForm: (parent: AdminCategoryNode) => void;
  onOpenPropForm: (parent: AdminCategoryNode) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  /* سوق-23 (أمر market-part1): تفعيل القسم وإيقافه من الشاشة — الخادم
   * يرفض إيقاف قسم عليه إعلانات ظاهرة 409 بعددها فتُعرض بالعدد. */
  const toggleActive = async () => {
    setBusy(true);
    try {
      await patchAdminCategory(node.id, { isActive: !node.isActive });
      onSaved();
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 409) {
        const details = cause.details as { reason?: string; count?: number } | null;
        if (details?.reason === "category_in_use") {
          onFailed(tf("mk.adm.cat_in_use", { N: details.count ?? 0 }));
          return;
        }
      }
      onFailed(t("mk.adm.error"));
    } finally {
      setBusy(false);
    }
  };
  const patch = async (state: CategoryFormState) => {
    setBusy(true);
    try {
      await patchAdminCategory(node.id, {
        nameFull: state.nameFull,
        nameShort: state.nameShort === "" ? undefined : state.nameShort,
        icon: state.icon === "" ? undefined : state.icon,
        kind: state.kind === "" ? undefined : state.kind,
        sort: Number.isInteger(Number(state.sort)) ? Number(state.sort) : undefined,
      });
      setEditing(false);
      onSaved();
    } catch {
      onFailed(t("mk.adm.error"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="admin-market-cat-node" data-main={isMain} data-testid="admin-market-cat-node">
      <div className="admin-market-cat-node__head">
        <span className="admin-market-cat-node__name">
          {node.nameFull}
          {node.nameShort !== null ? ` (${node.nameShort})` : ""}
        </span>
        <span className="admin-market-cat-node__meta">
          {node.icon ?? ""} · {t("mk.adm.cat_sort")}: {node.sort} ·{" "}
          {node.isActive ? t("mk.adm.cat_active") : ""}
        </span>
        <div className="admin-market-actions admin-market-actions--tight">
          <Button
            action="secondary"
            onClick={() => setEditing(current => !current)}
            data-testid="admin-market-cat-edit"
          >
            {t("mk.d.edit")}
          </Button>
          <Button
            action="secondary"
            disabled={busy}
            onClick={() => void toggleActive()}
            data-testid="admin-market-cat-toggle"
          >
            {node.isActive ? t("mk.adm.cat_stop") : t("mk.adm.cat_activate")}
          </Button>
          {isMain ? (
            <Button
              action="secondary"
              onClick={() => onOpenSubForm(node)}
              data-testid="admin-market-cat-add-sub"
            >
              {t("mk.adm.cat_new")}
            </Button>
          ) : null}
        </div>
      </div>
      {editing ? (
        <CategoryForm
          initial={formOf(node)}
          submitting={busy}
          onSubmit={state => void patch(state)}
          testPrefix="admin-market-cat-edit"
        />
      ) : null}
      {isMain ? (
        <div className="admin-market-cat-node__props" data-testid="admin-market-cat-props">
          <p className="admin-market-cat-node__props-title">{t("mk.adm.cat_props")}</p>
          {node.properties.map(property => (
            <PropertyForm
              key={property.id}
              initialName={property.name}
              initialValues={property.values.map(value => value.value).join("، ")}
              submitting={busy}
              testPrefix={`admin-market-prop-${property.id}`}
              onSubmit={(name, values) =>
                patchAdminCategoryProperty(property.id, { name, values })
                  .then(onSaved)
                  .catch(() => onFailed(t("mk.adm.error")))
              }
            />
          ))}
          {node.properties.length < 3 ? (
            <Button
              action="secondary"
              onClick={() => onOpenPropForm(node)}
              data-testid="admin-market-cat-add-prop"
            >
              {t("mk.adm.cat_prop_add")}
            </Button>
          ) : (
            <p className="admin-market-hint">{t("mk.adm.cat_limit_props")}</p>
          )}
        </div>
      ) : null}
    </div>
  );
}

/** تبويب الأقسام — الشجرة والإنشاء (رئيسي وفرعي) والتحرير وخصائصها (عمود واحد). */
export function AdminMarketCategoriesTab() {
  const [phase, setPhase] = useState<Phase>("loading");
  const [tree, setTree] = useState<AdminCategoryNode[]>([]);
  const [failed, setFailed] = useState<string | null>(null);
  /* هدف الإنشاء المفتوح: رئيسي (parentId فارغ) أو فرعي تحت رئيسي —
   * إصلاح كشفته فحوص الخطوة 4: زر «أضف قسماً» الرئيسي كان يغلق النموذج
   * بدل فتحه، فلم يكن إنشاء الرئيسي ممكناً؛ الاسم هنا للسطر التلميحي. */
  const [createTarget, setCreateTarget] = useState<{
    parentId: number | null;
    parentName: string | null;
  } | null>(null);
  const [propParent, setPropParent] = useState<AdminCategoryNode | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    setPhase("loading");
    fetchAdminCategories()
      .then(result => {
        setTree(result.items);
        setPhase("ready");
      })
      .catch(() => {
        setPhase("error");
      });
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const mainsLimitHit = tree.length >= 20;

  const create = async (state: CategoryFormState) => {
    setBusy(true);
    try {
      await postAdminCategory({
        parentId: createTarget?.parentId ?? undefined,
        nameFull: state.nameFull,
        nameShort: state.nameShort === "" ? undefined : state.nameShort,
        icon: state.icon === "" ? undefined : state.icon,
        kind: state.kind === "" ? undefined : state.kind,
        sort: Number.isInteger(Number(state.sort)) ? Number(state.sort) : undefined,
      });
      setCreateTarget(null);
      load();
    } catch {
      setFailed(t("mk.adm.error"));
    } finally {
      setBusy(false);
    }
  };

  const addProperty = async (parent: AdminCategoryNode, name: string, values: string[]) => {
    setBusy(true);
    try {
      await postAdminCategoryProperty(parent.id, { name, values });
      setPropParent(null);
      load();
    } catch {
      setFailed(t("mk.adm.error"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="admin-market-cats" data-testid="admin-market-categories">
      {failed !== null ? (
        <Notice tone="error" data-testid="admin-market-cats-error">
          {failed}
        </Notice>
      ) : null}
      <div className="admin-market-actions" data-testid="admin-market-cats-head">
        <Button
          action="commit"
          disabled={mainsLimitHit || busy}
          onClick={() => setCreateTarget({ parentId: null, parentName: null })}
          data-testid="admin-market-cat-add-main"
        >
          {t("mk.adm.cat_new")}
        </Button>
        {mainsLimitHit ? <p className="admin-market-hint">{t("mk.adm.cat_limit_mains")}</p> : null}
      </div>
      {createTarget !== null ? (
        <div data-testid="admin-market-cat-create">
          <p className="admin-market-hint">
            {createTarget.parentId !== null
              ? `${createTarget.parentName} — ${t("mk.adm.cat_limit_subs")}`
              : t("mk.adm.cat_limit_mains")}
          </p>
          <CategoryForm
            initial={EMPTY_FORM}
            submitting={busy}
            onSubmit={state => void create(state)}
            testPrefix="admin-market-cat-create"
          />
        </div>
      ) : null}
      {phase === "loading" ? (
        <p className="micro-route-loading" role="status">
          {t("mk.adm.loading")}
        </p>
      ) : null}
      {phase === "error" ? (
        <div className="admin-market-error">
          <Notice tone="error">{t("mk.adm.error")}</Notice>
          <Button action="secondary" onClick={() => void load()}>
            {t("mk.adm.retry")}
          </Button>
        </div>
      ) : null}
      {phase === "ready" && tree.length === 0 ? (
        <p className="admin-market-empty" data-testid="admin-market-cats-empty">
          {t("mk.adm.empty")}
        </p>
      ) : null}
      {phase === "ready"
        ? tree.map(main => (
            <div key={main.id} className="admin-market-cat-branch" data-testid="admin-market-cat-branch">
              <CategoryNodeBlock
                node={main}
                isMain
                onSaved={load}
                onFailed={message => setFailed(message)}
                onOpenSubForm={parent =>
                  setCreateTarget({ parentId: parent.id, parentName: parent.nameFull })
                }
                onOpenPropForm={parent => setPropParent(parent)}
              />
              {main.subcategories.length >= 8 ? (
                <p className="admin-market-hint">{t("mk.adm.cat_limit_subs")}</p>
              ) : null}
              {main.subcategories.map(sub => (
                <CategoryNodeBlock
                  key={sub.id}
                  node={sub}
                  isMain={false}
                  onSaved={load}
                  onFailed={message => setFailed(message)}
                  onOpenSubForm={() => {}}
                  onOpenPropForm={() => {}}
                />
              ))}
            </div>
          ))
        : null}
      {propParent !== null ? (
        <div className="admin-market-prop--new" data-testid="admin-market-new-prop">
          <p className="admin-market-hint">{propParent.nameFull}</p>
          <PropertyForm
            initialName=""
            initialValues=""
            submitting={busy}
            testPrefix="admin-market-new-prop"
            onSubmit={(name, values) => void addProperty(propParent, name, values)}
          />
        </div>
      ) : null}
    </div>
  );
}
