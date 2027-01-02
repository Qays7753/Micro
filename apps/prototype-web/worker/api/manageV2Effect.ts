/**
 * أمر أساس القالب 2/1/2027 (البند 1): مسار الأثر — قراءة فقط.
 *
 * POST /api/manage-v2/effect/:save بجسم الحفظ نفسه حرفياً (الاسم بعد
 * /effect/ هو اسم مسار الحفظ، مثل expense أو cancel-sale). يجيب بما سيتغير
 * لو حُفظ الجسم الآن: كل صندوق، وصافي الربح، وما لك وما عليك لكل شخص،
 * وباقي الطلب وحالته — وما تغيّر وحده يُرجع.
 *
 * العقد: المحرك واحد — الفعل الحقيقي نفسه (manageV2Saves.ts) يُشغَّل داخل
 * معاملة تُرجَع دائماً (application/manage/effect.ts)، فلا تُكتب عملية ولا
 * حجوزات تكرار ولا أسطر تدقيق، والعملية المرفوضة تعيد الرفض نفسه الذي
 * يعيده الحفظ الحقيقي (نفس رمز §11 ونفس الحالة). الثقة ككل كتابة: مشروع
 * المتصل وحده (R-24 عبر projectWrite)، وحارس حساب الإدارة قبل قراءة الجسم.
 */
import { authedRoute } from "../routes.ts";
import type { ApiRouter } from "../router.ts";
import { HttpError } from "../http.ts";
import { previewEffect } from "../application/manage/effect.ts";
import { jsonResponse, projectWrite, toHttpError } from "./manageV2Shared.ts";
import { isManageSaveKind, MANAGE_SAVES } from "./manageV2Saves.ts";

/** في سلسلة: جسم خطوة لاحقة يشير إلى الطلب الذي أنشأته الخطوة الأولى. */
export const CHAIN_CREATED_SALE = "$created";
export const CHAIN_MAX_STEPS = 4;

function createdSaleIdOf(result: unknown): string | null {
  /* نتيجة الحفظ كما يعيدها السجل: { outcome, result: { data: { saleId } } }. */
  const nested = (result as { result?: { data?: { saleId?: unknown } } } | null)?.result;
  const data = nested?.data ?? (result as { data?: { saleId?: unknown } } | null)?.data;
  const id = data?.saleId;
  return typeof id === "string" || typeof id === "number" ? String(id) : null;
}

export function registerManageV2EffectRoute(router: ApiRouter): void {
  router.post(
    "api/manage-v2/effect/:save",
    authedRoute(async (ctx, auth) => {
      const kind = ctx.params.save;
      if (!isManageSaveKind(kind)) {
        throw new HttpError(400, "bad_request", { field: "save" });
      }
      const { sql, projectId, body, createdByAccountId, today } = await projectWrite(ctx, auth);
      try {
        return jsonResponse(
          await previewEffect(sql, {
            projectId,
            today,
            run: tx => MANAGE_SAVES[kind](tx, { projectId, createdByAccountId, today, body }),
          }),
        );
      } catch (error) {
        toHttpError(error);
      }
    }),
  );

  /* سلسلة حفظ (نموذج البيع «حفظ فقط»: إنشاء ثم دفعة مقدمة ثم تكلفة توصيل —
   * ثلاثة طلبات حقيقية بمفاتيح تكرار مستقلة): الأثر المركّب يُحسب بتشغيل
   * الخطوات كلها بالترتيب نفسه داخل معاملة الأثر الواحدة، فالفرق المعلن هو
   * فرق السلسلة كاملة لا مجموع آثار منفصلة (قد تلمس خطوتان الصندوق نفسه).
   * جسم خطوة لاحقة يضع saleId = "$created" ليأخذ معرّف طلب الخطوة الأولى. */
  router.post(
    "api/manage-v2/effect-chain",
    authedRoute(async (ctx, auth) => {
      const { sql, projectId, body, createdByAccountId, today } = await projectWrite(ctx, auth);
      const rawSteps = body.steps;
      if (!Array.isArray(rawSteps) || rawSteps.length === 0 || rawSteps.length > CHAIN_MAX_STEPS) {
        throw new HttpError(400, "bad_request", { field: "steps" });
      }
      const steps = rawSteps.map(raw => {
        const step = raw as { kind?: unknown; body?: unknown } | null;
        if (
          step === null ||
          !isManageSaveKind(step.kind) ||
          typeof step.body !== "object" ||
          step.body === null
        ) {
          throw new HttpError(400, "bad_request", { field: "steps" });
        }
        return { kind: step.kind, body: step.body as Record<string, unknown> };
      });
      try {
        return jsonResponse(
          await previewEffect(sql, {
            projectId,
            today,
            run: async tx => {
              let createdSaleId: string | null = null;
              let last: unknown = null;
              for (const step of steps) {
                const stepBody = { ...step.body };
                if (stepBody.saleId === CHAIN_CREATED_SALE) {
                  if (createdSaleId === null) throw new HttpError(400, "bad_request", { field: "saleId" });
                  stepBody.saleId = createdSaleId;
                }
                last = await MANAGE_SAVES[step.kind](tx, {
                  projectId,
                  createdByAccountId,
                  today,
                  body: stepBody,
                });
                const created = createdSaleIdOf(last);
                if (created !== null) createdSaleId = created;
              }
              return last;
            },
          }),
        );
      } catch (error) {
        toHttpError(error);
      }
    }),
  );
}
