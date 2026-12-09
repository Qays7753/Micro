/**
 * Delivery route registration (ديليفري v2 — الجزء 4ب: إزالة القديم).
 *
 * This file previously carried the whole v1 delivery + driver-portal route
 * surface (EX-D18 — contract 21/OD01). The v1 surface was fully retired in
 * part 4ب (implementation plan §الجزء 4ب + annex م.2 in the spec): the v2
 * system (2أ→4أ, routes in deliveryV2*.ts) replaced every flow, the v1
 * tables were dropped by migration 0027, and every v1 handler file
 * (api/delivery.ts, deliveryRequest.ts, deliveryExecution.ts,
 * deliveryConsent.ts, deliveryChange.ts, deliveryDriver.ts,
 * deliveryReview.ts, deliveryShared.ts, domain/delivery.ts) was removed.
 *
 * What deliberately STAYS registered here (annex م.2: «دعوات السائقين من
 * الإدارة تبقى» — A-17 «كما هي موجودة دون تغيير»): the driver application
 * invitations (F-13 — OD22: self-application AND invitation both available;
 * an invitation grants CONTEXT ONLY — it never activates, never skips review,
 * never creates a second account). The invitations live on their own table
 * (driver_invitation — kept by 0027) and are untouched by the removal.
 */
import type { ApiRouter } from "./router.ts";
import { authedRoute } from "./routes.ts";
import { command } from "./commands.ts";
import {
  cancelDriverInvitation,
  consumeDriverInvitation,
  createDriverInvitation,
} from "./api/driverInvitations.ts";

export function registerDeliveryRoutes(router: ApiRouter): void {
  // Driver application invitations (F-13 — OD22; A-17 القائم بلا تغيير).
  router.post(
    "api/admin/driver-invitations",
    command(
      "driver-invitation-create",
      authedRoute((ctx, auth) => createDriverInvitation(ctx, auth)),
    ),
  );
  router.delete(
    "api/admin/driver-invitations/:code",
    command(
      "driver-invitation-cancel",
      authedRoute((ctx, auth) => cancelDriverInvitation(ctx, auth)),
    ),
  );
  router.post(
    "api/driver/invitation/:code",
    command(
      "driver-invitation-consume",
      authedRoute((ctx, auth) => consumeDriverInvitation(ctx, auth)),
    ),
  );
}
