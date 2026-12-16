/**
 * Market v2 route registration (سوق Micro — الموجة 5، أمر
 * docs/market/orders/wave-5.md الخطوة 1؛ فصل DOC-034 لحل راتشة الحجم
 * بقاعدة «الفصل لا الإرساء»): كل نقاط السوق v2 — المرجع (الموجة 0)،
 * والتصفح (الموجة 1)، والفلاتر (الموجة 2)، والتفاصيل والتواصل (الموجة
 * 3)، والنشر (الموجة 4)، وإعلاناتي (الموجة 5) — في ملفها المنفصل؛
 * القارئات مسجلة وبوابة الوحدة، والكتابات command + حارس العمل الإداري
 * داخل معالجاتها. عالم ما قبل v2 يبقى في routes.market.ts كما هو حتى
 * الموجة 8 (القاعدة الحاكمة).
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
  vendorListingConfirmV2,
  vendorListingDeleteV2,
  vendorListingPauseV2,
  vendorListingQuickUpdateV2,
  vendorListingRepublishV2,
  vendorListingRestoreV2,
  vendorListingsGetV2,
} from "./api/marketMyListingsV2.ts";
import { command } from "./commands.ts";
import { authedRoute, moduleGated } from "./routes.ts";
import type { ApiRouter } from "./router.ts";

export function registerMarketV2Routes(router: ApiRouter): void {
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
  // Market v2 my-listings endpoints (wave 5 — docs/market/orders/wave-5.md §1):
  // the S-01 read (tabs/rows/stats/search) plus the lifecycle writes
  // (confirm/republish/pause/restore/delete) and the S-02 quick-update — same
  // registration + module gate + command + admin-business guard as wave 4.
  // The old /api/market/vendor/* routes stay untouched until wave 8.
  router.get(
    "api/market/v2/vendor/listings",
    moduleGated("market", (ctx, auth) => vendorListingsGetV2(ctx, auth)),
  );
  router.post(
    "api/market/v2/vendor/listings/:id/confirm",
    command(
      "market-listing-confirm",
      moduleGated("market", (ctx, auth) => vendorListingConfirmV2(ctx, auth)),
    ),
  );
  router.post(
    "api/market/v2/vendor/listings/:id/republish",
    command(
      "market-listing-republish",
      moduleGated("market", (ctx, auth) => vendorListingRepublishV2(ctx, auth)),
    ),
  );
  router.post(
    "api/market/v2/vendor/listings/:id/pause",
    command(
      "market-listing-pause",
      moduleGated("market", (ctx, auth) => vendorListingPauseV2(ctx, auth)),
    ),
  );
  router.post(
    "api/market/v2/vendor/listings/:id/restore",
    command(
      "market-listing-restore",
      moduleGated("market", (ctx, auth) => vendorListingRestoreV2(ctx, auth)),
    ),
  );
  router.post(
    "api/market/v2/vendor/listings/:id/delete",
    command(
      "market-listing-delete",
      moduleGated("market", (ctx, auth) => vendorListingDeleteV2(ctx, auth)),
    ),
  );
  router.post(
    "api/market/v2/vendor/listings/:id/quick-update",
    command(
      "market-listing-quick-update",
      moduleGated("market", (ctx, auth) => vendorListingQuickUpdateV2(ctx, auth)),
    ),
  );
}
