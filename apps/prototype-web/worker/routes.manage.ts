/**
 * Manage Online route registration (EX-D23 — contract 18 §10, waves M2+M3).
 * The state read is honest-by-design (configured / capability / link per
 * workspace); the link commands are idempotent commands; the guarded mode
 * read (M6) stays owner-scoped behind requireManageOwner with denied-read
 * auditing.
 *
 * Phase 6 (M6.5 — owner decision 3/D-8): the v1 manage_record surfaces (the
 * families/records reads, the record CAS writes, and the export→PostgreSQL
 * migrate family) were removed with the store they served; the v2 financial
 * surface is the manage-v2 operation family. The state/link/mode endpoints
 * above are the ownership foundation and are preserved exactly as they were.
 */
import { linkConfirm, linkStart, manageState, unlinkManage } from "./api/manage.ts";
import { manageMode } from "./api/manageReads.ts";
import { command } from "./commands.ts";
import { registerAskFiguresRoutes } from "./api/askFigures.ts";
import { authedRoute } from "./routes.ts";
import type { ApiRouter } from "./router.ts";

/* Post-Group 6 W1 (EX-D24 / AUTHZ-05): every manage surface accepts the
 * caller's explicit active context (workspaceId — query param on reads,
 * body field on writes) and verifies it server-side; when absent the
 * resolution relies on migration 0007's structural one-owner-workspace
 * guarantee. The connected client always sends its context. */

export function registerManageRoutes(router: ApiRouter): void {
  /* أ4 (أمر «اسأل مايكرو» 31/12/2026 — DOC-076): مسارات الأرقام قراءة فقط
   * لصاحب المشروع — البنية نفسها كقراءات مانج (authedRoute + requireProject). */
  registerAskFiguresRoutes(router);
  router.get(
    "api/manage/state",
    authedRoute((ctx, auth) => manageState(ctx.env.DB, auth)),
  );
  router.post(
    "api/manage/link/start",
    command(
      "manage-link-start",
      authedRoute((ctx, auth) => linkStart(ctx.env.DB, ctx, auth)),
    ),
  );
  router.post(
    "api/manage/link/confirm",
    command(
      "manage-link-confirm",
      authedRoute((ctx, auth) => linkConfirm(ctx.env.DB, ctx, auth)),
    ),
  );
  router.delete(
    "api/manage/link",
    command(
      "manage-link-delete",
      authedRoute((ctx, auth) => unlinkManage(ctx.env.DB, ctx, auth)),
    ),
  );
  router.get(
    "api/manage/mode",
    authedRoute((ctx, auth) => manageMode(ctx.env.DB, auth, ctx.request)),
  );
}
