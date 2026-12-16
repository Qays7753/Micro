/**
 * Market route registration (EX-D18 — contract 20): عالم السوق ما قبل v2
 * (التصفح القديم ومساحة المورد القديمة والمراجعة والبلاغات والتنبيهات
 * القديمة) — يبقى كما هو حتى الموجة 8 (القاعدة الحاكمة لسوق Micro).
 * الموجة 5 (فصل DOC-034): كل نقاط السوق v2 انتقلت إلى routes.market.v2.ts
 * حل راتشة الحجم بقاعدة «الفصل لا الإرساء».
 */

import {
  browseListings,
  checkQuantity,
  listingDetail,
  marketMeta,
  marketOpsCounts,
  revealSupplierPhone,
  saveVendorProfile,
  vendorOverview,
} from "./api/market.ts";
import {
  attachListingMedia,
  confirmAvailability,
  createListingDraft,
  directUpdateListing,
  getVendorListingDraft,
  reportListing,
  submitListing,
  toggleSavedListing,
  updateListingDraft,
  vendorListingLifecycle,
} from "./api/marketListings.ts";
import { resolveReport, reviewListing, reviewMedia, reviewProfile, reviewQueue } from "./api/marketReview.ts";
import { runDueRemindersNow } from "./api/reminders.ts";
import { command } from "./commands.ts";
import { authedRoute, moduleGated } from "./routes.ts";
import type { ApiRouter } from "./router.ts";
import { registerMarketV2Routes } from "./routes.market.v2.ts";

export function registerMarketRoutes(router: ApiRouter): void {
  /* الموجة 5 (فصل DOC-034): كل نقاط السوق v2 — المرجع والتصفح والفلاتر
   * والتفاصيل والنشر وإعلاناتي — في ملفها المنفصل routes.market.v2.ts
   * (فصل راتشة الحجم بقاعدة «الفصل لا الإرساء»)؛ عالم ما قبل v2 يبقى
   * هنا كما هو حتى الموجة 8 (القاعدة الحاكمة). */
  registerMarketV2Routes(router);

  router.get("api/market/listings", ctx => browseListings(ctx));
  router.get("api/market/listings/:id", ctx => listingDetail(ctx));
  router.get("api/market/meta", ctx => marketMeta(ctx));
  router.post(
    "api/market/quantity-check",
    command("market-quantity-check", ctx => checkQuantity(ctx)),
  );
  router.get(
    "api/market/vendor/overview",
    authedRoute((ctx, auth) => vendorOverview(ctx, auth)),
  );
  router.post(
    "api/market/vendor/profile",
    command(
      "vendor-profile-save",
      moduleGated("market", (ctx, auth) => saveVendorProfile(ctx, auth)),
    ),
  );
  // Wave 2 (approved decision §8-3): the supplier phone reveal — ANY
  // authenticated account (including one with no active role; the decision
  // forbids an active-role gate), so this is authedRoute, NOT moduleGated.
  router.post(
    "api/market/listings/:id/reveal-phone",
    command(
      "market-reveal-phone",
      authedRoute((ctx, auth) => revealSupplierPhone(ctx, auth)),
    ),
  );
  // Wave 2 (Q154): admin-only operational counts (the launch-threshold
  // counting rule is the documented query — never a threshold-satisfied
  // claim from synthetic data).
  router.get(
    "api/market/admin/ops-counts",
    authedRoute((ctx, auth) => marketOpsCounts(ctx, auth)),
  );
  router.post(
    "api/market/vendor/listings",
    command(
      "listing-create",
      moduleGated("market", (ctx, auth) => createListingDraft(ctx, auth)),
    ),
  );
  router.get(
    "api/market/vendor/listings/:id",
    authedRoute((ctx, auth) => getVendorListingDraft(ctx, auth)),
  );
  router.post(
    "api/market/vendor/listings/:id",
    command(
      "listing-update",
      moduleGated("market", (ctx, auth) => updateListingDraft(ctx, auth)),
    ),
  );
  router.post(
    "api/market/vendor/listings/:id/submit",
    command(
      "listing-submit",
      moduleGated("market", (ctx, auth) => submitListing(ctx, auth)),
    ),
  );
  router.post(
    "api/market/vendor/listings/:id/confirm-availability",
    command(
      "listing-confirm-availability",
      moduleGated("market", (ctx, auth) => confirmAvailability(ctx, auth)),
    ),
  );
  router.post(
    "api/market/vendor/listings/:id/direct-update",
    command(
      "listing-direct-update",
      moduleGated("market", (ctx, auth) => directUpdateListing(ctx, auth)),
    ),
  );
  router.post(
    "api/market/vendor/listings/:id/pause",
    command(
      "listing-pause",
      moduleGated("market", (ctx, auth) => vendorListingLifecycle(ctx, auth, "pause")),
    ),
  );
  router.post(
    "api/market/vendor/listings/:id/resume",
    command(
      "listing-resume",
      moduleGated("market", (ctx, auth) => vendorListingLifecycle(ctx, auth, "resume")),
    ),
  );
  router.post(
    "api/market/vendor/listings/:id/archive",
    command(
      "listing-archive",
      moduleGated("market", (ctx, auth) => vendorListingLifecycle(ctx, auth, "archive")),
    ),
  );
  router.post(
    "api/market/vendor/listings/:id/media",
    command(
      "listing-attach-media",
      moduleGated("market", (ctx, auth) => attachListingMedia(ctx, auth)),
    ),
  );
  router.post(
    "api/market/saved/:listingId",
    command(
      "market-save-toggle",
      authedRoute((ctx, auth) => toggleSavedListing(ctx, auth)),
    ),
  );
  router.post(
    "api/market/report",
    command(
      "market-report",
      authedRoute((ctx, auth) => reportListing(ctx, auth)),
    ),
  );
  router.get(
    "api/market/review/queue",
    authedRoute((ctx, auth) => reviewQueue(ctx, auth)),
  );
  router.post(
    "api/market/review/profile/:id",
    command(
      "review-profile",
      authedRoute((ctx, auth) => reviewProfile(ctx, auth)),
    ),
  );
  router.post(
    "api/market/review/listing/:id",
    command(
      "review-listing",
      authedRoute((ctx, auth) => reviewListing(ctx, auth)),
    ),
  );
  router.post(
    "api/market/review/media/:mediaId",
    command(
      "review-media",
      authedRoute((ctx, auth) => reviewMedia(ctx, auth)),
    ),
  );
  // Report follow-up decisions (F-12 — contract 22 §2 closed set);
  // recorded administrative decisions, never an auto-mutation of the object.
  router.post(
    "api/market/review/report/:id",
    command(
      "review-report",
      authedRoute((ctx, auth) => resolveReport(ctx, auth)),
    ),
  );
  // In-app reminders due-processing (contract 19 §9): admin-only manual run —
  // the same idempotent processor as the worker `scheduled` export.
  router.post(
    "api/admin/reminders/due",
    command(
      "admin-reminders-due",
      authedRoute((ctx, auth) => runDueRemindersNow(ctx, auth)),
    ),
  );
}
