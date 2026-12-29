/**
 * M5.2 (UX P-12 «العودة بعد الانقطاع: الطلبات المتأخرة» + §7.2): يكمّل من
 * وضعه الحالي بدون ما يحس إنه عم يتحاسب — بطاقة لكل طلب متأخر: اسم العميل ·
 * وصف أول بند · تاريخ التسليم المخطط · المدفوع، بثلاثة أزرار بنفس الوزن
 * (تم التسليم / أُلغي / ما زال قائماً)، بلا شارة «متأخر» وبلا ألوان تحذير،
 * وبعد الإجابة تنطوي البطاقة بحالتها الجديدة st.*.
 *
 * «لاحقاً» متاح دائمًا أعلى الصفحة (بطاقة العودة تبقى في P-10 حتى الإكمال —
 * G-11). «تم التسليم»/«أُلغي» يفتحان P-70/P-73 بوجهة رجوع هذه الصفحة
 * (?from=) فيكمل المستخدم رحلة العودة بعد الإجابة (رحلة 3.9). ما في طلبات
 * متأخرة: الصفحة ما بتبين — التوجيه يقفز لـP-13 مباشرة (وجملة
 * r.absence_intro تنتقل لأولها).
 */
import { useCallback, useEffect, useState } from "react";
import { useLocation } from "wouter";
import { Button } from "@/components/primitives";
import { OrderRow, paidOfText } from "@/components/manage/OrderRow";
import { t } from "@/application/manage/strings";
import { fill, formatDateR21 } from "@/application/manage/presentation";
import {
  fetchManageProject,
  fetchManageSaleRows,
  type ProjectStateResponse,
  type SaleRow,
} from "@/application/manage/api";
import {
  pruneReturnFlowAnswers,
  readReturnFlowAnswers,
  returnBalancesAnswersKey,
  returnOrdersAnswersKey,
  saveReturnFlowAnswers,
} from "@/application/manage/returnFlow";

