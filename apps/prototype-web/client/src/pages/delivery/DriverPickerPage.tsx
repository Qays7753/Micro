/**
 * O-14 «من يوصّل الطلب؟» (خطة التسليم 4أ — المواصفة §8/O-14): ورقة
 * اختيار سائق من طلبات مانج — «المفضلون» و«استعملتهم مؤخراً» (آخر 5
 * بلا غير المتاحين وبلا المستخدم نفسه — الخادم يحرس)، وcaption «إلى
 * {اسم العميل}، {المنطقة}»؛ القسمان فارغان؟ لا تظهر الصفحة وتفتح
 * O-01 مباشرة؛ اختيار سائق يفتح O-05 بنوع «توصيل لعميل» معبّأ بالمستلم
 * والعنوان من الطلب — **الاسم والعنوان فقط، بلا أي مبلغ** (0.6/O-14).
 *
 * أمر ما قبل الإطلاق 3.2 (SYS-10 + SYS-17): المشروع يعبر الرحلة صريحًا —
 * وصلة O-14 قد تصل بمشروع من سياق سابق فتُحترم حرفيًا (لا تثبيت
 * projects[0] صامتًا)، والدخول المباشر (من مانج حيث لا مشروع) يظهر مبدل
 * المشروع (حتى مشروعين) والحجز و«كل السائقين» يحملان المشروع المختار.
 */
import { useEffect, useState } from "react";
import { useLocation, useSearch } from "wouter";
import { Button, EmptyState } from "@/components/primitives";
import { t, tf } from "@/application/delivery/strings";
import { deliveryMoneyText } from "@/components/delivery/Money";
import {
  fetchDeliveryV2Projects,
  fetchDriverPickList,
  type DeliveryV2Project,
  type DeliveryV2DriverPickRow as DriverPickRow,
} from "@/application/delivery";

