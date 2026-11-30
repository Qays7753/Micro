/**
 * M5.8 (Manage v2 phase 5 — spec §3.5/§5/§8, UX P-60…P-63): the operation
 * forms' READ routes — phase 5's own route file (the M3.1/M5.7 precedent:
 * one file per surface family, sharing manageV2Shared.ts).
 *
 * All three are READS (nothing persists, no idempotency reservation):
 *  - POST /sale-draft — the sale form's live figures (the suggested final
 *    price, the per-line resolved unit costs, §8's expected profit). A read
 *    WITH a body, the M5.7 reconcile-diff posture: the client's current
 *    draft lines are the query.
 *  - GET /line-suggestions?q= — P-61's picker: the active products matching
 *    (most-used first), the previous free-text descriptions, exactMatch.
 *  - POST /collect-context — P-63's per-name totals of the open lines in
 *    one direction («بقي {amount}» — a server sum) + the locked line.
 */
import { authedRoute } from "../routes.ts";
import type { ApiRouter } from "../router.ts";
import { ammanDateString } from "../clock.ts";
import { readSaleDraftFigures } from "../application/manage/saleDraftRead.js";
import { readDeliverContext } from "../application/manage/deliverContextRead.js";
import { readLineSuggestions } from "../application/manage/lineSuggestionsRead.js";
import { readNameSuggestions } from "../application/manage/nameSuggestionsRead.js";
import { readCollectContext } from "../application/manage/collectContextRead.js";
import { jsonResponse, projectRead, projectWrite, toHttpError } from "./manageV2Shared.ts";

export function registerManageV2FormRoutes(router: ApiRouter): void {
  // M5.8 — P-60/P-62's live figures: a READ with the draft lines as the
  // body (no write, no reservation — the reconcile-diff posture).
  router.post(
    "api/manage-v2/sale-draft",
    authedRoute(async (ctx, auth) => {
      const { sql, projectId, body } = await projectWrite(ctx, auth);
      try {
        return jsonResponse(await readSaleDraftFigures(sql, projectId, body));
      } catch (error) {
        toHttpError(error);
      }
    }),
  );

  // M5.8 — P-61's picker suggestions: read-only, the project is the
  // signed-in caller's own (R-24) — the figures route's posture.
  router.get(
    "api/manage-v2/line-suggestions",
    authedRoute(async (ctx, auth) => {
      const { sql, projectId } = await projectRead(ctx, auth);
      const query = new URL(ctx.request.url).searchParams.get("q") ?? "";
      return jsonResponse(await readLineSuggestions(sql, projectId, query));
    }),
  );

  // Post-execution audit (C-05/R-14): the name fields' «الأسماء السابقة» —
  // one read per form open; the typed-text filter is client-side display.
  router.get(
    "api/manage-v2/name-suggestions",
    authedRoute(async (ctx, auth) => {
      const { sql, projectId } = await projectRead(ctx, auth);
      return jsonResponse(await readNameSuggestions(sql, projectId));
    }),
  );

  // M5.9 — P-70's delivery context: «المبلغ كاملاً» للسعر المرشَّح والتاريخ
  // الفعلي الافتراضي (قراءة بجسم؛ بلا كتابة ولا حجز).
  router.post(
    "api/manage-v2/deliver-context",
    authedRoute(async (ctx, auth) => {
      const { sql, projectId, body } = await projectWrite(ctx, auth);
      try {
        return jsonResponse(await readDeliverContext(sql, projectId, ammanDateString(Date.now()), body));
      } catch (error) {
        toHttpError(error);
      }
    }),
  );

  // M5.8 — P-63's direction context: the per-name open totals + the locked
  // line (a read with a body; no write, no reservation).
  router.post(
    "api/manage-v2/collect-context",
    authedRoute(async (ctx, auth) => {
      const { sql, projectId, body } = await projectWrite(ctx, auth);
      try {
        return jsonResponse(await readCollectContext(sql, projectId, ammanDateString(Date.now()), body));
      } catch (error) {
        toHttpError(error);
      }
    }),
  );
}