export default function ReturnOrdersPage() {
  const [, navigate] = useLocation();
  const [project, setProject] = useState<ProjectStateResponse | null>(null);
  const [rows, setRows] = useState<SaleRow[] | null>(null);
  /* البطاقات المنطوية بعد الإجابة (P-12 بند 4) — محفوظة بحدث الانقطاع
   * (#31: فتح صفحة أخرى والرجوع لا يعيد البطاقة؛ الخادم مصدر الحقيقة
   * لما زال متأخراً فعلاً). */
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  const load = useCallback(async () => {
    const [projectState, saleRows] = await Promise.all([fetchManageProject(), fetchManageSaleRows()]);
    /* #31 (المرحلة 2-ج): تنظيف مفاتيح الأحداث الأخرى/المنتهية، وقراءة
     * إجابات هذا الحدث من تخزين الجلسة. */
    pruneReturnFlowAnswers(
      ...(projectState.openAbsence === null
        ? []
        : [
            returnOrdersAnswersKey(projectState.openAbsence.startedOn),
            returnBalancesAnswersKey(projectState.openAbsence.startedOn),
          ]),
    );
    if (projectState.openAbsence !== null) {
      setCollapsed(readReturnFlowAnswers(returnOrdersAnswersKey(projectState.openAbsence.startedOn)));
    }
    setProject(projectState);
    setRows(saleRows.sales);
  }, []);

  useEffect(() => {
    load().catch(() => {
      /* انقطاع/غياب مشروع: عودة للفتح الصادقة. */
      navigate("/");
    });
  }, [load, navigate]);

  /* #44 (المرحلة 2-ب): التحويل التلقائي عند نهاية البطاقات كان أثناء
   * الرسم — يضيف صفحة للسجل فيرجّع زر الرجوع إلى صفحة تُحوّل من جديد
   * (لفّة)، ويحذّر React من التنقل أثناء الرسم. صار داخل useEffect ومع
   * replace: السطر الحالي يُستبدل لا يُضاف، فضغطة رجوع واحدة تعود لما
   * قبل صفحات العودة. */
  const overdueRows = rows?.filter(row => row.status === "overdue") ?? [];
  const openCards = overdueRows.filter(row => collapsed[row.id] !== true);
  useEffect(() => {
    if (rows === null || openCards.length > 0) return;
    navigate(overdueRows.length === 0 ? "/manage/return/balances" : "/manage/return/balances?seen=1", {
      replace: true,
    });
  }, [rows, openCards.length, overdueRows.length, navigate]);

  if (rows === null || project === null) {
    return (
      <div className="micro-manage-page" aria-busy="true">
        <span className="micro-manage-page__loading" />
      </div>
    );
  }

  /* ما في طلبات متأخرة: الصفحة ما بتبين — الجملة تنتقل لأول P-13.
   * أما بعد الإجابة على كل البطاقات: تقدّم تلقائي لـP-13 وقد بينت P-12
   * (بلا جملة المقدمة — ?seen=1). التحويل نفسه في useEffect أعلاه (#44). */
  if (openCards.length === 0) {
    return (
      <div className="micro-manage-page" aria-busy="true">
        <span className="micro-manage-page__loading" />
      </div>
    );
  }

  return (
    <div className="micro-manage-page" dir="rtl">
      {/* «لاحقاً» دائمًا أعلى الصفحة (P-12) — بطاقة إكمال العودة تبقى (G-11). */}
      <header className="micro-manage-head">
        <h1 className="micro-manage-head__title">
          {fill("r.absence_intro", {
            days: String(project.openAbsence?.daysSinceLastRecord ?? 0),
          })}
        </h1>
        <Button action="quiet" onClick={() => navigate("/")}>
          {t("a.later")}
        </Button>
      </header>

      <section className="micro-manage-section">
        <h2 className="micro-manage-section__title">{t("s.overdue_orders")}</h2>
        <div className="micro-manage-rows">
          {overdueRows.map(row =>
            collapsed[row.id] === true ? (
              /* بعد الإجابة: البطاقة تنطوي وتبين حالتها st.* (بند 4). */
              <div key={row.id} className="micro-manage-row micro-manage-row--card">
                <OrderRow
                  saleId={row.id}
                  customerName={row.customerName}
                  titleText={row.titleText}
                  firstLineDescription={row.firstLineDescription}
                  status={row.status}
                  paidText={paidOfText(row, "report")}
                />
              </div>
            ) : (
              <div key={row.id} className="micro-manage-row micro-manage-row--card">
                <OrderRow
                  saleId={row.id}
                  customerName={row.customerName}
                  titleText={row.titleText}
                  firstLineDescription={row.firstLineDescription}
                  status={row.status}
                  paidText={paidOfText(row, "report")}
                  plannedText={`${t("f.planned_date")}: ${formatDateR21(row.plannedDeliveryOn)}`}
                  showStatus={false}
                />
                <div className="micro-manage-card__actions">
                  {/* ثلاثة أزرار بنفس الوزن (P-12 بند 3) — ووجهة رجوع هذه
                   * الصفحة فيكمل المستخدم رحلة العودة بعد P-70/P-73. */}
                  <Button
                    action="secondary"
                    onClick={() =>
                      navigate(
                        `/manage/op/deliver/${row.id}?from=${encodeURIComponent("/manage/return/orders")}`,
                      )
                    }
                  >
                    {t("a.deliver")}
                  </Button>
                  <Button
                    action="secondary"
                    onClick={() =>
                      navigate(
                        `/manage/op/cancel-sale/${row.id}?from=${encodeURIComponent("/manage/return/orders")}`,
                      )
                    }
                  >
                    {t("r.cancelled")}
                  </Button>
                  <Button
                    action="secondary"
                    onClick={() => {
                      /* ما زال قائماً: ولا إشي — البطاقة تنطوي بحالتها
                       * وتُحفظ بحدث الانقطاع (#31). */
                      const next = { ...collapsed, [row.id]: true };
                      setCollapsed(next);
                      if (project.openAbsence !== null) {
                        saveReturnFlowAnswers(returnOrdersAnswersKey(project.openAbsence.startedOn), next);
                      }
                    }}
                  >
                    {t("r.still_open")}
                  </Button>
                </div>
              </div>
            ),
          )}
        </div>
      </section>

      <div className="micro-manage-sheet__save">
        <Button action="save" onClick={() => navigate("/manage/return/balances?seen=1")}>
          {t("a.next")}
        </Button>
      </div>
    </div>
  );
}
