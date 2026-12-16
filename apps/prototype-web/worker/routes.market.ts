/**
 * Market route registration (EX-D18 — contract 20).
 */
import { refCategories, refCities, refMeta } from "./api/marketRef.ts";
import { browseV2Categories, browseV2Home, browseV2Listings } from "./api/marketBrowseV2.ts";
import { browseV2Facets, getMyLocationV2, putMyLocationV2 } from "./api/marketFiltersV2.ts";
import {
  detailV2Listing,
  detailV2Owner,
  detailV2SavedGet,
  detailV2SavedToggle,
  detailV2Similar,
  detailV2View,
} from "./api/marketDetailV2.ts";
import {
  contactV2Listing,
  reachabilityV2Listing,
  reportV2Listing,
  safetyV2Ack,
  safetyV2Get,
} from "./api/marketContactV2.ts";
import {
  vendorListingCreateV2,
  vendorListingDraftGetV2,
  vendorListingDraftPostV2,
  vendorListingMediaV2,
  vendorListingSubmitV2,
  vendorListingWithdrawV2,
  vendorProfileGetV2,
  vendorProfilePostV2,
} from "./api/marketVendorV2.ts";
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

export function registerMarketRoutes(router: ApiRouter): void {
  // Market v2 reference endpoints (wave 0 — docs/market/orders/wave-0.md §4):
  // three PUBLIC reads (no auth), guest-rate-limited like the rest of the
  // market, short-cached. Additive only — nothing below touches any existing
  // market route.
  router.get("api/market/ref/cities", ctx => refCities(ctx));
  router.get("api/market/ref/categories", ctx => refCategories(ctx));
  router.get("api/market/ref/meta", ctx => refMeta(ctx));
  // Market v2 browse endpoints (wave 1 — docs/market/orders/wave-1.md §3):
  // three PUBLIC reads (no auth), guest-rate-limited, short cache. The old
  // /api/market/* routes stay untouched until their waves (governing rule).
  router.get("api/market/v2/listings", ctx => browseV2Listings(ctx));
  router.get("api/market/v2/categories", ctx => browseV2Categories(ctx));
  router.get("api/market/v2/home", ctx => browseV2Home(ctx));
  // Market v2 filter endpoints (wave 2 — docs/market/orders/wave-2.md §2):
  // one PUBLIC facets read (guest rate limit + 1-minute cache) and the
  // signed-in-only my-location pair (MK-13) — the PUT is a standard command
  // write. The old /api/market/* routes stay untouched (governing rule).
  router.get("api/market/v2/facets", ctx => browseV2Facets(ctx));
  router.get(
    "api/market/v2/my-location",
    authedRoute((ctx, auth) => getMyLocationV2(ctx, auth)),
  );
  router.put(
    "api/market/v2/my-location",
    command(
      "market-my-location-put",
      authedRoute((ctx, auth) => putMyLocationV2(ctx, auth)),
    ),
  );
  // Market v2 detail endpoints (wave 3 — docs/market/orders/wave-3.md §1):
  // the detail/contact scope — public reads (guest rate limit + short cache)
  // and registered writes (authedRoute + command). The old /api/market/*
  // routes stay untouched until wave 8 (governing rule), and the phone never
  // appears in any public DTO — only from the contact endpoint after a press.
  router.get("api/market/v2/listing/:id", ctx => detailV2Listing(ctx));
  router.get("api/market/v2/listing/:id/similar", ctx => detailV2Similar(ctx));
  router.get(
    "api/market/v2/listing/:id/owner",
    authedRoute((ctx, auth) => detailV2Owner(ctx, auth)),
  );
  router.get(
    "api/market/v2/listing/:id/saved",
    authedRoute((ctx, auth) => detailV2SavedGet(ctx, auth)),
  );
  router.post(
    "api/market/v2/listing/:id/saved",
    command(
      "market-saved-toggle",
      authedRoute((ctx, auth) => detailV2SavedToggle(ctx, auth)),
    ),
  );
  router.post("api/market/v2/listing/:id/view", ctx => detailV2View(ctx));
  router.post(
    "api/market/v2/listing/:id/contact",
    command(
      "market-contact",
      authedRoute((ctx, auth) => contactV2Listing(ctx, auth)),
    ),
  );
  router.post(
    "api/market/v2/listing/:id/report",
    command(
      "market-report-submit",
      authedRoute((ctx, auth) => reportV2Listing(ctx, auth)),
    ),
  );
  router.get(
    "api/market/v2/safety",
    authedRoute((ctx, auth) => safetyV2Get(ctx, auth)),
  );
  router.post(
    "api/market/v2/safety/ack",
    command(
      "market-safety-ack",
      authedRoute((ctx, auth) => safetyV2Ack(ctx, auth)),
    ),
  );
  router.post(
    "api/market/v2/listing/:id/reachability",
    command(
      "market-reachability",
      authedRoute((ctx, auth) => reachabilityV2Listing(ctx, auth)),
    ),
  );
  // Market v2 vendor/editor endpoints (wave 4 — docs/market/orders/wave-4.md
  // §1): the publish scope — all under /api/market/v2/vendor/ (registered +
  // the market module gate + command for the writes + the admin business
  // guard inside each handler). The old /api/market/vendor/* routes stay
  // untouched until wave 8 (governing rule); these write mk_* only.
  router.get(
    "api/market/v2/vendor/profile",
    moduleGated("market", (ctx, auth) => vendorProfileGetV2(ctx, auth)),
  );
  router.post(
    "api/market/v2/vendor/profile",
    command(
      "market-vendor-profile-save",
      moduleGated("market", (ctx, auth) => vendorProfilePostV2(ctx, auth)),
    ),
  );
  router.post(
    "api/market/v2/vendor/listings",
    command(
      "market-listing-create",
      moduleGated("market", (ctx, auth) => vendorListingCreateV2(ctx, auth)),
    ),
  );
  router.get(
    "api/market/v2/vendor/listings/:id",
    moduleGated("market", (ctx, auth) => vendorListingDraftGetV2(ctx, auth)),
  );
  router.post(
    "api/market/v2/vendor/listings/:id",
    command(
      "market-listing-draft-save",
      moduleGated("market", (ctx, auth) => vendorListingDraftPostV2(ctx, auth)),
    ),
  );
  router.post(
    "api/market/v2/vendor/listings/:id/media",
    command(
      "market-listing-media",
      moduleGated("market", (ctx, auth) => vendorListingMediaV2(ctx, auth)),
    ),
  );
  router.post(
    "api/market/v2/vendor/listings/:id/submit",
    command(
      "market-listing-submit",
      moduleGated("market", (ctx, auth) => vendorListingSubmitV2(ctx, auth)),
    ),
  );
  router.post(
    "api/market/v2/vendor/listings/:id/withdraw",
    command(
      "market-listing-withdraw",
      moduleGated("market", (ctx, auth) => vendorListingWithdrawV2(ctx, auth)),
    ),
  );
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
