/**
 * D-02 «التقديم» (خطة التسليم 3أ — المواصفة §9/D-02): ثماني خطوات، كل
 * خطوة تُحفظ في الخادم عند «التالي» (قرار 11: التقديم على خطوات مع حفظ
 * كل خطوة) و«✕» يؤكد أن التقديم محفوظ وتكمله متى شئت. رقم السائق
 * يُعطى عند حفظ الخطوة 1 ويظهر من الخطوة 2 («رقمك 1042»).
 *
 * «العودة بعد رفض»: الخطوات التي حددتها الإدارة (A-03 «ماذا يجب أن
 * يصحّح») عليها شريط «طلبت الإدارة تعديلاً هنا: {السبب}.»، والتقديم
 * يفتح على أولها (ر-س1). الخطوة 8: ملخص بروابط «عدّل»، ونص مسؤولية
 * Micro (13.1) في بئر، ومربعان إلزاميان، ثم «أرسل التقديم» → D-03.
 *
 * المال نص ثوانٍ دنيا (TEXT minor units): الإدخال بالدينار (3 منازل)
 * والتحويل هنا إلى الثواني قبل الإرسال — ولا حساب عائم (Money 2ب).
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useParams } from "wouter";
import { DeliveryLoadingState } from "@/components/delivery/PageStates";
import { Button, Notice } from "@/components/primitives";
import { t, tf } from "@/application/delivery/strings";
import { deliveryMoneyText } from "@/components/delivery/Money";
import {
  DELIVERY_GOVERNORATES,
  DELIVERY_VEHICLE_TYPES,
  vehicleTypeCarries,
  vehicleTypeLabel,
  fetchDeliveryDriverState,
  saveDeliveryDriverStep,
  submitDeliveryDriverApplication,
  uploadDeliveryMedia,
  type DriverDraft,
  type DeliveryVehicleType,
} from "@/application/delivery";
import { ApiError } from "@/application/network";
import { fetchAccountSetup } from "@/application/network";

/* ─── تحويلات المال (دينار ↔ ثوانٍ دنيا، بلا حساب عائم) ──────────────── */

export function dinarsToMinor(text: string): string | null {
  const trimmed = text.trim();
  if (trimmed === "") return null;
  if (!/^\d{1,7}(\.\d{1,3})?$/.test(trimmed)) return null;
  const [whole, fraction = ""] = trimmed.split(".");
  const padded = (fraction + "000").slice(0, 3);
  const minor = `${whole}${padded}`.replace(/^0+(?=\d)/, "");
  return String(Number(minor)); // leading zeros only; the number itself is exact
}

export function minorToDinars(minor: string | null): string {
  if (minor === null || minor === "") return "";
  const digits = minor.padStart(4, "0");
  const whole = digits.slice(0, -3);
  const fraction = digits.slice(-3);
  return fraction === "000" ? whole : `${whole}.${fraction}`;
}

/* ─── خريطة أخطاء الخادم إلى نصوص الكتالوج ─────────────────────────────── */

/* 4ج (الجزء 15 «النصوص»): خطأ السعر يحمل متغير {المحافظة} في المواصفة
 * (§7/D-02: «حدد سعرك داخل {المحافظة}.») — كان يُقتطع القالب بـreplace
 * فتظهر جملة مبتورة «حدد سعرك داخل .»؛ الآن يُستوفى بمحافظة السائق
 * (خارج نطاق السعر في الأصل — الخطأ الخادمي يصله بعد حفظ الخطوة 4
 * حيث محافظته موجودة، وتعبئة الفارغ تعيد الجملة كما كانت قبل الإصلاح). */
