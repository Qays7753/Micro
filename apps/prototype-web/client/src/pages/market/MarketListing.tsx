/**
 * M-09 — تفاصيل الإعلان (سوق Micro — الموجة 3، أمر docs/market/orders/
 * wave-3.md الخطوتان 3 و4؛ المواصفة M-09 والكونسبت §11): على /market/listing/:id
 * بترتيب M-09 حرفياً — الشريط الفرعي (رجوع والمربع «تفاصيل الإعلان» وmore)،
 * فالمعرض تحته والحفظ وحده فوق الصورة، فالوسوم والعنوان وسطر التعريف
 * وتنبيه الحداثة الوحيد وبطاقة السعر ومعلومات التعامل وسطر المورد
 * والخيارات والوصف والخصائص والمشابهة والسطر الثابت، وشريط التواصل
 * الثابت أسفل الشاشة بلا TabBar تحته (قرار 7). المالك يرى إعلانه بأي حالة
 * بإحصاءاته وشريط «تحديث سريع»/«عدّل» بدل التواصل وmore بها «شارك»
 * وحده. غير المتاح → «لم يعد متاحاً» (بلا سبب) مع المشابهة وزر العودة.
 * المشاهدات مرة لكل جلسة عميل لكل إعلان (مفتاح جلسة)؛ والرقم يُحفظ على
 * الجهاز بعد أول ضغطة (MK-17) وتضغطاته التالية فورية. الأقسام الفرعية
 * في marketListingParts.tsx (فصل DOC-034). النصوص من كتالوج mk.*.
 *
 * الخطوة 4 — المسارات الأربعة حيّة: M-12 (بوابة الضيف بورقة الدخول
 * بعنوانها للفعل، والفعل المعلّق يُخزن في الجلسة فيُنفّذ بعد الدخول
 * والعودة للشاشة نفسها) وM-13 (نصيحة الأمان قبل أول تواصل للحساب —
 * «فهمت، تابع» يسجلها في الخادم ثم يستكمل الضغطة نفسها) وM-14 (البلاغ
 * من الورقة وبعده يحل سطر «أبلغت عن هذا الإعلان.» مكانه في ورقة more)
 * وM-15 (بعد عودة الظهور بعد مهلة الإعدادات تظهر ورقة الوصول مرة لكل
 * إعلان في اليوم بعمان والإجابة تُرسل للخادم).
 */

import { useEffect, useRef, useState } from "react";
import { useLocation, useParams, useSearch } from "wouter";
import { claimPageTitle } from "@/app/navigation";
import { MARKET_ICONS } from "@/components/market/marketIcons";
import { rememberViewedListing, unitFormsFor, marketCities } from "@/application/market";
import { ApiError } from "@/application/network";
import { shareListingText } from "./marketMyListingsParts";
import { t, tf } from "@/application/market/strings";
import { useNetworkSession } from "@/app/useNetworkSession";
import { ConnectionFailedState } from "@/components/network/ConnectionFailedState";
import { Button, EmptyState } from "@/components/primitives";
import {
  Gallery,
  GalleryViewer,
  PriceCard,
  KeyValueList,
  SupplierHeader,
  ContactBar,
  applyServerSaved,
  useSavedListings,
} from "@/components/market";
import { MoreSheet, ShareSheet } from "@/components/market/MoreShareSheets";
import { ReachabilitySheet, ReportSheet } from "@/components/market/ActionSheets";
import { LoginSheet, SafetySheet, type LoginSheetAction } from "@/components/market/SafetyLoginSheets";
import {
  fetchListingDetail,
  fetchOwnerListingDetail,
  fetchSavedState,
  fetchSimilarListings,
  hasViewedThisSession,
  markViewedThisSession,
  readListingPhone,
  registerListingView,
  reportListingV2,
  type BrowseListingCardDto,
  type ListingDetailDto,
  type OwnerListingDetailDto,
} from "@/application/market";
import {
  FreshnessAlert,
  IdentityLine,
  OwnerQuickUpdateSheet,
  OptionsSection,
  DescriptionSection,
  PropertiesSection,
  SimilarStrip,
  TagsRow,
  OwnerStats,
} from "./marketListingParts";
import { useListingContactFlow } from "./marketListingContact";

/** وضع المعاينة من رابط المحرر (?preview=1) — يكرَّم للمالك وحده. */
function isOwnerPreview(search: string): boolean {
  /* يتقبل الجزء أو الكل — وسيط الاختبار يمرر المسار كاملاً. */
  const query = search.includes("?") ? search.slice(search.indexOf("?") + 1) : search;
  try {
    return new URLSearchParams(query).get("preview") === "1";
  } catch {
    return false;
  }
}

