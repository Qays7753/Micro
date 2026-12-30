/**
 * أمر «المكونات المحفوظة» (31/12/2026 — م1): سطح HTTP للمكوّنات المحفوظة
 * (`/api/manage-v2/saved-components`) — نمط manageV2Products.ts نفسه: R-17
 * (كتابات مباشرة بلا عمليات)، وحbounds الثقة المشتركة (manageV2Shared.ts):
 * مشروع المتصل نفسه (R-24)، وقارئ JSON المشترك (SRV-02)، وخريطة §11 → 400.
 *
 * Idempotency (R-25 بنمط المنتج): الحفظ مفتاحه المعرّف الذي يولّده العميل —
 * إعادة الإرسال تحدّث الصف نفسه (idempotent بالبناء). تفرد الاسم بين
 * الفعّالة بعد التطبيع العربي رفض واضح على حقل الاسم (E-SAVED-COMPONENT-NAME
 * → 400 e-saved-component-name مع field: "name").
 */
import { HttpError } from "../http.ts";
import { authedRoute } from "../routes.ts";
import type { ApiRouter } from "../router.ts";
import {
  findOrCreateSavedComponent,
  listSavedComponents,
  saveSavedComponent,
  setSavedComponentArchived,
  SavedComponentNotFound,
} from "../application/manage/savedComponents.js";
import { jsonResponse, projectRead, projectWrite, toHttpError } from "./manageV2Shared.ts";

export function registerManageV2SavedComponentRoutes(router: ApiRouter): void {
  // Save (create or update) one saved component — the client-generated id is
  // the idempotency key (the products' R-25 posture).
  router.post(
    "api/manage-v2/saved-components",
    authedRoute(async (ctx, auth) => {
      const { sql, projectId, body } = await projectWrite(ctx, auth);
      try {
        const savedComponent = await saveSavedComponent(sql, {
          projectId,
          savedComponentId: body.savedComponentId,
          name: body.name,
          ...(body.unitLabel === undefined ? {} : { unitLabel: body.unitLabel }),
          costFils: body.costFils,
          /* م4: خيار «عدّله وحدّث المنتجات» ومعرّف الجهاز الآخر للتعارض —
           * كلاهما اختياري من جسم JSON غير مطبوع فلا يمر شكل غير صحيح
           * بصمتًا (تحقق الوحدة نفسه يرفضه). */
          ...(typeof body.updateProducts === "boolean" ? { updateProducts: body.updateProducts } : {}),
          ...(typeof body.expectedUpdatedAt === "string"
            ? { expectedUpdatedAt: body.expectedUpdatedAt }
            : {}),
        });
        return jsonResponse({ savedComponent });
      } catch (error) {
        if (error instanceof SavedComponentNotFound) {
          throw new HttpError(404, "not_found", { surface: "manage_v2_saved_component" });
        }
        toHttpError(error);
      }
    }),
  );

  // م3 (أمر «المكونات المحفوظة»): «احفظه في مكوناتي» من الصف الحر داخل
  // محرر المنتج — find-or-create بالاسم: الموجود الفعّال يُرجع كما هو (لا
  // يُنشأ ثانٍ)، والجديد يُنشئ بقيم الصف. نفس حدود الثقة (R-24).
  router.post(
    "api/manage-v2/saved-components/find-or-create",
    authedRoute(async (ctx, auth) => {
      const { sql, projectId, body } = await projectWrite(ctx, auth);
      try {
        const savedComponent = await findOrCreateSavedComponent(sql, {
          projectId,
          savedComponentId: body.savedComponentId,
          name: body.name,
          ...(body.unitLabel === undefined ? {} : { unitLabel: body.unitLabel }),
          costFils: body.costFils,
        });
        return jsonResponse({ savedComponent });
      } catch (error) {
        if (error instanceof SavedComponentNotFound) {
          throw new HttpError(404, "not_found", { surface: "manage_v2_saved_component" });
        }
        toHttpError(error);
      }
    }),
  );

  // Archive / unarchive (R-17: a plain update — no product, no order changes).
  router.post(
    "api/manage-v2/saved-components/archive",
    authedRoute(async (ctx, auth) => {
      const { sql, projectId, body } = await projectWrite(ctx, auth);
      try {
        const savedComponent = await setSavedComponentArchived(sql, {
          projectId,
          savedComponentId: body.savedComponentId,
          archived: body.archived,
        });
        return jsonResponse({ savedComponent });
      } catch (error) {
        if (error instanceof SavedComponentNotFound) {
          throw new HttpError(404, "not_found", { surface: "manage_v2_saved_component" });
        }
        toHttpError(error);
      }
    }),
  );

  // The list: active and archived, each with its usage count (§ D-5 — the
  // count of products using it, computed on the server).
  router.get(
    "api/manage-v2/saved-components",
    authedRoute(async (ctx, auth) => {
      const { sql, projectId } = await projectRead(ctx, auth);
      return jsonResponse(await listSavedComponents(sql, projectId));
    }),
  );
}
