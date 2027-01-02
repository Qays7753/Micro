/**
 * Manage v2 phase 2, wave G+: HTTP surface for the §5 operations over the
 * new §3 tables — OP-SETUP / OP-ADD-BOX / OP-ADD-PRIOR-BALANCE (M2.5),
 * OP-EXPENSE (M2.6), OP-OWNER-DEPOSIT / OP-OWNER-WITHDRAWAL / OP-TRANSFER
 * (M2.7), OP-COLLECT / OP-PAY (M2.8), OP-WRITE-OFF (M2.9), OP-CORRECT /
 * OP-CANCEL-OPERATION (M2.10); later waves add their operations here. One
 * route file for the whole Manage v2 write surface (`/api/manage-v2/*`);
 * the M2.4 handler owns the transaction and the atomic idempotency.
 *
 * Shape (§14.1 + the M1.6 boundary): the route ONLY adapts HTTP —
 * authenticate, resolve the caller's project (R-24: one project per app
 * account), read Amman today from the clock, run the DOMAIN PLANNER (pure,
 * `src/domain/manage/operations`), and compose its plan with the M2.4
 * handler inside the single transaction. The composition lives HERE
 * (worker side) because the domain must not import worker code. §11
 * rejections map to the error envelope; no Arabic strings (the client maps
 * error codes to catalog text).
 *
 * Trust boundary (binding for every route in this file):
 *  - The TARGET PROJECT is never taken from the request. It is the signed-in
 *    account's own project (R-24); a body `projectId` may only repeat it,
 *    and anything else is the same 404 as "no project" — the surface never
 *    confirms that another project exists.
 *  - Nothing persists before the operation's input is validated: the planner
 *    runs first, so its rejections are plain 400s with no row behind them;
 *    every row the operation needs is written by the handler's ONE
 *    transaction (R-12).
 *  - Bodies go through the shared JSON reader (SRV-02 256 KiB cap).
 */
import postgres from "postgres";
import { ammanDateString, nowMs } from "../clock.ts";
import { dbOf, rawSqlOf } from "../db/db.ts";
import { randomToken } from "../crypto.ts";
import { HttpError, jsonResponse } from "../http.ts";
import { authedRoute } from "../routes.ts";
import { refuseAdminBusinessAction } from "../auth/admin.ts";
import type { ApiRouter } from "../router.ts";
import { planOr400, projectWrite, readBody, requireProject, runPlan, toHttpError } from "./manageV2Shared.ts";
import { ensureAccountProject, validateProjectName } from "../application/delivery/projects.ts";
import type { OperationPlan } from "../../../../src/domain/manage/operations/support.js";
import { planSetup } from "../../../../src/domain/manage/operations/setup.js";
import { planAddBox } from "../../../../src/domain/manage/operations/addBox.js";
import { planAddPriorBalance } from "../../../../src/domain/manage/operations/addPriorBalance.js";
import { planExpense } from "../../../../src/domain/manage/operations/expense.js";
import {
  planOwnerDeposit,
  planOwnerWithdrawal,
} from "../../../../src/domain/manage/operations/ownerMoney.js";
import { planTransfer } from "../../../../src/domain/manage/operations/transfer.js";
import { planCollect } from "../../../../src/domain/manage/operations/collect.js";
import { planPay } from "../../../../src/domain/manage/operations/pay.js";
import { planWriteOff } from "../../../../src/domain/manage/operations/writeOff.js";
import { planCorrect } from "../../../../src/domain/manage/operations/correct.js";
import { planCancelOperation } from "../../../../src/domain/manage/operations/cancelOperation.js";
import { computeManageFigures } from "../application/manage/readModel.js";

/* M3.1: the shared plumbing (readBody, requireProject, toHttpError,
 * planOr400, runPlan, projectWrite — the exact code this file used to carry)
 * moved verbatim to api/manageV2Shared.ts when phase 3's route files began;
 * every M2.x route below uses it through the imports above. */

