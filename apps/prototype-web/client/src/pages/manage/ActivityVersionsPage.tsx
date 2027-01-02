/**
 * P-43 «النسخ السابقة» (تدقيق ما بعد التنفيذ M9 — UX §1/§2): صفحة قراءة
 * مستقلة من P-42 «النسخ السابقة»: «كل نسخة سابقة للقراءة بس: نفس محتوى
 * P-42 (1–6) ووقت تسجيلها، من الأحدث للأقدم. الأزرار: رجوع a.back ← P-42».
 *
 * كانت قسمًا داخليًا مختصرًا في P-42 (نوع + تاريخ + مبلغ + اسم فقط) — الآن
 * بطاقة كاملة لكل نسخة بنفس محتوى P-42 (1–6) وطابع تسجيلها الخادمي
 * (createdAtText بتوقيت عمّان). عرض خالص بالكامل: كل نص ورقم من الخادم.
 */
import { useEffect, useState } from "react";
import { useLocation, useParams } from "wouter";
import { Button, Notice } from "@/components/primitives";
import { activityKindText } from "@/components/manage/ActivityRowView";
import { t, type ManageStringKey } from "@/application/manage/strings";
import { fill, formatDateR21 } from "@/application/manage/presentation";
import {
  fetchManageFigures,
  fetchManageFiguresWithoutLists,
  fetchOperationDetails,
  type OperationVersion,
} from "@/application/manage/api";

export default function ActivityVersionsPage() {
  const [, navigate] = useLocation();
  const params = useParams<{ id: string }>();
  const operationId = params.id ?? "";
  const [versions, setVersions] = useState<OperationVersion[] | null>(null);
  const [twoBoxes, setTwoBoxes] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    Promise.all([fetchManageFiguresWithoutLists(), fetchOperationDetails(operationId)])
      .then(([figures, details]) => {
        if (!active) return;
        setTwoBoxes(figures.boxes.filter(box => box.status === "active").length > 1);
        setVersions(details.previousVersions);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [operationId]);

  const backTo = `/manage/activity/${operationId}`;

  if (failed) {
    return (
      <div className="micro-manage-sheet" dir="rtl">
        <div className="micro-manage-sheet__body">
          <Notice tone="error" role="alert">
            {t("e.empty_search")}
          </Notice>
        </div>
        <div className="micro-manage-sheet__save">
          <Button action="secondary" block onClick={() => navigate(backTo)}>
            {t("a.back")}
          </Button>
        </div>
      </div>
    );
  }
  if (versions === null) {
    return (
      <div className="micro-manage-sheet" dir="rtl" aria-busy="true">
        <span className="micro-manage-page__loading" />
      </div>
    );
  }

  /* بطاقة كاملة لكل نسخة: نفس محتوى P-42 (1–6) + وقت تسجيلها. */
  return (
    <div className="micro-manage-page" dir="rtl">
      <header className="micro-manage-head">
        <h1 className="micro-manage-head__title">{t("l.previous_versions")}</h1>
      </header>
      {versions.length === 0 ? (
        <p className="micro-manage-card__line micro-manage-card__line--secondary">{t("e.empty_activity")}</p>
      ) : (
        versions.map(version => (
          <section key={version.operationId} className="micro-manage-card" data-testid="manage-version-card">
            {/* 1. النوع + معدَّلة/ملغاة. 2. التاريخ الفعلي + وقت التسجيل. */}
            <p className="micro-manage-card__line">
              {activityKindText(version)}
              {version.corrected ? ` · ${t("l.edited")}` : ""}
              {version.cancelled ? ` · ${t("l.cancelled_op")}` : ""}
              {version.wentNegative ? ` · ${t("l.went_negative")}` : ""}
              {" · "}
              {formatDateR21(version.effectiveOn)}
            </p>
            <p className="micro-manage-card__line micro-manage-card__line--secondary">
              {`${t("f.registered")}: ${version.createdAtText}`}
            </p>
            {/* 3. المبلغ (+ منها توصيل). */}
            {version.amountText !== null ? (
              <p className="micro-manage-card__line">
                {t("f.amount")}: {version.amountText}
              </p>
            ) : null}
            {version.deliveryCostText !== null ? (
              <p className="micro-manage-card__line micro-manage-card__line--secondary">
                {fill("l.delivery_part", { amount: version.deliveryCostText })}
              </p>
            ) : null}
            {/* 4. الصندوق (صندوقان) أو «من مالي الشخصي». */}
            {version.personalMoney ? (
              <p className="micro-manage-card__line">{t("f.personal_money")}</p>
            ) : twoBoxes && version.boxKind !== null ? (
              <p className="micro-manage-card__line">
                {t("f.box")}: {version.boxKind === "cash" ? t("f.cash") : t("f.account")}
              </p>
            ) : null}
            {/* 5. الاسم أو التصنيف. */}
            {version.name !== null ? (
              <p className="micro-manage-card__line">
                {t("f.name")}: {version.name}
              </p>
            ) : null}
            {version.category !== null ? (
              <p className="micro-manage-card__line">
                {t("f.category")}: {t(version.category as ManageStringKey)}
              </p>
            ) : null}
            {/* 6. الملاحظة. */}
            {version.note !== null ? (
              <p className="micro-manage-card__line micro-manage-card__line--secondary">
                {t("f.note")}: {version.note}
              </p>
            ) : null}
          </section>
        ))
      )}
      <Button action="quiet" onClick={() => navigate(backTo)}>
        {t("a.back")}
      </Button>
    </div>
  );
}