function ruleText(error: unknown, homeGovernorate: string): string {
  if (error instanceof ApiError) {
    const details = error.details as { field?: string; rule?: string } | undefined;
    const rule = details?.rule ?? "";
    switch (rule) {
      case "name_arabic_two_words":
        return t("verr.name_two_words");
      case "phone_jordan":
        return t("verr.phone_jordan");
      case "national_ten_digits":
        return t("verr.national_ten");
      case "plate_format":
        return t("verr.plate_format");
      case "area_length":
        return t("verr.area_length");
      case "price_positive":
        return tf("verr.price_positive", { المحافظة: homeGovernorate });
      case "price_above_max":
        return t("verr.price_max");
      case "days_min_one":
        return t("verr.days_min");
      case "time_format":
        return t("verr.time_format");
      case "serving_must_include_home":
      case "governorate_closed_list":
      case "vehicle_type_closed_list":
      case "object_required":
      case "required":
        return t("verr.required");
      default:
        return t("verr.generic");
    }
  }
  return t("verr.generic");
}

/* ─── الصفحة ─────────────────────────────────────────────────────────────── */

const STEP_KEYS = ["d02.s1", "d02.s2", "d02.s3", "d02.s4", "d02.s5", "d02.s6", "d02.s7", "d02.s8"] as const;
const FIXABLE_STEP_FIELDS: Record<number, string[]> = {
  1: ["about"],
  2: ["vehicle"],
  3: ["documents"],
  4: ["areas"],
  5: ["prices"],
  6: ["routes"],
};