type DetailState =
  | { kind: "loading" }
  | { kind: "ready"; detail: ListingDetailDto; owner: OwnerListingDetailDto | null }
  | { kind: "gone" }
  /* سوق-35 (أمر market-part1): غير 404/410 حالة خطأ — «تعذّر تحميل السوق.»
   * مع «أعد المحاولة» (كان كل خطأ يصير «لم يعد متاحاً»). */
  | { kind: "error" };

/** سوق-28: نص الوحدة بصيغتها المفردة العربية، ومدن التوصيل و«يخدم في»،
 * وساعات التواصل نصاً — كلها من رد الخادم نفسه. */
function unitTextOf(d: { unitId: string | null; unitOther: string | null }): string {
  if (d.unitId === "other") return d.unitOther ?? "";
  return unitFormsFor(d.unitId ?? "", d.unitOther)?.singular ?? d.unitOther ?? d.unitId ?? "";
}

function paymentTextOf(d: { paymentMethods: string[] }): string {
  return d.paymentMethods
    .map(method => t(method === "cash" ? "mk.f.pay.cash" : "mk.f.pay.deferred"))
    .join("، ");
}

function deliverCitiesOf(d: { deliverCities: { id: number; name: string }[] }, totalCities: number): string {
  /* سوق-59: كل المدن الفعلية → «يوصّل إلى كل المدن». */
  if (totalCities > 0 && d.deliverCities.length === totalCities) {
    return `${t("mk.f.name.deliver")} ${t("mk.d.all_cities")}`;
  }
  const names = d.deliverCities.map(city => city.name).join("، ");
  return names === "" ? t("mk.d.pickup_only") : `${t("mk.f.name.deliver")} ${names}`;
}

function servesCitiesOf(d: { servesCities: { id: number; name: string }[] }, totalCities: number): string {
  /* سوق-59: كل المدن الفعلية → «يخدم في كل المدن». */
  if (totalCities > 0 && d.servesCities.length === totalCities) {
    return t("mk.d.all_cities");
  }
  const names = d.servesCities.map(city => city.name).join("، ");
  return names === "" ? t("mk.d.serves_all_cities") : tf("mk.d.serves_in", { المدن: names });
}

function hoursTextOf(d: {
  contactHours: { always: boolean; days: string[] | null; from: string | null; to: string | null };
}): string {
  if (d.contactHours.always) return t("mk.d.hours_any");
  const days = (d.contactHours.days ?? []).join("، ");
  if (d.contactHours.from === null || d.contactHours.to === null) return days;
  return `${days} ${d.contactHours.from}–${d.contactHours.to}`;
}