export function DriverPickerPage() {
  const [, navigate] = useLocation();
  const params = new URLSearchParams(useSearch());
  /* الاسم والعنوان فقط من طلب مانج (بلا مبالغ — 0.6 حرفيًا). */
  const sale = params.get("sale") ?? "";
  const customerName = params.get("name") ?? "";
  const customerArea = params.get("address") ?? "";
  /* أمر ما قبل الإطلاق 3.2: المشروع الصريح إن وصل عبر الرحلة. */
  const projectParam = params.get("project") ?? "";
  const [phase, setPhase] = useState<"loading" | "error" | "ready">("loading");
  const [list, setList] = useState<{ favorites: DriverPickRow[]; recent: DriverPickRow[] } | null>(null);
  const [projects, setProjects] = useState<DeliveryV2Project[] | null>(null);
  const [projectId, setProjectId] = useState<string | null>(null);
  /* المشروع الواصل صريحًا (موجود فعلًا في قائمة المتصل) — يُحترم بلا مبدل. */
  const [explicitProject, setExplicitProject] = useState(false);

  useEffect(() => {
    fetchDeliveryV2Projects()
      .then(fetched => {
        if (fetched.length === 0) {
          /* M-13 (أمر 27/12/2026 — الخطوة 1): «لا يوجد مشروع» ليس خطأ اتصال
           * — يُفصل عنه: يُوجّه إلى إنشاء المشروع السريع مع تمرير رقم
           * الطلب والاسم (والعنوان فقط إن وصل عنواناً حقيقياً — #22:
           * من المتتبع لا يصل عنوان أصلاً) فلا يضيع ما عبَر من مانج. */
          const carry = new URLSearchParams();
          if (sale.length > 0) carry.set("sale", sale);
          if (customerName.length > 0) carry.set("name", customerName);
          if (customerArea.length > 0) carry.set("address", customerArea);
          const query = carry.toString();
          navigate(`/v2/quick-project${query.length > 0 ? `?${query}` : ""}`);
          return;
        }
        setProjects(fetched);
        const fromUrl = projectParam.length > 0 ? fetched.find(p => p.id === projectParam) : undefined;
        setExplicitProject(fromUrl !== undefined);
        setProjectId(fromUrl !== undefined ? fromUrl.id : fetched[0]!.id);
      })
      .catch(() => setPhase("error")); /* فشل الاتصال وحده — رسالة الاتصال. */
  }, [projectParam, navigate, sale, customerName, customerArea]);

  useEffect(() => {
    if (projectId === null) return;
    setList(null);
    setPhase("loading");
    fetchDriverPickList(projectId)
      .then(result => {
        /* القسمان فارغان؟ لا تظهر الورقة — فتح O-01 مباشرة (المواصفة)
         * والمشروع المختار يرافق الدليل (أمر ما قبل الإطلاق 3.2). */
        if (result.favorites.length === 0 && result.recent.length === 0) {
          navigate(`/v2/directory?project=${projectId}`);
          return;
        }
        setList(result);
        setPhase("ready");
      })
      .catch(() => setPhase("error"));
  }, [projectId, navigate]);

  if (phase === "error") {
    return (
      <section className="micro-dl-page" data-testid="o14-error">
        <EmptyState
          title={t("v2.error.title")}
          action={<Button onClick={() => window.location.reload()}>{t("v2.error.action")}</Button>}
        />
      </section>
    );
  }
  if (phase !== "ready" || list === null) return null;

  const pick = (row: DriverPickRow) =>
    navigate(
      `/v2/booking/new?driver=${row.driverProfileId}&project=${projectId}` +
        `&sale=${encodeURIComponent(sale)}&name=${encodeURIComponent(customerName)}&address=${encodeURIComponent(customerArea)}`,
    );

  const rowOf = (row: DriverPickRow) => (
    <li key={row.driverProfileId} className="micro-dl-row">
      <button type="button" className="micro-dl-row-main" data-testid="o14-row" onClick={() => pick(row)}>
        {row.displayName}
        {row.driverNo !== null ? ` · ${row.driverNo}` : ""}
        {row.routePriceMinor !== null ? ` · ${deliveryMoneyText(row.routePriceMinor, "compact")}` : ""}
      </button>
    </li>
  );

  return (
    <section className="micro-dl-page" data-testid="o14-picker">
      <h1 className="micro-dl-page-title">{t("o14.title")}</h1>
      <p className="micro-dl-caption" data-testid="o14-caption">
        {tf("o14.to_customer", { العميل: customerName, المنطقة: customerArea })}
      </p>
      {/* الدخول المباشر (لا مشروع واصل): مبدل المشروع بدل تثبيت الأول صامتًا —
       * الحجز والدليل يحملان المختار (أمر ما قبل الإطلاق 3.2 / SYS-17). */}
      {projects !== null && !explicitProject ? (
        <label className="micro-dl-field" data-testid="o14-project">
          <span>{t("o14.project")}</span>
          <select value={projectId ?? ""} onChange={e => setProjectId(e.target.value)}>
            {projects.map(project => (
              <option key={project.id} value={project.id}>
                {project.name}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {list.favorites.length > 0 ? (
        <section aria-label={t("o14.favorites")} data-testid="o14-favorites">
          <h2 className="micro-dl-section-title">{t("o14.favorites")}</h2>
          <ul className="micro-dl-plain-list">{list.favorites.map(rowOf)}</ul>
        </section>
      ) : null}
      {list.recent.length > 0 ? (
        <section aria-label={t("o14.recent")} data-testid="o14-recent">
          <h2 className="micro-dl-section-title">{t("o14.recent")}</h2>
          <ul className="micro-dl-plain-list">{list.recent.map(rowOf)}</ul>
        </section>
      ) : null}
      <div className="micro-dl-actions-row">
        <Button
          action="secondary"
          data-testid="o14-all-drivers"
          onClick={() => navigate(`/v2/directory?project=${projectId}`)}
        >
          {t("a01.all_drivers")}
        </Button>
      </div>
    </section>
  );
}

export default DriverPickerPage;
