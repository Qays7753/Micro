/**
 * A-12 «الوثائق» (خطة التسليم 4أ — المواصفة §10/A-12): قسمان — «منتهية»
 * بعنوان بشارة، و«تنتهي خلال 30 يوماً» الأقرب أولاً؛ صف لكل وثيقة:
 * السائق واسم الوثيقة (فئة الدليل الخام — الدليل له فهرسته لاحقًا
 * مع مكتبة التصميم §0.1) والتاريخ؛ والضغط يفتح A-06 على «الملف»؛
 * لا إيقاف تلقائي [الكونسبت §12].
 */
import { useCallback, useEffect, useState } from "react";
import { DeliveryLoadingState } from "@/components/delivery/PageStates";
import { useLocation } from "wouter";
import { Button, EmptyState } from "@/components/primitives";
import { t } from "@/application/delivery/strings";
import {
  fetchAdminDocuments,
  type DeliveryV2DriverDocumentRow as DriverDocumentRow,
} from "@/application/delivery";
import { businessDateFromTimestamp, formatLocalDate } from "@/presentation/formatters";

export function AdminDocumentsPage() {
  const [, navigate] = useLocation();
  const [rows, setRows] = useState<DriverDocumentRow[] | null>(null);
  const [failed, setFailed] = useState(false);

  const reload = useCallback(() => {
    fetchAdminDocuments()
      .then(result => setRows(result))
      .catch(() => setFailed(true));
  }, []);
  useEffect(reload, [reload]);

  if (failed) {
    return (
      <section className="micro-dl-page" data-testid="a12-error">
        <EmptyState
          title={t("v2.error.title")}
          action={<Button onClick={() => window.location.reload()}>{t("v2.error.action")}</Button>}
        />
      </section>
    );
  }
  /* M-23 (أمر phase4-final): التحميل ليس شاشة بيضاء — مكوّن التحميل القائم. */
  if (rows === null) {
    return <DeliveryLoadingState />;
  }

  const expired = rows.filter(row => row.expired);
  const expiring = rows.filter(row => !row.expired);

  const rowOf = (row: DriverDocumentRow) => (
    <li key={row.evidenceId} data-testid="a12-row">
      <button
        type="button"
        className="micro-dl-task-row"
        onClick={() => navigate(`/admin/delivery/drivers/${row.driverProfileId}`)}
      >
        <span className="micro-dl-body-strong">
          {row.driverName}
          {row.driverNo !== null ? ` · ${row.driverNo}` : ""}
        </span>
        <span className="micro-dl-caption">
          {/* 4ج (الجزء 15 «النصوص»/§0.5): التاريخ عبر النواة الكنونية لا toLocale المحلية. */}
          {row.category} ·{" "}
          {formatLocalDate(businessDateFromTimestamp(new Date(row.expiresAt).toISOString())) ?? "—"}
        </span>
      </button>
    </li>
  );

  return (
    <section className="micro-dl-page" data-testid="a12-documents">
      <h1 className="micro-dl-page-title">{t("a12.title")}</h1>
      {rows.length === 0 ? <p className="micro-dl-body">{t("a12.empty")}</p> : null}
      {expired.length > 0 ? (
        <section aria-label={t("a12.expired")} data-testid="a12-expired">
          <h2 className="micro-dl-section-title">
            {t("a12.expired")} ({expired.length})
          </h2>
          <ul className="micro-dl-plain-list">{expired.map(rowOf)}</ul>
        </section>
      ) : null}
      {expiring.length > 0 ? (
        <section aria-label={t("a12.expiring")} data-testid="a12-expiring">
          <h2 className="micro-dl-section-title">{t("a12.expiring")}</h2>
          <ul className="micro-dl-plain-list">{expiring.map(rowOf)}</ul>
        </section>
      ) : null}
    </section>
  );
}

export default AdminDocumentsPage;