export function DriverApplicationPage() {
  const params = useParams<{ step?: string }>();
  const stepNumber = Math.min(8, Math.max(1, Number(params.step ?? "1") || 1));
  const [, navigate] = useLocation();
  const [phase, setPhase] = useState<"loading" | "error" | "edit" | "sent">("loading");
  const [draft, setDraft] = useState<DriverDraft | null>(null);
  const [driverNo, setDriverNo] = useState<number | null>(null);
  const [fixSteps, setFixSteps] = useState<number[]>([]);
  const [rejectedReason, setRejectedReason] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [exitSheet, setExitSheet] = useState(false);
  const [consents, setConsents] = useState({ micro: false, personal: false });
  const [consentError, setConsentError] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  // Fields state (initialized from the loaded draft once).
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [nationalId, setNationalId] = useState("");
  const [photoMediaId, setPhotoMediaId] = useState<string | null>(null);

  /* M-12 «الإعداد مرة واحدة» (أمر 27/12/2026): الاسم والرقم الأساسيان
   * المحفوظان يُعرضان جاهزين قابلين للتعديل — تعبئة أولية للحقول الفارغة
   * حصراً فلا تُداس مسودة السائق المسترجعة ولا ما كتبه المستخدم؛ الرقم
   * بلا توثيق. الفشل صامت: الإعداد ليس شرطاً للتقديم. */
  useEffect(() => {
    fetchAccountSetup()
      .then(setup => {
        const savedName = setup?.basics.ownerName;
        const savedPhone = setup?.basics.ownerPhone;
        if (savedName !== null && savedName !== undefined && savedName.trim().length > 0) {
          setName(current => (current.trim().length === 0 ? savedName : current));
        }
        if (savedPhone !== null && savedPhone !== undefined && savedPhone.trim().length > 0) {
          setPhone(current => (current.trim().length === 0 ? savedPhone : current));
        }
      })
      .catch(() => undefined);
  }, []);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [vehicleType, setVehicleType] = useState<DeliveryVehicleType | null>(null);
  const [plateNo, setPlateNo] = useState("");
  const [evidence, setEvidence] = useState<
    Record<"identity" | "license" | "vehicle_ownership", string | null>
  >({
    identity: null,
    license: null,
    vehicle_ownership: null,
  });
  const [homeGov, setHomeGov] = useState<string>("");
  const [homeArea, setHomeArea] = useState("");
  const [serving, setServing] = useState<string[]>([]);
  const [homePrice, setHomePrice] = useState("");
  const [extraPrices, setExtraPrices] = useState<{ from: string; to: string; price: string }[]>([]);
  const [fullDay, setFullDay] = useState(false);
  const [fullDayPrice, setFullDayPrice] = useState("");
  /* إصلاح مراجعة الكود 3: عدّاد إعادة المحاولة — يبدأ الـeffect من جديد
   * دون إعادة تحميل الصفحة كلها. */
  const [stateReload, setStateReload] = useState(0);

  useEffect(() => {
    let cancelled = false;
    fetchDeliveryDriverState()
      .then(view => {
        if (cancelled) return;
        const application = view.application;
        setDriverNo(application?.driverNo ?? null);
        if (application === null) {
          setPhase("edit");
          return;
        }
        setFixSteps(application.status === "rejected" ? application.fixSteps : []);
        setRejectedReason(application.status === "rejected" ? application.rejectedReason : null);
        const draft = application.draft;
        if (draft?.s1) {
          setName(draft.s1.displayName);
          setPhone(draft.s1.phone);
          setNationalId(draft.s1.nationalIdNo);
          setPhotoMediaId(draft.s1.photoMediaId);
        }
        if (draft?.s2) {
          setVehicleType(draft.s2.vehicleType);
          setPlateNo(draft.s2.plateNo);
        }
        if (draft?.s3) {
          setEvidence({ ...draft.s3.evidence });
        }
        if (draft?.s4) {
          setHomeGov(draft.s4.homeGovernorate);
          setHomeArea(draft.s4.homeArea);
          setServing(draft.s4.servingGovernorates);
        }
        if (draft?.s5) {
          const homeRow = draft.s5.find(price => price.fromGovernorate === price.toGovernorate);
          if (homeRow) setHomePrice(minorToDinars(homeRow.priceMinor));
          setExtraPrices(
            draft.s5
              .filter(price => price.fromGovernorate !== price.toGovernorate)
              .map(price => ({
                from: price.fromGovernorate,
                to: price.toGovernorate,
                price: minorToDinars(price.priceMinor),
              })),
          );
        }
        if (draft?.s6) {
          // الخطوط تُدار في D-15 — القائمة تظهر في الخطوة 6 للعرض.
        }
        if (draft?.s7) {
          setFullDay(draft.s7.fullDayEnabled);
          setFullDayPrice(
            draft.s7.fullDayPriceMinor === null ? "" : minorToDinars(draft.s7.fullDayPriceMinor),
          );
        }
        setPhase("edit");
      })
      .catch(() => {
        if (!cancelled) setPhase("error");
      });
    return () => {
      cancelled = true;
    };
    /* stateReload: «حاول مرة أخرى» يعيد الطلب نفسه بإعادة تشغيل الجلب. */
  }, [stateReload]);

  /* إعادة المحاولة: تحميل ثم إعادة الطلب نفسه — لا location.reload. */
  const loadDriverState = () => {
    setPhase("loading");
    setStateReload(key => key + 1);
  };

  const routesCount = draft?.s6?.length ?? 0;
  const gotoStep = (next: number) => navigate(`/v2/driver/apply/${next}`);

  const stepPayload = (): { step: number; data: Record<string, unknown> } | null => {
    switch (stepNumber) {
      case 1: {
        if (!name.trim() || !phone.trim() || !nationalId.trim() || photoMediaId === null) {
          setError(t("verr.required"));
          return null;
        }
        return { step: 1, data: { displayName: name, phone, nationalIdNo: nationalId, photoMediaId } };
      }
      case 2: {
        if (vehicleType === null || !plateNo.trim()) {
          setError(t("verr.required"));
          return null;
        }
        return { step: 2, data: { vehicleType, plateNo } };
      }
      case 3: {
        const filled =
          evidence.identity !== null && evidence.license !== null && evidence.vehicle_ownership !== null;
        if (!filled) {
          setError(t("verr.required"));
          return null;
        }
        return {
          step: 3,
          data: {
            evidence: {
              identity: evidence.identity,
              license: evidence.license,
              vehicle_ownership: evidence.vehicle_ownership,
            },
          },
        };
      }
      case 4: {
        if (!homeGov || !homeArea.trim() || serving.length === 0) {
          setError(t("verr.required"));
          return null;
        }
        return { step: 4, data: { homeGovernorate: homeGov, homeArea, servingGovernorates: serving } };
      }
      case 5: {
        const homeMinor = dinarsToMinor(homePrice);
        if (homeMinor === null || Number(homeMinor) <= 0) {
          setError(tf("verr.price_positive", { المحافظة: homeGov }));
          return null;
        }
        const prices: { fromGovernorate: string; toGovernorate: string; priceMinor: string }[] = [
          { fromGovernorate: homeGov, toGovernorate: homeGov, priceMinor: homeMinor },
        ];
        for (const extra of extraPrices) {
          const minor = dinarsToMinor(extra.price);
          if (minor === null || Number(minor) <= 0) continue;
          prices.push({ fromGovernorate: extra.from, toGovernorate: extra.to, priceMinor: minor });
        }
        return { step: 5, data: { prices } };
      }
      case 6:
        // اختيارية: الخطوط تُدار من D-15 — حفظ فارغ مقبول («تخطَّ»).
        return { step: 6, data: { routes: draft?.s6 ?? [] } };
      case 7: {
        if (fullDay) {
          const minor = dinarsToMinor(fullDayPrice);
          if (minor === null || Number(minor) <= 0) {
            setError(tf("verr.price_positive", { المحافظة: homeGov }));
            return null;
          }
          return { step: 7, data: { fullDayEnabled: true, fullDayPriceMinor: minor } };
        }
        return { step: 7, data: { fullDayEnabled: false, fullDayPriceMinor: null } };
      }
      default:
        return null;
    }
  };

  const saveStep = async () => {
    setError(null);
    const payload = stepPayload();
    if (payload === null) return;
    setSaving(true);
    try {
      const result = await saveDeliveryDriverStep(payload.step, payload.data);
      setDriverNo(result.driverNo);
      if (payload.step === 5) {
        // keep local prices in sync with the normalized server rows
      }
      gotoStep(Math.min(8, payload.step + 1));
    } catch (err) {
      setError(ruleText(err, homeGov));
    } finally {
      setSaving(false);
    }
  };

  const submit = async () => {
    if (!consents.micro || !consents.personal) {
      setConsentError(true);
      return;
    }
    setConsentError(false);
    setSaving(true);
    setError(null);
    try {
      await submitDeliveryDriverApplication(consents.micro, consents.personal);
      setPhase("sent");
      navigate("/v2/driver/status");
    } catch (err) {
      setError(ruleText(err, homeGov));
    } finally {
      setSaving(false);
    }
  };

  const onPickPhoto = async (file: File) => {
    setPhotoBusy(true);
    setError(null);
    try {
      const { mediaId } = await uploadDeliveryMedia("driver_photo", file);
      setPhotoMediaId(mediaId);
    } catch {
      setError(t("verr.generic"));
    } finally {
      setPhotoBusy(false);
    }
  };

  const onPickEvidence = async (category: "identity" | "license" | "vehicle_ownership", file: File) => {
    setPhotoBusy(true);
    setError(null);
    try {
      const { mediaId } = await uploadDeliveryMedia("driver_evidence", file);
      setEvidence(previous => ({ ...previous, [category]: mediaId }));
    } catch {
      setError(t("verr.generic"));
    } finally {
      setPhotoBusy(false);
    }
  };

  const stepPrefix = STEP_KEYS[stepNumber - 1];
  const fixHere =
    fixSteps.some(step => FIXABLE_STEP_FIELDS[step]?.some(() => true) && step === stepNumber) ||
    (fixSteps.includes(stepNumber) && stepNumber <= 6);

  const summary = useMemo(() => {
    return [
      { title: t("d02.s1.title"), lines: [name, phone], step: 1 },
      {
        title: t("d02.s2.title"),
        lines: [vehicleType ? vehicleTypeLabel(vehicleType) : "", plateNo],
        step: 2,
      },
      { title: t("d02.s3.title"), lines: [], step: 3 },
      { title: t("d02.s4.title"), lines: [homeGov, homeArea, serving.join("، ")], step: 4 },
      {
        title: t("d02.s5.title"),
        lines: [
          /* ق6 (27/12/2026): ملخص الأسعار بالمنازل الثلاث ومع «د» — لا «3»
           * المجردة؛ القيمة الخام من حالة الإدخال تُحوَّل نصياً كما في السلك. */
          homeGov && dinarsToMinor(homePrice) !== null
            ? tf("d02.s5.home_row", { المحافظة: homeGov }) +
              " — " +
              deliveryMoneyText(dinarsToMinor(homePrice), "detailed")
            : "",
          ...extraPrices.map(
            extra =>
              `${tf("route.pair", { من: extra.from, إلى: extra.to })} — ${
                dinarsToMinor(extra.price) === null
                  ? extra.price
                  : deliveryMoneyText(dinarsToMinor(extra.price), "detailed")
              }`,
          ),
        ],
        step: 5,
      },
      { title: t("d02.s6.title"), lines: [String(routesCount)], step: 6 },
      {
        title: t("d02.s7.title"),
        lines: [fullDay ? `${t("d02.s7.accept")} — ${fullDayPrice}` : t("d02.s7.title")],
        step: 7,
      },
    ];
  }, [
    name,
    phone,
    vehicleType,
    plateNo,
    homeGov,
    homeArea,
    serving,
    homePrice,
    extraPrices,
    fullDay,
    fullDayPrice,
    routesCount,
  ]);

  /* إصلاح مراجعة الكود 3 (الوكيل الثاني 27/12/2026): التحميل ليس شاشة
   * بيضاء — مكوّن التحميل القائم؛ و«حاول مرة أخرى» تعيد الطلب نفسه
   * (fetchDeliveryDriverState عبر إعادة تشغيل الجلب) لا location.reload. */
  if (phase === "loading") {
    return <DeliveryLoadingState testId="d02-loading" />;
  }
  if (phase === "error") {
    return (
      <section className="micro-dl-page" data-testid="d02-error">
        <Notice tone="error">{t("v2.error.title")}</Notice>
        <Button block onClick={() => void loadDriverState()}>
          {t("v2.error.action")}
        </Button>
      </section>
    );
  }

  return (
    <section
      className="micro-dl-page micro-dl-application"
      data-testid="d02-application"
      data-step={stepNumber}
    >
      <header className="micro-dl-app-header">
        <button
          type="button"
          className="micro-dl-link"
          onClick={() => gotoStep(Math.max(1, stepNumber - 1))}
          data-testid="d02-back"
        >
          {t("d02.back")}
        </button>
        <span className="micro-dl-step-title">{tf("d02.step_of", { N: stepNumber })}</span>
        <button
          type="button"
          className="micro-dl-link"
          onClick={() => setExitSheet(true)}
          data-testid="d02-close"
          aria-label={t("d02.close")}
        >
          ✕
        </button>
      </header>
      <div
        className="micro-dl-progress"
        role="progressbar"
        aria-valuenow={stepNumber}
        aria-valuemin={1}
        aria-valuemax={8}
      >
        <div className="micro-dl-progress-fill" style={{ width: `${(stepNumber / 8) * 100}%` }} />
      </div>
      {driverNo !== null && stepNumber >= 2 ? (
        <p className="micro-dl-caption" data-testid="d02-driver-no">
          {tf("d02.driver_no", { الرقم: driverNo })}
        </p>
      ) : null}
      {fixHere && rejectedReason !== null ? (
        <Notice tone="info" data-testid="d02-fix-banner">
          {tf("d02.fix_banner", { السبب: rejectedReason })}
        </Notice>
      ) : null}
      {error !== null ? (
        <Notice tone="error" data-testid="d02-error-notice">
          {error}
        </Notice>
      ) : null}

      {stepNumber === 1 ? (
        <div className="micro-dl-stack">
          <h1 className="micro-dl-page-title">{t("d02.s1.title")}</h1>
          <p className="micro-dl-body">{t("d02.s1.hint")}</p>
          <label className="micro-dl-field">
            <span>{t("d02.s1.name_label")}</span>
            <input value={name} onChange={event => setName(event.target.value)} data-testid="d02-name" />
          </label>
          <label className="micro-dl-field">
            <span>{t("d02.s1.phone_label")}</span>
            <input
              value={phone}
              onChange={event => setPhone(event.target.value)}
              inputMode="tel"
              data-testid="d02-phone"
            />
            <span className="micro-dl-caption">{t("d02.s1.phone_account")}</span>
          </label>
          <label className="micro-dl-field">
            <span>{t("d02.s1.national_label")}</span>
            <input
              value={nationalId}
              onChange={event => setNationalId(event.target.value)}
              inputMode="numeric"
              data-testid="d02-national"
            />
            <span className="micro-dl-caption">{t("d02.s1.national_hint")}</span>
          </label>
          <div className="micro-dl-field">
            <span>{t("d02.s1.photo_label")}</span>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              onChange={event => {
                const file = event.target.files?.[0];
                if (file) void onPickPhoto(file);
              }}
              data-testid="d02-photo-input"
            />
            {photoBusy ? <span className="micro-dl-caption">{t("d02.s3.uploading")}</span> : null}
            {photoMediaId !== null ? (
              <span className="micro-dl-caption" data-testid="d02-photo-ok">
                {t("d02.s3.uploaded")}
              </span>
            ) : null}
            <ul className="micro-dl-plain-list">
              <li>{t("d02.s1.photo_cond1")}</li>
              <li>{t("d02.s1.photo_cond2")}</li>
              <li>{t("d02.s1.photo_cond3")}</li>
            </ul>
          </div>
        </div>
      ) : null}

      {stepNumber === 2 ? (
        <div className="micro-dl-stack">
          <h1 className="micro-dl-page-title">{t("d02.s2.title")}</h1>
          <p className="micro-dl-body">{t("d02.s2.hint")}</p>
          <div role="radiogroup" aria-label={t("d02.s2.type_label")} className="micro-dl-stack">
            {DELIVERY_VEHICLE_TYPES.map(type => (
              <label key={type} className="micro-dl-option">
                <input
                  type="radio"
                  name="d02-vehicle"
                  checked={vehicleType === type}
                  onChange={() => setVehicleType(type)}
                  data-testid={`d02-vehicle-${type}`}
                />
                <span>
                  <span className="micro-dl-option-title">{vehicleTypeLabel(type)}</span>
                  <span className="micro-dl-option-sub">{vehicleTypeCarries(type)}</span>
                </span>
              </label>
            ))}
          </div>
          <label className="micro-dl-field">
            <span>{t("d02.s2.plate_label")}</span>
            <input
              value={plateNo}
              onChange={event => setPlateNo(event.target.value)}
              placeholder={t("d02.s2.plate_example")}
              data-testid="d02-plate"
            />
            <span className="micro-dl-caption">{t("d02.s2.plate_hint")}</span>
          </label>
        </div>
      ) : null}

      {stepNumber === 3 ? (
        <div className="micro-dl-stack">
          <h1 className="micro-dl-page-title">{t("d02.s3.title")}</h1>
          <p className="micro-dl-body">{t("d02.s3.hint")}</p>
          {(["identity", "license", "vehicle_ownership"] as const).map(category => {
            const labelKey =
              category === "identity"
                ? "d01.item_id"
                : category === "license"
                  ? "d01.item_license"
                  : "d01.item_vehicle_license";
            return (
              <div key={category} className="micro-dl-doc-row" data-testid={`d02-doc-${category}`}>
                <span className="micro-dl-body-strong">{t(labelKey)}</span>
                <span className="micro-dl-caption">
                  {evidence[category] === null ? t("d02.s3.not_uploaded") : t("d02.s3.uploaded")}
                </span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={event => {
                    const file = event.target.files?.[0];
                    if (file) void onPickEvidence(category, file);
                  }}
                  data-testid={`d02-doc-input-${category}`}
                />
              </div>
            );
          })}
        </div>
      ) : null}

      {stepNumber === 4 ? (
        <div className="micro-dl-stack">
          <h1 className="micro-dl-page-title">{t("d02.s4.title")}</h1>
          <label className="micro-dl-field">
            <span>{t("d02.s4.gov_label")}</span>
            <select
              value={homeGov}
              onChange={event => setHomeGov(event.target.value)}
              data-testid="d02-home-gov"
            >
              <option value="" />
              {DELIVERY_GOVERNORATES.map(gov => (
                <option key={gov} value={gov}>
                  {gov}
                </option>
              ))}
            </select>
          </label>
          <label className="micro-dl-field">
            <span>{t("d02.s4.area_label")}</span>
            <input
              value={homeArea}
              onChange={event => setHomeArea(event.target.value)}
              data-testid="d02-home-area"
            />
          </label>
          <div className="micro-dl-field">
            <span>{t("d02.s4.serve_label")}</span>
            <div className="micro-dl-chips">
              {DELIVERY_GOVERNORATES.map(gov => {
                const isHome = gov === homeGov;
                const selected = isHome || serving.includes(gov);
                return (
                  <button
                    key={gov}
                    type="button"
                    className="micro-dl-chip"
                    data-selected={selected ? "true" : "false"}
                    data-home={isHome ? "true" : "false"}
                    disabled={isHome}
                    onClick={() =>
                      setServing(previous =>
                        previous.includes(gov) ? previous.filter(item => item !== gov) : [...previous, gov],
                      )
                    }
                    data-testid={`d02-serving-${gov}`}
                  >
                    {isHome ? `${gov} — ${t("d02.s4.home_tag")}` : gov}
                  </button>
                );
              })}
            </div>
          </div>
          <p className="micro-dl-caption">{t("d02.s4.hint")}</p>
        </div>
      ) : null}

      {stepNumber === 5 ? (
        <div className="micro-dl-stack">
          <h1 className="micro-dl-page-title">{t("d02.s5.title")}</h1>
          <p className="micro-dl-body">{t("d02.s5.hint")}</p>
          <label className="micro-dl-field">
            <span>{tf("d02.s5.home_row", { المحافظة: homeGov })}</span>
            <input
              value={homePrice}
              onChange={event => setHomePrice(event.target.value)}
              inputMode="decimal"
              data-testid="d02-home-price"
            />
          </label>
          {extraPrices.map((extra, index) => (
            <div key={index} className="micro-dl-field">
              <span>{tf("route.pair", { من: extra.from, إلى: extra.to })}</span>
              <input
                value={extra.price}
                onChange={event =>
                  setExtraPrices(previous =>
                    previous.map((item, i) => (i === index ? { ...item, price: event.target.value } : item)),
                  )
                }
              />
            </div>
          ))}
          <button
            type="button"
            className="micro-dl-link"
            onClick={() => setExtraPrices(previous => [...previous, { from: homeGov, to: "", price: "" }])}
            data-testid="d02-add-price"
          >
            {t("d02.s5.add_price")}
          </button>
          <p className="micro-dl-caption">{t("d02.s5.no_price")}</p>
        </div>
      ) : null}

      {stepNumber === 6 ? (
        <div className="micro-dl-stack">
          <h1 className="micro-dl-page-title">{t("d02.s6.title")}</h1>
          <p className="micro-dl-body">{t("d02.s6.hint")}</p>
          <p className="micro-dl-caption" data-testid="d02-routes-count">
            {String(routesCount)}
          </p>
          <Button
            action="secondary"
            block
            onClick={() => navigate("/v2/driver/route")}
            data-testid="d02-add-route"
          >
            {t("d02.s6.add")}
          </Button>
        </div>
      ) : null}

      {stepNumber === 7 ? (
        <div className="micro-dl-stack">
          <h1 className="micro-dl-page-title">{t("d02.s7.title")}</h1>
          <p className="micro-dl-body">{t("d02.s7.hint")}</p>
          <label className="micro-dl-field">
            <input
              type="checkbox"
              checked={fullDay}
              onChange={event => setFullDay(event.target.checked)}
              data-testid="d02-full-day"
            />
            <span>{t("d02.s7.accept")}</span>
          </label>
          {fullDay ? (
            <label className="micro-dl-field">
              <span>{t("d02.s7.price")}</span>
              <input
                value={fullDayPrice}
                onChange={event => setFullDayPrice(event.target.value)}
                inputMode="decimal"
                data-testid="d02-full-day-price"
              />
            </label>
          ) : null}
        </div>
      ) : null}

      {stepNumber === 8 ? (
        <div className="micro-dl-stack">
          <h1 className="micro-dl-page-title">{t("d02.s8.title")}</h1>
          {summary.map(section => (
            <div key={section.step} className="micro-dl-summary-section">
              <h2 className="micro-dl-section-title">{section.title}</h2>
              {section.lines.filter(Boolean).map((line, index) => (
                <p key={index} className="micro-dl-body">
                  {line}
                </p>
              ))}
              <button
                type="button"
                className="micro-dl-link"
                onClick={() => gotoStep(section.step)}
                data-testid={`d02-edit-${section.step}`}
              >
                {t("d02.s8.edit")}
              </button>
            </div>
          ))}
          <blockquote className="micro-dl-well" data-testid="d02-responsibility">
            {t("d02.s8.responsibility")}
          </blockquote>
          <label className="micro-dl-field">
            <input
              type="checkbox"
              checked={consents.micro}
              onChange={event => setConsents(previous => ({ ...previous, micro: event.target.checked }))}
              data-testid="d02-consent-micro"
            />
            <span>{t("d02.s8.consent1")}</span>
          </label>
          <label className="micro-dl-field">
            <input
              type="checkbox"
              checked={consents.personal}
              onChange={event => setConsents(previous => ({ ...previous, personal: event.target.checked }))}
              data-testid="d02-consent-personal"
            />
            <span>{t("d02.s8.consent2")}</span>
          </label>
          {consentError ? <Notice tone="error">{t("d02.s8.both_required")}</Notice> : null}
        </div>
      ) : null}

      <div className="micro-dl-actionbar">
        {stepNumber === 8 ? (
          <Button block loading={saving} onClick={submit} data-testid="d02-send">
            {t("d02.send")}
          </Button>
        ) : (
          <Button block loading={saving} onClick={saveStep} data-testid="d02-next">
            {t("d02.next")}
          </Button>
        )}
      </div>

      {exitSheet ? (
        <div className="micro-dl-sheet" role="alertdialog" data-testid="d02-exit-sheet">
          <p className="micro-dl-body">{t("d02.exit_sheet")}</p>
          <Button
            action="secondary"
            block
            onClick={() => navigate("/v2/driver/apply")}
            data-testid="d02-exit"
          >
            {t("d02.exit")}
          </Button>
          <Button block onClick={() => setExitSheet(false)}>
            {t("d02.continue_apply")}
          </Button>
        </div>
      ) : null}
    </section>
  );
}

export default DriverApplicationPage;
