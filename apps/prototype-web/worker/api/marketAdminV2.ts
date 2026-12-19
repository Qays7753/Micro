/**
 * تسجيل نقاط إدارة السوق v2 (سوق Micro — الموجة 7، أمر
 * docs/market/orders/wave-7.md الخطوة 1): كل نقاط شاشة مراجعة السوق تحت
 * /api/admin/market-v2/* — بنمط adminDeliveryGated نفسه (authedRoute +
 * نقطة فحص المدير الواحدة requireAdmin وحدها: لا moduleGated ولا
 * refuseAdminBusinessAction — الإدارة هي الفاعل، بأمر الخطوة 1 حرفياً)،
 * والكتابات command وتُسجَّل في سجل التدقيق إلا قراءة الوثيقة الموقّعة
 * (لا تُسجل — §23.14).
 *
 * المعالجات في ملفاتها المنفصلة بحسب التبويب (marketAdminListingsV2 و
 * Reports وVerification وCategories — فصل الراتشة) والمساعدات المشتركة
 * في marketAdminShared.ts. القواعد في domain/marketAdmin*.ts (مداخل نقية
 * بلا HTTP). لا شيء هنا يلمس شاشة المورد والمشتري ولا نقاط سوق v2
 * القائمة (القاعدة الحاكمة). الموجة 8 (أمر wave-8.md الخطوة 1): الشاشة
 * القديمة وصفوفها حُذفت — هذا هو سطح إدارة السوق الوحيد.
 */

import { command } from "../commands.ts";
import type { ApiRouter } from "../router.ts";
import { adminMarketGated } from "./marketAdminShared.ts";
import {
  adminMarketListingDecision,
  adminMarketListingDetail,
  adminMarketListingSuspend,
  adminMarketListingUnsuspend,
  adminMarketListings,
  adminMarketQueue,
} from "./marketAdminListingsV2.ts";
import {
  adminMarketReportDecision,
  adminMarketReportDetail,
  adminMarketReports,
} from "./marketAdminReportsV2.ts";
import {
  adminMarketVerification,
  adminMarketVerificationDecision,
  adminMarketVerificationDetail,
  adminMarketVerificationDocument,
} from "./marketAdminVerificationV2.ts";
import {
  adminMarketCategories,
  adminMarketCategoryCreate,
  adminMarketCategoryUpdate,
  adminMarketPropertyAdd,
  adminMarketPropertyUpdate,
} from "./marketAdminCategoriesV2.ts";

/** تسجيل نقاط الموجة 7 كلها (نمط adminDeliveryGated نفسه). */
export function registerMarketAdminV2Routes(router: ApiRouter): void {
  /* التبويب الأول: الإعلانات — العدّادات والقوائم والقرار والإيقاف وفكّه. */
  router.get("api/admin/market-v2/queue", adminMarketGated(adminMarketQueue));
  router.get("api/admin/market-v2/listings", adminMarketGated(adminMarketListings));
  router.get("api/admin/market-v2/listings/:id", adminMarketGated(adminMarketListingDetail));
  router.post(
    "api/admin/market-v2/listings/:id/decision",
    command("market-admin-listing-decision", adminMarketGated(adminMarketListingDecision)),
  );
  router.post(
    "api/admin/market-v2/listings/:id/suspend",
    command("market-admin-listing-suspend", adminMarketGated(adminMarketListingSuspend)),
  );
  router.post(
    "api/admin/market-v2/listings/:id/unsuspend",
    command("market-admin-listing-unsuspend", adminMarketGated(adminMarketListingUnsuspend)),
  );
  /* التبويب الثاني: البلاغات — القائمة والتفاصيل والقرار. */
  router.get("api/admin/market-v2/reports", adminMarketGated(adminMarketReports));
  router.get("api/admin/market-v2/reports/:id", adminMarketGated(adminMarketReportDetail));
  router.post(
    "api/admin/market-v2/reports/:id/decision",
    command("market-admin-report-decision", adminMarketGated(adminMarketReportDecision)),
  );
  /* التبويب الثالث: التوثيق — القائمة والتفاصيل والوثيقة الموقّعة والقرار. */
  router.get("api/admin/market-v2/verification", adminMarketGated(adminMarketVerification));
  router.get("api/admin/market-v2/verification/:vendorId", adminMarketGated(adminMarketVerificationDetail));
  router.get(
    "api/admin/market-v2/verification/document/:mediaId",
    adminMarketGated(adminMarketVerificationDocument),
  );
  router.post(
    "api/admin/market-v2/verification/:vendorId/decision",
    command("market-admin-verification-decision", adminMarketGated(adminMarketVerificationDecision)),
  );
  /* التبويب الرابع: الأقسام — الشجرة والإنشاء والتحرير والخصائص (§6.1). */
  router.get("api/admin/market-v2/categories", adminMarketGated(adminMarketCategories));
  router.post(
    "api/admin/market-v2/categories",
    command("market-admin-category-create", adminMarketGated(adminMarketCategoryCreate)),
  );
  router.add(
    "PATCH",
    "api/admin/market-v2/categories/:id",
    command("market-admin-category-update", adminMarketGated(adminMarketCategoryUpdate)),
  );
  router.post(
    "api/admin/market-v2/categories/:id/properties",
    command("market-admin-category-property", adminMarketGated(adminMarketPropertyAdd)),
  );
  router.add(
    "PATCH",
    "api/admin/market-v2/properties/:id",
    command("market-admin-property-update", adminMarketGated(adminMarketPropertyUpdate)),
  );
}
