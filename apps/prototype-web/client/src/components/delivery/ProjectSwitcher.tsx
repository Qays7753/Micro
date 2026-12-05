/**
 * G-04 — تبديل الواجهة (خطة التسليم 2أ بند 7، المواصفة §6/G-04):
 * ProjectSwitcher — يظهر فقط لمن له أكثر من واجهة (مشروعان، أو مشروع
 * وسائق). المنطق المبني الآن (§0.1 — الشكل لاحقاً مع مكتبة التصميم):
 *  - صف لكل مشروع: الاسم، وتحته «{العدد} بانتظار قرارك» إن وُجد،
 *    والمختار عليه ✓.
 *  - صف «كسائق»: تحته «{العدد} طلبات جديدة»، أو حالته إن لم يُقبل
 *    («تقديمك قيد المراجعة»).
 *  - إن لم يكن سائقاً: صف «قدّم كسائق» يفتح D-01 (يُبنى في 3أ —
 *    المسار يمر onSelect ويُشبك حينها).
 *  - بعد التبديل: تفتح الواجهة على رئيستها وتتذكرها كآخر واجهة —
 *    الذاكرة عبر بيت التفضيلات القائم عند إشباك الشريط (3أ)، لا
 *    localStorage من مكوّن (قاعدة §1/6 في AGENTS).
 *
 * النقطة على الزر حين ينتظر شيء في واجهة أخرى تُشبك مع إشعارات كل
 * واجهة حين تولد الأحداث (3ب+).
 */
import { t, tf } from "@/application/delivery/strings";
import type { DeliveryV2Project } from "@/application/delivery";

export interface ProjectSwitcherProps {
  projects: DeliveryV2Project[];
  /** حالة السائق كما يحسبها الخادم (null = ليس سائقًا). */
  driverStatus: "accepted" | "under_review" | "rejected" | null;
  /** عدد «بانتظار قرارك» لكل واجهة (0 = لا يُعرض السطر). */
  pendingByProject?: Record<string, number>;
  newRequestsCount?: number;
  /** الواجهة النشطة الآن (id مشروع أو "driver"). */
  activeInterface: string;
  onSelectProject: (project: DeliveryV2Project) => void;
  onSelectDriver: () => void;
  onStartDriverApplication: () => void;
}

/** هل للمستخدم أكثر من واجهة؟ — يظهر المبدّل عندها فقط (G-04). */
export function hasMultipleInterfaces(
  projects: DeliveryV2Project[],
  driverStatus: ProjectSwitcherProps["driverStatus"],
): boolean {
  const interfaces = projects.length + (driverStatus === null ? 0 : 1);
  return interfaces > 1;
}

export function ProjectSwitcher({
  projects,
  driverStatus,
  pendingByProject = {},
  newRequestsCount = 0,
  activeInterface,
  onSelectProject,
  onSelectDriver,
  onStartDriverApplication,
}: ProjectSwitcherProps) {
  return (
    <div
      className="micro-project-switcher"
      data-testid="project-switcher"
      role="group"
      aria-label={t("g04.sheet_title")}
    >
      <p className="micro-switcher-title">{t("g04.sheet_title")}</p>
      {projects.map(project => {
        const pending = pendingByProject[project.id] ?? 0;
        return (
          <button
            key={project.id}
            type="button"
            className="micro-switcher-row"
            data-active={activeInterface === project.id ? "true" : "false"}
            data-testid={`switcher-project-${project.ordinal}`}
            onClick={() => onSelectProject(project)}
          >
            <span className="micro-switcher-name">{project.name}</span>
            {pending > 0 ? (
              <span className="micro-switcher-sub">{tf("g04.pending_count", { العدد: pending })}</span>
            ) : null}
            {activeInterface === project.id ? <span aria-hidden="true">✓</span> : null}
          </button>
        );
      })}
      {driverStatus === null ? (
        <button
          type="button"
          className="micro-switcher-row micro-switcher-cta"
          data-testid="switcher-become-driver"
          onClick={onStartDriverApplication}
        >
          {t("g04.become_driver")}
        </button>
      ) : (
        <button
          type="button"
          className="micro-switcher-row"
          data-active={activeInterface === "driver" ? "true" : "false"}
          data-testid="switcher-driver"
          onClick={onSelectDriver}
        >
          <span className="micro-switcher-name">{t("g04.driver_row")}</span>
          {driverStatus === "accepted" ? (
            newRequestsCount > 0 ? (
              <span className="micro-switcher-sub">
                {tf("g04.driver_row_requests", { العدد: newRequestsCount })}
              </span>
            ) : null
          ) : (
            <span className="micro-switcher-sub">{t("g04.driver_row_under_review")}</span>
          )}
          {activeInterface === "driver" ? <span aria-hidden="true">✓</span> : null}
        </button>
      )}
    </div>
  );
}