export function registerManageV2Routes(router: ApiRouter): void {
  router.post(
    "api/manage-v2/setup",
    authedRoute(async (ctx, auth) => {
      /* M-04 (المرحلة 1 — أمر المالك 25/12/2026): الإعداد لا يمر من
       * projectWrite (يبني المشروع بنفسه) فحارسه هنا قبل قراءة الجسم —
       * 403 admin_account_no_business بسطر تدقيق denied ولا يُنشأ صف
       * project؛ المستخدم العادي لا يتأثر (اختبار لكل نقطة كتابة
       * رئيسية في manage.v2.adminGuard.test.ts). */
      await refuseAdminBusinessAction(
        ctx.env.DB,
        auth,
        { action: "setup", objectType: "project", route: "/api/manage-v2/setup" },
        nowMs(),
      );
      const sql = rawSqlOf(ctx.env);
      const body = await readBody(ctx.request);
      /* مراجعة الكود على PR #479 (الخطأ 3): الاسم يُفحص بالقاعدة نفسها
       * (validateProjectName 2–80) قبل أي حفظ — الاسم القصير كان يمر من
       * المخطط (non-empty فقط) فيُحفظ الإعداد المالي كله قبل أن يرفضه
       * الربط؛ الرمز E-NAME-REQUIRED نفسه للنص الموجود عند العميل. */
      if (typeof body.projectName === "string") {
        try {
          validateProjectName(body.projectName);
        } catch {
          throw new HttpError(400, "e-name-required", { code: "E-NAME-REQUIRED", field: "name" });
        }
      }
      const today = ammanDateString(Date.now());
      const buildPlan = (projectId: string): OperationPlan =>
        planSetup({
          projectId,
          createdByAccountId: auth.identityId,
          requestId: body.requestId,
          today,
          projectName: body.projectName,
          boxes: body.boxes,
        });

      // OP-SETUP brings the project into being (R-24: one project per app
      // account). The order is the guarantee that an invalid first setup
      // strands nobody — nothing persists before the input has validated:
      //   1. the plan validates (a §11 rejection is a plain 400, no row);
      //   2. the project row is created. The account's existing project is
      //      reused, so a retried request replays (T55) and a project left
      //      without boxes by an aborted first setup is completed; the row
      //      must exist before the transaction because the handler's
      //      idempotency reservation references it;
      //   3. the handler writes the operation, the boxes and the Q1 entries.
      const own = await sql`SELECT id FROM project WHERE owner_account_id = ${auth.identityId}`;
      let projectId = own.length > 0 ? String((own[0] as { id: string }).id) : crypto.randomUUID();
      let plan = planOr400(() => buildPlan(projectId));
      if (own.length === 0) {
        const projectName = (plan.write.payload as { projectName: string }).projectName;
        const inserted = await sql`INSERT INTO project (id, name, owner_account_id, created_at)
                                  VALUES (${projectId}, ${projectName}, ${auth.identityId}, now())
                                  ON CONFLICT (owner_account_id) DO NOTHING
                                  RETURNING id`;
        if (inserted.length === 0) {
          // A concurrent first setup for this account won the slot: go on
          // with ITS project (a duplicate request then replays or hits the
          // R-9 live check inside the transaction).
          const winner = await sql`SELECT id FROM project WHERE owner_account_id = ${auth.identityId}`;
          projectId = String((winner[0] as { id: string }).id);
          plan = buildPlan(projectId);
        }
      }
      const outcome = await runPlan(sql, plan);
      /* M-06 (أمر 27/12/2026 — القرار 1 المعتمد، DOC-054): إعداد مانج
       * يستدعي الدالة الواحدة نفسها — يُضمن وجود المشروع المشترك للحساب
       * (network_project) ووصل الجدولين بـmanage_project_id (هوية واسم
       * حصراً — لا مبلغ ولا حالة؛ قرار 14). فشلها لا يفشل الإعداد المالي
       * نفسه: المشروع الموصول يُطلب في مرة تالية (التكرار آمن). */
      try {
        await ensureAccountProject(
          dbOf(ctx.env),
          auth.identityId,
          String((plan.write.payload as { projectName: string }).projectName),
          nowMs(),
          randomToken,
        );
      } catch (error) {
        /* مراجعة الكود على PR #479 (الخطأ 3): عزل فشل الربط بعد الحفظ كما
         * يقول تعليق M-06 أعلاه — لا يُفشل الإعداد المالي؛ يُسجل باسم
         * الخطأ بلا بيانات شخصية والموصول يُطلب في مرة تالية. */
        const errorName = error instanceof Error ? error.name : typeof error;
        console.error(`manage setup link_project failed name=${errorName}`);
      }
      // The client needs the project id its account now owns (subsequent
      // operations address it) — carried on the setup response, not
      // re-queried by the client from any list.
      return jsonResponse({ ...outcome, projectId });
    }),
  );

  router.post(
    "api/manage-v2/add-box",
    authedRoute(async (ctx, auth) => {
      const { sql, projectId, body, createdByAccountId, today } = await projectWrite(ctx, auth);
      const plan = planOr400(() =>
        planAddBox({
          projectId,
          createdByAccountId,
          requestId: body.requestId,
          today,
          kind: body.kind,
          opening: body.opening,
        }),
      );
      return jsonResponse(await runPlan(sql, plan));
    }),
  );

  router.post(
    "api/manage-v2/add-prior-balance",
    authedRoute(async (ctx, auth) => {
      const { sql, projectId, body, createdByAccountId, today } = await projectWrite(ctx, auth);
      const plan = planOr400(() =>
        planAddPriorBalance({
          projectId,
          createdByAccountId,
          requestId: body.requestId,
          today,
          direction: body.direction,
          counterpartyName: body.counterpartyName,
          amountFils: body.amountFils,
          originOn: body.originOn,
        }),
      );
      return jsonResponse(await runPlan(sql, plan));
    }),
  );

  // M2.6 — OP-EXPENSE (§5). The planner needs live state (the box the
  // payment leaves): it is resolved inside the handler's transaction; a box
  // that is not active answers E-BOX-STATE here like any §11 rejection.
  router.post(
    "api/manage-v2/expense",
    authedRoute(async (ctx, auth) => {
      const { sql, projectId, body, createdByAccountId, today } = await projectWrite(ctx, auth);
      const plan = planOr400(() =>
        planExpense({
          projectId,
          createdByAccountId,
          requestId: body.requestId,
          today,
          amountFils: body.amountFils,
          deliveryCostFils: body.deliveryCostFils,
          category: body.category,
          payment: body.payment,
          source: body.source,
          supplierName: body.supplierName,
          effectiveOn: body.effectiveOn,
          note: body.note,
          /* الجزء 3 (PS-3/PS-4): مرجع الدفعة من «دفعت» أو اختيار PS-11 —
           * يُغلق داخل معاملة العملية نفسها. */
          ...(body.paymentOccurrence === undefined
            ? {}
            : { paymentOccurrence: body.paymentOccurrence as never }),
        }),
      );
      return jsonResponse(await runPlan(sql, plan));
    }),
  );

  // M2.7 — OP-OWNER-DEPOSIT / OP-OWNER-WITHDRAWAL / OP-TRANSFER (§5).
  // The planners need live state (the box a movement touches): it is
  // resolved inside the handler's transaction; a box that is not active
  // answers E-BOX-STATE here like any §11 rejection.
  router.post(
    "api/manage-v2/owner-deposit",
    authedRoute(async (ctx, auth) => {
      const { sql, projectId, body, createdByAccountId, today } = await projectWrite(ctx, auth);
      const plan = planOr400(() =>
        planOwnerDeposit({
          projectId,
          createdByAccountId,
          requestId: body.requestId,
          today,
          amountFils: body.amountFils,
          box: body.box,
          source: body.source,
          effectiveOn: body.effectiveOn,
          ...(body.note === undefined ? {} : { note: body.note }),
        }),
      );
      return jsonResponse(await runPlan(sql, plan));
    }),
  );

  router.post(
    "api/manage-v2/owner-withdrawal",
    authedRoute(async (ctx, auth) => {
      const { sql, projectId, body, createdByAccountId, today } = await projectWrite(ctx, auth);
      const plan = planOr400(() =>
        planOwnerWithdrawal({
          projectId,
          createdByAccountId,
          requestId: body.requestId,
          today,
          amountFils: body.amountFils,
          box: body.box,
          type: body.type,
          effectiveOn: body.effectiveOn,
          ...(body.note === undefined ? {} : { note: body.note }),
        }),
      );
      return jsonResponse(await runPlan(sql, plan));
    }),
  );

  router.post(
    "api/manage-v2/transfer",
    authedRoute(async (ctx, auth) => {
      const { sql, projectId, body, createdByAccountId, today } = await projectWrite(ctx, auth);
      const plan = planOr400(() =>
        planTransfer({
          projectId,
          createdByAccountId,
          requestId: body.requestId,
          today,
          fromBox: body.fromBox,
          toBox: body.toBox,
          amountFils: body.amountFils,
          effectiveOn: body.effectiveOn,
        }),
      );
      return jsonResponse(await runPlan(sql, plan));
    }),
  );

  // M2.8 — OP-COLLECT / OP-PAY (§5): allocation by name (or an explicit
  // balance line) against live open lines, inside the handler's
  // transaction; the §11 rejections of the allocation are plain 400s with
  // no row behind them.
  router.post(
    "api/manage-v2/collect",
    authedRoute(async (ctx, auth) => {
      const { sql, projectId, body, createdByAccountId, today } = await projectWrite(ctx, auth);
      const plan = planOr400(() =>
        planCollect({
          projectId,
          createdByAccountId,
          requestId: body.requestId,
          today,
          amountFils: body.amountFils,
          box: body.box,
          ...(body.balanceLineId === undefined ? {} : { balanceLineId: body.balanceLineId }),
          ...(body.counterpartyName === undefined ? {} : { counterpartyName: body.counterpartyName }),
          effectiveOn: body.effectiveOn,
          ...(body.shortfall === undefined ? {} : { shortfall: body.shortfall }),
          ...(body.priorBalance === undefined ? {} : { priorBalance: body.priorBalance }),
          ...(body.note === undefined ? {} : { note: body.note }),
        }),
      );
      return jsonResponse(await runPlan(sql, plan));
    }),
  );

  router.post(
    "api/manage-v2/pay",
    authedRoute(async (ctx, auth) => {
      const { sql, projectId, body, createdByAccountId, today } = await projectWrite(ctx, auth);
      const plan = planOr400(() =>
        planPay({
          projectId,
          createdByAccountId,
          requestId: body.requestId,
          today,
          amountFils: body.amountFils,
          box: body.box,
          ...(body.balanceLineId === undefined ? {} : { balanceLineId: body.balanceLineId }),
          ...(body.counterpartyName === undefined ? {} : { counterpartyName: body.counterpartyName }),
          effectiveOn: body.effectiveOn,
          ...(body.priorBalance === undefined ? {} : { priorBalance: body.priorBalance }),
          ...(body.note === undefined ? {} : { note: body.note }),
        }),
      );
      return jsonResponse(await runPlan(sql, plan));
    }),
  );

  // M2.9 — OP-WRITE-OFF (§5): the standalone write-off on an open to_me
  // line, full (default) or partial, with the loan_given → OWN_OUT
  // treatment. No box moves.
  router.post(
    "api/manage-v2/write-off",
    authedRoute(async (ctx, auth) => {
      const { sql, projectId, body, createdByAccountId, today } = await projectWrite(ctx, auth);
      const plan = planOr400(() =>
        planWriteOff({
          projectId,
          createdByAccountId,
          requestId: body.requestId,
          today,
          balanceLineId: body.balanceLineId,
          ...(body.amountFils === undefined ? {} : { amountFils: body.amountFils }),
          effectiveOn: body.effectiveOn,
        }),
      );
      return jsonResponse(await runPlan(sql, plan));
    }),
  );

  // M2.10 — OP-CORRECT / OP-CANCEL-OPERATION (§5): reversal-and-repost in
  // one atomic operation; the settled-figure validation (INV-2 on the
  // final state) rejects with E-CORRECTION-BREAKS-BALANCES and rolls
  // everything back, the original included.
  router.post(
    "api/manage-v2/correct",
    authedRoute(async (ctx, auth) => {
      const { sql, projectId, body, createdByAccountId, today } = await projectWrite(ctx, auth);
      const plan = planOr400(() =>
        planCorrect({
          projectId,
          createdByAccountId,
          requestId: body.requestId,
          today,
          operationId: body.operationId,
          inputs: body.inputs,
          /* س1 (أمر المالك 29/12/2026): الاسم الاختياري مع التصحيح — يُحفظ
           * على بيع الحركة المصحَّحة في المعاملة نفسها. */
          ...(body.customerName === undefined ? {} : { customerName: body.customerName }),
        }),
      );
      return jsonResponse(await runPlan(sql, plan));
    }),
  );

  // M2.11 — the one read module (§8/§8.2): every displayed figure comes
  // from HERE, formatted and label-keyed — the client only renders (R-23).
  // Read-only: no body, no idempotency reservation; the project is the
  // signed-in caller's own (R-24).
  router.get(
    "api/manage-v2/figures",
    authedRoute(async (ctx, auth) => {
      const sql = rawSqlOf(ctx.env);
      const projectId = await requireProject(sql, auth, undefined);
      const params = new URL(ctx.request.url).searchParams;
      const period = params.get("period") ?? "month";
      if (period !== "week" && period !== "month" && period !== "year" && period !== "since_start") {
        throw new HttpError(400, "bad_request", { field: "period" });
      }
      /* أمر حدود الخطة المجانية (البند 3، «أرسل أقل»): `lists=none` يعيد
       * الأرقام بلا قوائم الطلبات والذمم (الشاشات التي لا تعرضها). النسخ
       * القديمة لا ترسل المعامل فتأخذ الجواب الكامل كما كان. */
      const lists = params.get("lists");
      if (lists !== null && lists !== "none") {
        throw new HttpError(400, "bad_request", { field: "lists" });
      }
      const figures = await computeManageFigures(
        sql,
        projectId,
        ammanDateString(Date.now()),
        period,
        lists === "none" ? { lists: false } : {},
      );
      return jsonResponse(figures);
    }),
  );

  router.post(
    "api/manage-v2/cancel-operation",
    authedRoute(async (ctx, auth) => {
      const { sql, projectId, body, createdByAccountId, today } = await projectWrite(ctx, auth);
      const plan = planOr400(() =>
        planCancelOperation({
          projectId,
          createdByAccountId,
          requestId: body.requestId,
          today,
          operationId: body.operationId,
          /* س1 (أمر المالك 29/12/2026): الاسم الاختياري مع الإلغاء — يُحفظ
           * على بيع الحركة في المعاملة نفسها. */
          ...(body.customerName === undefined ? {} : { customerName: body.customerName }),
          /* س5 (الأمر نفسه): «تراجع» سريع — يعفي من الاسم بشروطه (تحصيل،
           * آخر عملية على الدين، ≤60 ثانية بساعة السيرفر، والدين كان
           * مفتوحاً بلا اسم قبلها)؛ وإلا إلغاء عادي بكل قواعده. الزر
           * يأتي مع نقل الشاشات — الحل خادمي. */
          ...(body.undo === true ? { undo: true as const, nowMs: Date.now() } : {}),
        }),
      );
      return jsonResponse(await runPlan(sql, plan));
    }),
  );
}
