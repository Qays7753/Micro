/**
 * سوق-1 (أمر المالك 25/12/2026 — المرحلة 1-ب): كل دالة كتابة في السوق ترسل
 * ترويسة حارس CSRF الخادمي `x-micro-api: 1` مع `credentials: same-origin`.
 * الجذر: `worker/auth/csrf.ts` يشترط الترويسة على كل طلب تحويلي، وكانت
 * دوال المحرر والتوثيق و«إعلاناتي» تستعمل `fetch` خاماً بلاها فيعود الخادم
 * 403 `missing_api_header` صامتاً — لا مورد يستطيع حفظ بياناته ولا إعلانه
 * ولا صوره ولا أي فعل من أفعال «إعلاناتي» الستة.
 *
 * الاختبار يمسك كل استدعاء fetch ويطالب بالترويسة وsame-origin حرفياً في
 * كل دالة كتابة، ويؤكد بقاء تحويل الخطأ إلى `MarketEditorApiError` و
 * `MyListingsApiError` (تعتمد عليهما شاشات المحرر والقائمة). كما يمسح مصدر
 * السوق كله بحثاً عن أي `fetch(` خام مستقبلي على مسار كتابة يفلت من
 * الترويسة (نمط حراس المستودع النصي).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  attachListingPhoto,
  createEditorDraft,
  putListingDraft,
  putVendorProfile,
  removeListingPhoto,
  reorderListingPhotos,
  submitListingEditor,
  uploadEditorImage,
  withdrawListingEditor,
  MarketEditorApiError,
} from "./marketEditor";
import { submitVendorVerification, uploadVendorDocument } from "./marketVerification";
import {
  confirmListing,
  deleteListing,
  pauseListing,
  quickUpdateListing,
  republishListing,
  restoreListing,
  MyListingsApiError,
} from "./marketMyListings";
import { apiFetch } from "@/application/network";

type Call = { path: string; init: RequestInit };

let calls: Call[];
let nextStatus: number;
let nextBody: unknown;

function okBody(): Record<string, unknown> {
  return {
    vendor: {
      id: "vnd_1",
      displayName: "مورد",
      vendorType: "shop",
      verifiedStatus: "none",
      verifiedReason: null,
      suggestedName: null,
      suggestedType: null,
      termsVersion: "1",
      activeListings: 0,
      activeListingsLimit: 50,
    },
    termsVersion: "1",
    listing: {
      id: "lst_1",
      listingNo: 1,
      status: "draft",
      revisionStatus: "none" as const,
      contactHours: null,
      gallery: [],
    },
    gallery: [],
    media: { id: "med_1" },
    verification: { docType: null, status: "none", reason: null },
    status: "published",
    revisionStatus: "none",
  };
}

beforeEach(() => {
  calls = [];
  nextStatus = 200;
  nextBody = okBody();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init: RequestInit = {}) => {
      calls.push({ path, init });
      return new Response(JSON.stringify(nextBody), {
        status: nextStatus,
        headers: { "content-type": "application/json" },
      });
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function headerOf(call: Call, name: string): string | null {
  const headers = call.init.headers;
  if (typeof Headers !== "undefined" && headers instanceof Headers) return headers.get(name);
  const record = (headers ?? {}) as Record<string, string>;
  return record[name] ?? null;
}

function expectWriteHeaders(call: Call): void {
  expect(call.init.credentials).toBe("same-origin");
  expect(headerOf(call, "x-micro-api")).toBe("1");
}

describe("سوق-1: ترويسة x-micro-api في كل دالة كتابة في السوق", () => {
  it("دوال المحرر (editorFetch وuploadEditorImage)", async () => {
    await putVendorProfile({ displayName: "مورد الخالدين", vendorType: "shop", termsAccepted: true });
    await createEditorDraft({} as Parameters<typeof createEditorDraft>[0]);
    await putListingDraft("lst_1", {} as Parameters<typeof putListingDraft>[1]);
    await attachListingPhoto("lst_1", "med_1");
    await removeListingPhoto("lst_1", "med_1");
    await reorderListingPhotos("lst_1", ["med_1"]);
    await submitListingEditor("lst_1");
    await withdrawListingEditor("lst_1");
    await uploadEditorImage(new Blob(["x"], { type: "image/png" }), "image/png");
    expect(calls.length).toBe(9);
    for (const call of calls) expectWriteHeaders(call);
    /* مسار الوسائط يكتب بترويسة النوع نفسها */
    const upload = calls[8]!;
    expect(upload.path).toContain("/api/media?purpose=market_listing_media");
    expect(headerOf(upload, "content-type")).toBe("image/png");
  });

  it("التوثيق: uploadVendorDocument بالترويسة وsubmitVendorVerification عبر apiFetch العام", async () => {
    await uploadVendorDocument(new Blob(["x"], { type: "image/png" }), "image/png");
    await submitVendorVerification({ docType: "commercial_registry", mediaId: "med_1" });
    expect(calls.length).toBe(2);
    for (const call of calls) expectWriteHeaders(call);
    expect(calls[0]!.path).toContain("/api/media?purpose=market_vendor_document");
  });

  it("أفعال «إعلاناتي» الستة كلها + القراءة عبر myListingsFetch", async () => {
    await confirmListing("lst_1");
    await quickUpdateListing("lst_1", { price: "12.500" });
    await pauseListing("lst_1");
    await restoreListing("lst_1");
    await republishListing("lst_1");
    await deleteListing("lst_1");
    expect(calls.length).toBe(6);
    for (const call of calls) expectWriteHeaders(call);
  });

  it("بقاء تحويل الخطأ: MarketEditorApiError وMyListingsApiError كما تعتمد الشاشات", async () => {
    nextStatus = 400;
    nextBody = {
      error: { code: "draft_field_invalid", details: { errors: [{ field: "title", code: "required" }] } },
    };
    await expect(putVendorProfile({ displayName: "مورد", vendorType: "shop" })).rejects.toBeInstanceOf(
      MarketEditorApiError,
    );
    await expect(confirmListing("lst_1")).rejects.toBeInstanceOf(MyListingsApiError);
    /* والترويسة أُرسلت في المحاولتين الفاشلتين أيضاً */
    expect(calls.length).toBe(2);
    for (const call of calls) expectWriteHeaders(call);
  });

  it("لا fetch خام يكتب إلى /api/ بلا الترويسة (مسح نصي حارس)", async () => {
    /* apiFetch العام يضيفها (أثبتناه أعلاه)؛ نمسك أي fetch( مستقبلي جديد
     * في مصدر السوق يفلت من الترويسة — يُفحص نصّياً كما تفعل حراس المستودع. */
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const dir = resolve(import.meta.dirname, ".");
    for (const name of ["marketEditor.ts", "marketVerification.ts", "marketMyListings.ts"]) {
      const source = readFileSync(resolve(dir, name), "utf8");
      const rawFetches = [...source.matchAll(/await fetch\(/g)].length;
      if (rawFetches === 0) continue;
      /* كل await fetch خام في هذه الملفات الثلاثة هو موضع أُصلح بسوق-1:
       * يتطلب الترويسة في كائن الترويسات نفسه. */
      const segments = source.split(/await fetch\(/).slice(1);
      for (const segment of segments) {
        const head = segment.slice(0, segment.indexOf(");"));
        expect(head.includes('"x-micro-api": "1"') || head.includes("'x-micro-api': '1'")).toBe(true);
      }
    }
    /* واستقرار: apiFetch نفسه لا يُستدعى هنا ثانية — فقط إثبات وجوده */
    expect(typeof apiFetch).toBe("function");
  });
});
