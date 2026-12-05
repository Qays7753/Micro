/**
 * G-01 «كيف تريد استعمال Micro؟» (خطة التسليم 3أ — المواصفة §6/G-01):
 * يعرف التطبيق دور المستخدم من أول مرة. «لدي مشروع» يذهب لمسار المشروع
 * الموجود، و«سائق» إلى D-01، و«الاثنان» إلى مسار المشروع ثم D-01.
 *
 * §0.1: المنطق الآن والشكل لاحقاً — أبسط شكل يؤدي الوظيفة (radio بثلاثة
 * صفوف بعنوان وشرح)، وكل نص من الكتالوج حصراً. الدخول إليها من إعدادات
 * الواجهة وتبديل الواجهة (G-04 يُشبك مع إشعارات كل واجهة في 3ب+).
 */
import { useState } from "react";
import { useLocation } from "wouter";
import { Button } from "@/components/primitives";
import { t } from "@/application/delivery/strings";

type Role = "project" | "driver" | "both";

export function DriverChooseRolePage() {
  const [, navigate] = useLocation();
  const [role, setRole] = useState<Role | null>(null);

  const next = () => {
    if (role === null) return;
    if (role === "project") navigate("/");
    else if (role === "driver") navigate("/v2/driver/apply");
    else navigate("/v2/driver/apply");
  };

  const options: { value: Role; title: string; sub: string }[] = [
    { value: "project", title: t("g01.option_project"), sub: t("g01.option_project_sub") },
    { value: "driver", title: t("g01.option_driver"), sub: t("g01.option_driver_sub") },
    { value: "both", title: t("g01.option_both"), sub: t("g01.option_both_sub") },
  ];

  return (
    <section className="micro-dl-page" data-testid="g01-choose-role" aria-labelledby="g01-title">
      <h1 id="g01-title" className="micro-dl-page-title">
        {t("g01.title")}
      </h1>
      <p className="micro-dl-body">{t("g01.body")}</p>
      <div role="radiogroup" aria-label={t("g01.title")} className="micro-dl-stack">
        {options.map(option => (
          <label key={option.value} className="micro-dl-option">
            <input
              type="radio"
              name="g01-role"
              value={option.value}
              checked={role === option.value}
              onChange={() => setRole(option.value)}
              data-testid={`g01-option-${option.value}`}
            />
            <span>
              <span className="micro-dl-option-title">{option.title}</span>
              <span className="micro-dl-option-sub">{option.sub}</span>
            </span>
          </label>
        ))}
      </div>
      <Button block disabled={role === null} onClick={next} data-testid="g01-continue">
        {t("g01.continue")}
      </Button>
    </section>
  );
}

export default DriverChooseRolePage;
