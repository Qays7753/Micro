/**
 * لوحة الإدارة — فرع الإدارة في الموجّه (أ.3 بقرار المالك D-010، الخطوة 3):
 * الإطار الإداري (AdminShell) يغلّف مسارات /admin وحدها — الفصل على
 * مستوى الموجّه (MicroRouter.tsx) لا داخل الشاشات، والمسارات العادية
 * تبقى على MicroAppShell كما هي بلا أي تغيير.
 */
import { lazy, Suspense } from "react";
import { Route, Switch } from "wouter";
import { AdminShell } from "@/components/layout/AdminShell";

const AdminPanel = lazy(() => import("@/pages/admin/AdminPanel"));
const AdminSettingsPage = lazy(() => import("@/pages/admin/AdminSettingsPage"));
const AdminAuditPage = lazy(() => import("@/pages/admin/AdminAuditPage"));
const NotFound = lazy(() => import("@/pages/NotFound"));

/** فرع الإدارة في الموجّه: الإطار يغلّف مسارات /admin وحدها. */
export function AdminRouter() {
  return (
    <AdminShell>
      <Suspense fallback={<RouteLoadingState />}>
        <Switch>
          <Route path="/admin" component={AdminPanel} />
          <Route path="/admin/settings" component={AdminSettingsPage} />
          <Route path="/admin/audit" component={AdminAuditPage} />
          <Route component={NotFound} />
        </Switch>
      </Suspense>
    </AdminShell>
  );
}

function RouteLoadingState() {
  return (
    <div className="micro-route-loading" role="status">
      جارٍ فتح المسار…
    </div>
  );
}