export default function MarketListing() {
  const { id = "" } = useParams<{ id: string }>();
  const [location, navigate] = useLocation();
  /* الموجة 4 (أمر wave-4.md الخطوة 4 — S-06): وضع المعاينة — يفتحه المحرر
   * على «اعرض الإعلان كما سيظهر»؛ للمالك حصراً (مسودته): الشريط معطل
   * بسطر «للمعاينة فقط.» بدل شريط المالك. */
  const searchParams = useSearch();
  const preview = isOwnerPreview(searchParams);
  const { session, failed, refresh, signIn } = useNetworkSession();
  const [state, setState] = useState<DetailState>({ kind: "loading" });
  const [similar, setSimilar] = useState<BrowseListingCardDto[]>([]);
  /* سوق-34: حالة الحفظ من المخزن المشترك — «إعلان حُفظ من البطاقة يظهر
   * محفوظاً في صفحته والعكس»؛ خطاف المخزن يستهلك فعل الحفظ المعلَّق بعد
   * الدخول مرة واحدة على مستوى التطبيق. */
  const savedListings = useSavedListings(session);
  const saved = savedListings.isSaved(id);
  const [reported, setReported] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  /* سوق-33: كمية الحاسبة إن غيّرها المشتري — تدخل رسالة التواصل. */
  const [contactQty, setContactQty] = useState<number | null>(null);
  const [reportOpen, setReportOpen] = useState(false);
  const [login, setLogin] = useState<LoginSheetAction | null>(null);
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  const [quickOpen, setQuickOpen] = useState(false);
  /* سوق-59: عدد المدن الكلي — لعرض «كل المدن» في التوصيل/الخدمة
   * (القائمة مخزنة في الذاكرة بعد أول تحميل — marketCities). */
  const [totalCities, setTotalCities] = useState(0);
  useEffect(() => {
    let alive = true;
    marketCities()
      .then(list => {
        if (alive) setTotalCities(list.length);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);
  /* الموجة 5 (أمر wave-5.md الخطوة 4): بعد التحديث السريع يُعاد قراءة
   * التفاصيل بالنسخة الجديدة (tick يعيد تأثير التحميل نفسه). */
  const [detailTick, setDetailTick] = useState(0);
  const viewRegistered = useRef(false);
  /* الخطوة 4 — ربط مسارات التواصل والنصيحة والوصول (M-12/M-13/M-14/M-15)
   * في marketListingContact.ts (فصل DOC-034): نشط للجاهز غير المالك. */
  const contactActive = state.kind === "ready" && state.owner === null;
  const contact = useListingContactFlow(id, session.authenticated, contactActive, {
    openLogin: setLogin,
    savedToggled: next => applyServerSaved(id, next),
    openReportSheet: () => setReportOpen(true),
  });

  /* الموجة 8 (أمر wave-8.md الخطوة 5 — الوصولية «عنوان صفحة واحد لكل
   * شاشة»): عنوان M-09 الثابت من الكتالوج — عنوان الإعلان الحقيقي في
   * h1 («تفاصيل الإعلان» هو سياق الشاشة نفسه mk.d.ctx_title). */
  useEffect(() => {
    claimPageTitle(location, t("mk.doc.listing"));
  }, []);

  /* التحميل: الزائر التفاصيل العامة؛ والمسجل نقطة المالك (403 لغيره
   * فيعود إلى العامة) — والمشابهة دائماً من القسم نفسه. الضيف هنا
   * !authenticated — الجلسة كائن دوماً لذا لا تُقارن بnull. */
  useEffect(() => {
    setState({ kind: "loading" });
    setSimilar([]);
    viewRegistered.current = false;
    let alive = true;
    const loadDetail = !session.authenticated
      ? fetchListingDetail(id).then(detail => ({ detail, owner: null as OwnerListingDetailDto | null }))
      : fetchOwnerListingDetail(id)
          .then(owner => ({ detail: owner.listing, owner }))
          .catch(() =>
            fetchListingDetail(id).then(detail => ({
              detail,
              owner: null as OwnerListingDetailDto | null,
            })),
          );
    loadDetail
      .then(result => {
        if (alive) {
          setState({ kind: "ready", ...result });
          /* ص9 (أمر 29/12/2026): حالة البلاغ من الخادم بهوية الجلسة — تظهر
           * في كل زيارة، ولا تعرف المشاهد الآخرين ببلاغاتهم. */
          setReported(result.detail.viewerReported === true);
          /* سوق-47: فتح ناجح لشاشة المواصفة — المعرف يُحفظ على الجهاز
           * لقسم «شاهدتها مؤخراً» في الرئيسية. */
          rememberViewedListing(id);
        }
      })
      .catch(cause => {
        /* سوق-35: 404/410 وحدهما «لم يعد متاحاً» — 500 والانقطاع
         * حالة خطأ بإعادة المحاولة لا إعلان محذوف. */
        if (alive) {
          setState(
            cause instanceof ApiError && (cause.status === 404 || cause.status === 410)
              ? { kind: "gone" }
              : { kind: "error" },
          );
        }
      });
    fetchSimilarListings(id)
      .then(body => {
        if (alive) setSimilar(body.items);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [id, session, detailTick]);

  /* المشاهدات: مرة لكل جلسة عميل لكل إعلان — مفتاح جلسة لكل إعلان. */
  useEffect(() => {
    if (state.kind !== "ready" || viewRegistered.current) return;
    viewRegistered.current = true;
    if (!hasViewedThisSession(id)) {
      markViewedThisSession(id);
      void registerListingView(id).catch(() => undefined);
    }
  }, [state, id]);

  /* حالة الحفظ للمسجل عند الجاهزية (الضيف لا يسألها). */
  useEffect(() => {
    if (!session.authenticated || state.kind !== "ready" || state.owner !== null) return;
    fetchSavedState(id)
      .then(body => applyServerSaved(id, body.saved))
      .catch(() => undefined);
  }, [session, state, id]);

  /* المرحلة 1 (M-01 — أمر 25/12/2026): فشل فحص الجلسة ليس «وضع زائر» —
   * شاشة الاتصال قبل أي استخدام لـauthenticated (بلا جلسة معروفة فقط)
   * بدل تحميل التفاصيل العامة لمن قد يكون مسجلاً. */
  if (failed && !session.authenticated) {
    return <ConnectionFailedState onRetry={() => void refresh()} />;
  }

  if (state.kind === "error") {
    return (
      <section className="market-listing" data-testid="market-listing-error">
        <h1 className="market-screen-title">{t("mk.d.ctx_title")}</h1>
        <EmptyState
          title={t("mk.load.error_title")}
          action={<Button onClick={() => void refresh()}>{t("mk.load.retry")}</Button>}
        />
        <p className="market-detail__text-hint">{t("mk.load.error_hint")}</p>
      </section>
    );
  }

  if (state.kind === "loading") {
    return (
      <section className="market-listing" data-testid="market-listing-loading">
        <div className="market-detail__skeleton-gallery" aria-hidden="true" />
        <div className="market-detail__skeleton-lines" aria-hidden="true" />
      </section>
    );
  }

  if (state.kind === "gone") {
    return (
      <section className="market-listing" data-testid="market-listing-gone">
        <h1 className="market-screen-title">{t("mk.d.ctx_title")}</h1>
        <EmptyState
          title={t("mk.d.gone_title")}
          action={<Button onClick={() => navigate("/market")}>{t("mk.d.gone_back")}</Button>}
        />
        <SimilarStrip items={similar} onOpen={listing => navigate(`/market/listing/${listing.id}`)} />
      </section>
    );
  }

  const d = state.detail;
  const owner = state.owner;
  const isOwner = owner !== null;
  /* سوق-29 (أمر market-part1): الرابط المطلق يفتح الإعلان من خارج التطبيق،
   * والنص بصيغة المواصفة 10.2 والسعر بصيغة البطاقة 3.4 — الدالة نفسها في
   * إعلاناتي (كان المسار نسبياً والسعر خاماً). */
  const shareText = shareListingText({
    id: d.id,
    title: d.title,
    priceMode: d.priceMode,
    price: d.price,
    tiers: d.tiers,
    unitId: d.unitId,
    unitOther: d.unitOther,
  });
  /* سوق-33: جهاز بلا لمس لا يعرض زر الاتصال المباشر — الرقم نصاً. */
  const canCallDevice =
    typeof window.matchMedia === "function" ? window.matchMedia("(pointer: coarse)").matches : true;

  return (
    <section className="market-listing" data-testid="market-listing">
      <div className="market-detail-head">
        {/* سوق-33: رابط مشارَك بلا تاريخ — «رجوع» يفتح /market لا يخرج من التطبيق. */}
        <Button
          onClick={() => (window.history.length <= 1 ? navigate("/market") : history.back())}
          aria-label={t("mk.nav.back")}
          data-testid="market-detail-back"
        >
          <MARKET_ICONS.chevron size={20} strokeWidth={1.5} aria-hidden="true" />
        </Button>
        <h1 className="market-detail-head__title">{t("mk.d.ctx_title")}</h1>
        {/* سوق-33: القائمة «⋯» أول الرأس (شارك وأبلغ داخلها) لا أيقونة مشاركة. */}
        <Button
          onClick={() => setMoreOpen(true)}
          aria-label={t("mk.d.more")}
          data-testid="market-detail-more"
        >
          <MARKET_ICONS.moreHorizontal size={20} strokeWidth={1.5} aria-hidden="true" />
        </Button>
      </div>

      <Gallery
        images={d.gallery}
        categoryIcon={d.mainCategoryIcon}
        overlays={{
          start: isOwner ? null : (
            <button
              type="button"
              className="market-detail__save"
              aria-pressed={saved}
              aria-label={tf("mk.card.save_aria", { العنوان: d.title })}
              onClick={contact.saveGate}
              data-testid="market-detail-save"
            >
              <MARKET_ICONS.save size={20} strokeWidth={1.5} aria-hidden="true" />
            </button>
          ),
        }}
        onOpenViewer={setViewerIndex}
      />

      <div className="market-detail__body">
        <TagsRow detail={d} />
        <h2 className="market-detail__title">{d.title}</h2>
        <IdentityLine detail={d} now={Date.now()} />
        <FreshnessAlert detail={d} />
        {isOwner ? (
          <OwnerStats stats={owner.stats} status={owner.status} statusReason={owner.statusReason} />
        ) : null}
        <div className="market-detail__price">
          <PriceCard
            data={{
              priceMode: d.priceMode,
              price: d.price,
              priceNote: d.priceNote,
              tiers: d.tiers,
              unitId: d.unitId,
              unitOther: d.unitOther,
              minQty: d.minQty,
              multiplier: d.multiplier,
              kind: "product",
            }}
            /* سوق-33: كمية الحاسبة إن غيّرها المشتري تدخل رسالة التواصل. */
            onQuantityChange={setContactQty}
          />
        </div>
        {/* سوق-28 (أمر market-part1): جدول شاشة المواصفة M-09 البند 7 كاملاً —
         * المكان وأقل طلب والمضاعف والتوفر والتوصيل أو «يخدم في» والدفع
         * والساعات بحالتها (متاح الآن/خارج ساعات التواصل). */}
        <KeyValueList
          variant="icon"
          items={[
            /* سوق-79: بلا مدينة ولا منطقة يُخفى السطر كله — لا «null» ظاهراً. */
            ...(d.cityName === null && d.areaName === null
              ? []
              : [
                  {
                    ariaKey: t("mk.d.loc_label"),
                    icon: MARKET_ICONS.mapPin,
                    children:
                      d.areaName === null
                        ? (d.cityName as string)
                        : d.cityName === null
                          ? d.areaName
                          : `${d.areaName}، ${d.cityName}`,
                  },
                ]),
            ...(d.minQty !== null && (d.unitId !== null || d.unitOther !== null)
              ? [
                  {
                    ariaKey: tf("mk.d.kv_min_order", {
                      القيمة: `${d.minQty} ${unitTextOf(d)}`,
                    }),
                    icon: MARKET_ICONS.minOrder,
                    children:
                      `${d.minQty} ${unitTextOf(d)}` +
                      (d.multiplier !== null && d.multiplier !== "1"
                        ? ` · ${tf("mk.d.multiplier_note", { N: d.multiplier })}`
                        : ""),
                  },
                ]
              : []),
            {
              ariaKey: t("mk.d.avail_label"),
              icon: MARKET_ICONS.availability,
              children:
                d.availability === "on_order"
                  ? t("mk.d.avail_on_order")
                  : d.availability === "busy"
                    ? t("mk.d.avail_busy")
                    : d.availability === "out_of_stock"
                      ? t("mk.d.avail_out")
                      : t("mk.d.avail_available"),
            },
            ...(d.deliveryMode !== null
              ? [
                  {
                    ariaKey:
                      d.deliveryMode === "deliver_services"
                        ? tf("mk.d.kv_service", { القيمة: servesCitiesOf(d, totalCities) })
                        : tf("mk.d.kv_delivery", { القيمة: "" }).replace(/[:\s]+$/, ""),
                    icon: MARKET_ICONS.serviceArea,
                    children:
                      d.deliveryMode === "pickup"
                        ? t("mk.d.pickup_only")
                        : d.deliveryMode === "deliver_services"
                          ? servesCitiesOf(d, totalCities)
                          : deliverCitiesOf(d, totalCities),
                  },
                ]
              : []),
            ...(d.paymentMethods.length > 0
              ? [
                  {
                    ariaKey: tf("mk.d.kv_payment", {
                      القيمة: paymentTextOf(d),
                    }),
                    icon: MARKET_ICONS.payment,
                    children: paymentTextOf(d),
                  },
                ]
              : []),
            {
              ariaKey: tf("mk.d.kv_clock", { القيمة: hoursTextOf(d) }),
              icon: MARKET_ICONS.clock,
              children: `${hoursTextOf(d)} · ${d.availableNow ? t("mk.d.hours_now") : t("mk.d.hours_off")}`,
            },
          ]}
        />
        <div className="market-detail__supplier">
          <SupplierHeader
            displayName={d.vendor.displayName}
            verified={d.vendor.verified}
            vendorType={d.vendor.vendorType}
            memberSince={d.vendor.memberSince}
            otherPublishedCount={isOwner ? 0 : d.vendor.otherPublishedCount}
            onOpenOtherListings={
              isOwner
                ? undefined
                : /* سوق-30: «إعلانات أخرى من المورد» شاشة النتائج نفسها
                   * بفلتر المورد — كانت تفتح السوق كله (?vendor= بلا معنى). */
                  () =>
                    navigate(
                      `/market/search?vendor=${d.vendor.id}&vendorName=${encodeURIComponent(d.vendor.displayName)}`,
                    )
            }
          />
        </div>
        <OptionsSection detail={d} />
        <DescriptionSection detail={d} />
        <PropertiesSection detail={d} />
        <SimilarStrip items={similar} onOpen={listing => navigate(`/market/listing/${listing.id}`)} />
        <p className="market-fixed-line">{t("mk.d.broker_note")}</p>
      </div>

      {isOwner && !preview ? (
        <div className="market-owner-bar">
          {/* الموجة 5 (أمر wave-5.md الخطوة 4): «تحديث سريع» يفتح ورقة S-02 —
           * يسري فوراً ويُحتسب تأكيداً للتوفر ثم تُعاد قراءة التفاصيل. */}
          <Button onClick={() => setQuickOpen(true)} data-testid="market-owner-quick-update">
            {t("mk.d.quick_update")}
          </Button>
          {/* «عدّل» ينقل إلى محرر النشر الجديد S-05 بوضع التعديل. */}
          <Button
            onClick={() => navigate(`/market/vendor/listing/${id}/edit`)}
            data-testid="market-owner-edit"
          >
            {t("mk.d.edit")}
          </Button>
        </div>
      ) : (
        <ContactBar
          placement="sticky"
          channels={d.hasWhatsapp ? ["call", "whatsapp"] : ["call"]}
          primaryChannel={d.preferredChannel}
          canCall={canCallDevice}
          offHours={d.availableNow === false}
          contactQty={contactQty}
          label={d.vendor.displayName}
          message=""
          /* الرقم المحفوظ أو المُعاد آخراً (المفتاح يُعيد تركيب الشريط عند
           * رقم جديد فيظهر سطره فوراً — MK-17). */
          savedNumber={contact.revealedPhone ?? readListingPhone(id)}
          key={contact.revealedPhone ?? "known"}
          onBeforeOpen={contact.onBeforeOpen}
          gate={contact.contactGate}
          /* وضع المعاينة (S-06): الزران معطلان والسطر «للمعاينة فقط.». */
          disabled={preview}
          status={preview ? { text: t("mk.ed.preview_only") } : null}
        />
      )}

      <GalleryViewer
        open={viewerIndex !== null}
        images={d.gallery}
        initialIndex={viewerIndex ?? 0}
        title={d.title}
        onClose={() => setViewerIndex(null)}
      />
      <MoreSheet
        open={moreOpen}
        onDismiss={() => setMoreOpen(false)}
        onShare={() => {
          setMoreOpen(false);
          setShareOpen(true);
        }}
        /* ورقة more للمالك فيها «شارك» وحده — بلا صفوف البلاغ (الخطوة 3)،
         * وللمشتري بوابة البلاغ (M-14: ضيف → ورقة الدخول). */
        onReport={
          isOwner
            ? undefined
            : () => {
                setMoreOpen(false);
                contact.reportGate();
              }
        }
        reported={reported}
      />
      <ShareSheet open={shareOpen} onDismiss={() => setShareOpen(false)} shareText={shareText} />
      {/* الموجة 5: ورقة S-02 من شريط المورد في M-09 (أمر wave-5.md الخطوة 4). */}
      {isOwner ? (
        <OwnerQuickUpdateSheet
          detail={d}
          owner={owner}
          open={quickOpen}
          onDismiss={() => setQuickOpen(false)}
          onSaved={() => {
            setQuickOpen(false);
            setDetailTick(tick => tick + 1);
          }}
        />
      ) : null}
      <ReportSheet
        open={reportOpen}
        onDismiss={() => setReportOpen(false)}
        listingCaption={`${tf("mk.d.ad_no", { الرقم: d.listingNo })} · ${d.title}`}
        onSubmit={async (reason, details) => {
          await reportListingV2(id, { reason, ...(details !== null ? { details } : {}) });
          /* ص9: النجاح يُعلن داخل الورقة («وصل بلاغك.») ولا تُغلق صامتة —
           * وقائمة «المزيد» تتحول إلى «أبلغت عن هذا الإعلان.» فوراً. */
          setReported(true);
        }}
      />
      {login !== null ? (
        <LoginSheet
          open
          onDismiss={() => setLogin(null)}
          action={login}
          onSignIn={() => {
            setLogin(null);
            signIn(location);
          }}
        />
      ) : null}
      {contact.safetyChannel !== null ? (
        <SafetySheet open onDismiss={contact.onSafetyDismiss} onConfirm={contact.onSafetyConfirm} />
      ) : null}
      {contact.reachOpen && contactActive ? (
        <ReachabilitySheet
          open
          onDismiss={contact.onReachDismiss}
          listingTitle={d.title}
          onSubmit={contact.onReachSubmit}
        />
      ) : null}
    </section>
  );
}
