/**
 * حقول الخطوة 3 «التعامل والتواصل» (سوق Micro — الموجة 4، أمر
 * docs/market/orders/wave-4.md الخطوة 4؛ مواصفة S-05.3 والقرار 10 والكونسبت
 * §8.5): من عنده إعلان سابق يرى الملخص المعبأ من آخر إعلان (شعاع معبأة
 * وثلاث مجموعات كلها «عدّل» تستبدلها بحقولها في مكانها — ح14) و«التالي»
 * ينتقل مباشرة؛ والحقول: الموقع (M-08 picker)، التوصيل ويوصّل إلى أو يخدم
 * في (M-08 cities)، طرق الدفع الأربع، رقم الاتصال مع سطر التحقق، واتساب
 * بثلاثته (الأرضي يعطّل «نفس رقم الاتصال»)، القناة المفضلة، وساعات
 * التواصل بأيامها ومن/إلى. فصل DOC-034 عن الصفحة.
 */

import { useState } from "react";
import { t, tf } from "@/application/market/strings";
import { ChoiceField } from "@/components/market/EditorControls";
import { LocationSheet } from "@/components/market/LocationSheet";
import { MARKET_ICONS } from "@/components/market/marketIcons";
import { isJordanianMobileNumber } from "@/application/market";
import type { MarketCityDto } from "@/application/market";
import type { ListingEditorInput } from "@/application/market";
import type { EditorFieldError } from "@/application/market";
import type { MkStringKey } from "@/application/market/strings";
import { editorErrorMessage } from "./marketEditorMessages";
import { EditorHours } from "./marketEditorHours";
import type { StepFieldsProps } from "./marketEditorFields";

/* موصل بالكتالوج: معرّف الخادم (cliq_transfer) ومفتاح النص (mk.f.pay.cliq). */
const PAYMENT_METHODS: readonly { id: string; key: MkStringKey }[] = [
  { id: "cash", key: "mk.f.pay.cash" },
  { id: "cliq_transfer", key: "mk.f.pay.cliq" },
  { id: "deferred", key: "mk.f.pay.deferred" },
  { id: "checks", key: "mk.f.pay.checks" },
];

function errorText(errors: EditorFieldError[], field: string): string | null {
  const error = errors.find(entry => entry.field === field);
  if (error === undefined) return null;
  const message = editorErrorMessage(error);
  return message === null
    ? null
    : message.vars === undefined
      ? t(message.key)
      : tf(message.key, message.vars);
}

/** اسم مدينة من قائمة المدن. */
function cityName(cities: MarketCityDto[], cityId: number): string | null {
  return cities.find(city => city.id === cityId)?.nameAr ?? null;
}

/** سوق-61: اسم منطقة من مناطق مدينتها. */
function areaNameOf(cities: MarketCityDto[], cityId: number, areaId: number): string | null {
  return cities.find(city => city.id === cityId)?.areas.find(area => area.id === areaId)?.nameAr ?? null;
}

/** سوق-61: «و{N} مدن أخرى» بصيغ العدد من الكتالوج. */
function otherCitiesText(count: number): string {
  if (count === 1) return t("mk.count.city_other_one");
  if (count === 2) return t("mk.count.city_other_two");
  if (count >= 3 && count <= 10) return tf("mk.count.city_other_few", { N: String(count) });
  return tf("mk.count.city_other_many", { N: String(count) });
}

/** نص مدن متعددة (2.2.4): «عمان، الزرقاء، و4 مدن أخرى». */
function cityListText(cities: MarketCityDto[], cityIds: number[]): string | null {
  const names = cityIds.map(id => cityName(cities, id)).filter(name => name !== null) as string[];
  if (names.length === 0) return null;
  /* سوق-59: العدد الكامل يقول «كل المدن» — ما يظهر يساوي ما في القاعدة. */
  if (cities.length > 0 && names.length === cities.length) return t("mk.d.all_cities");
  if (names.length <= 3) return names.join("، ");
  return `${names.slice(0, 3).join("، ")}، ${otherCitiesText(names.length - 3)}`;
}

export interface EditorStepThreeProps extends StepFieldsProps {
  kind: "product" | "service" | null;
  cities: MarketCityDto[];
  /** ملخص إعلان سابق (قرار 10) — يظهر حتى «عدّل» كل مجموعة. */
  summaryMode: boolean;
}

export function EditorStepThree({ input, patch, errors, kind, cities, summaryMode }: EditorStepThreeProps) {
  const [locOpen, setLocOpen] = useState(false);
  const [citiesOpen, setCitiesOpen] = useState(false);
  const [edited, setEdited] = useState<Record<string, boolean>>({});
  const contactPhone = input.contactPhone ?? "";
  const contactIsMobile = contactPhone !== "" && isJordanianMobileNumber(contactPhone);
  const whatsappMode = input.whatsappMode ?? null;
  const hasWhatsapp =
    whatsappMode === "same" || (whatsappMode === "other" && (input.whatsappPhone ?? "") !== "");
  const hours = input.contactHours ?? { always: true, days: null, from: null, to: null };
  const cityId = input.cityId ?? null;
  const areaId = input.areaId ?? null;
  /* سوق-61: «{المنطقة}، {المدينة}» — كانت المنطقة تُبحث بدالة المدينة
   * فتظهر فارغة. */
  const placeValue =
    cityId !== null
      ? areaId !== null
        ? `${areaNameOf(cities, cityId, areaId) ?? ""}، ${cityName(cities, cityId) ?? ""}`
        : cityName(cities, cityId)
      : null;
  const deliveryCities =
    input.deliveryMode === "deliver" ? (input.deliverCityIds ?? []) : (input.servesCityIds ?? []);
  const deliverValue = cityListText(cities, deliveryCities);

  /* سوق-57: في الوضع المختصر، مجموعة فيها خطأ تُفتح تلقائياً — الخطأ تحت
   * الحقل لا خلف مجموعة مطوية. */
  const groupFields: Record<string, string[]> = {
    place: ["city", "deliveryMode", "deliverCities"],
    contact: ["contactPhone", "whatsappMode", "whatsappPhone", "preferredChannel", "contactHours"],
    payment: ["paymentMethods"],
  };
  const groupState = (group: string): boolean =>
    !summaryMode ||
    edited[group] === true ||
    (groupFields[group] ?? []).some(field => errorText(errors, field) !== null);
  const editGroup = (group: string) => setEdited(current => ({ ...current, [group]: true }));
  const paymentsText = (input.paymentMethods ?? [])
    .map(method => PAYMENT_METHODS.find(entry => entry.id === method))
    .filter(entry => entry !== undefined)
    .map(entry => t(entry.key))
    .join("، ");

  return (
    <div className="market-editor-step" data-testid="market-editor-step-3">
      <h2 className="market-editor-step__title">{t("mk.ed.step3")}</h2>
      {summaryMode ? <p className="market-editor-prefilled">{t("mk.ed.contact_prefilled")}</p> : null}

      {/* ── مجموعة المكان والتوصيل ── */}
      <section className="market-editor-group">
        <h3 className="market-editor-group__title">{t("mk.ed.contact_group_place")}</h3>
        {groupState("place") ? (
          <>
            <ChoiceField
              label={t("mk.ed.city")}
              value={placeValue}
              error={errorText(errors, "city")}
              onClick={() => setLocOpen(true)}
              testId="market-editor-city"
            />
            {kind === "product" ? (
              <fieldset className="market-field">
                <legend className="market-field__label">{t("mk.ed.delivery")}</legend>
                {(
                  [
                    { id: "deliver", key: "mk.ed.delivery_deliver" },
                    { id: "pickup", key: "mk.ed.delivery_pickup" },
                  ] as const
                ).map(entry => (
                  <label key={entry.id} className="market-radio">
                    <input
                      type="radio"
                      name="market-editor-delivery"
                      value={entry.id}
                      checked={input.deliveryMode === entry.id}
                      onChange={() => patch({ deliveryMode: entry.id })}
                      data-testid={`market-editor-delivery-${entry.id}`}
                    />
                    <span>{t(entry.key)}</span>
                  </label>
                ))}
                {errorText(errors, "deliveryMode") !== null ? (
                  <span className="market-field__error">{errorText(errors, "deliveryMode")}</span>
                ) : null}
              </fieldset>
            ) : null}
            {kind === "product" && input.deliveryMode === "deliver" ? (
              <ChoiceField
                label={t("mk.ed.deliver_to")}
                value={deliverValue}
                error={errorText(errors, "deliverCities")}
                onClick={() => setCitiesOpen(true)}
                testId="market-editor-deliver-to"
              />
            ) : null}
            {kind === "service" ? (
              <ChoiceField
                label={t("mk.ed.serves_in")}
                value={deliverValue}
                error={errorText(errors, "servesCities")}
                onClick={() => setCitiesOpen(true)}
                testId="market-editor-serves-in"
              />
            ) : null}
          </>
        ) : (
          <button type="button" className="market-editor-group__edit" onClick={() => editGroup("place")}>
            {t("mk.ed.contact_group_edit")}
          </button>
        )}
      </section>

      {/* ── مجموعة الدفع ── */}
      <section className="market-editor-group">
        <h3 className="market-editor-group__title">{t("mk.ed.contact_group_payment")}</h3>
        {groupState("payment") ? (
          <fieldset className="market-field">
            <legend className="market-field__label">{t("mk.ed.payments")}</legend>
            {PAYMENT_METHODS.map(entry => (
              <label key={entry.id} className="market-check">
                <input
                  type="checkbox"
                  checked={(input.paymentMethods ?? []).includes(entry.id)}
                  onChange={event => {
                    const current = input.paymentMethods ?? [];
                    patch({
                      paymentMethods: event.target.checked
                        ? [...current, entry.id]
                        : current.filter(method => method !== entry.id),
                    });
                  }}
                  data-testid={`market-editor-payment-${entry.id}`}
                />
                <span>{t(entry.key)}</span>
              </label>
            ))}
            {errorText(errors, "paymentMethods") !== null ? (
              <span className="market-field__error">{errorText(errors, "paymentMethods")}</span>
            ) : null}
          </fieldset>
        ) : (
          <>
            <p className="market-editor-group__value">{paymentsText}</p>
            <button type="button" className="market-editor-group__edit" onClick={() => editGroup("payment")}>
              {t("mk.ed.contact_group_edit")}
            </button>
          </>
        )}
      </section>

      {/* ── مجموعة التواصل ── */}
      <section className="market-editor-group">
        <h3 className="market-editor-group__title">{t("mk.ed.contact_group_contact")}</h3>
        {groupState("contact") ? (
          <>
            <label className="market-field">
              <span className="market-field__label">{t("mk.ed.phone")}</span>
              <input
                type="tel"
                className="market-field__input"
                placeholder={t("mk.ed.phone_placeholder")}
                value={contactPhone}
                onChange={event => patch({ contactPhone: event.target.value })}
                data-testid="market-editor-phone"
              />
              <span className="market-field__hint">
                <MARKET_ICONS.info size={16} strokeWidth={1.5} aria-hidden="true" />
                {t("mk.ed.phone_verify_note")}
              </span>
              {errorText(errors, "contactPhone") !== null ? (
                <span className="market-field__error">{errorText(errors, "contactPhone")}</span>
              ) : null}
            </label>
            <fieldset className="market-field">
              <legend className="market-field__label">{t("mk.ed.whatsapp")}</legend>
              {(
                [
                  {
                    id: "same",
                    key: "mk.ed.whatsapp_same",
                    disabled: !contactIsMobile && contactPhone !== "",
                  },
                  { id: "other", key: "mk.ed.whatsapp_other", disabled: false },
                  { id: "none", key: "mk.ed.whatsapp_none", disabled: false },
                ] as const
              ).map(entry => (
                <label key={entry.id} className="market-radio">
                  <input
                    type="radio"
                    name="market-editor-whatsapp"
                    value={entry.id}
                    disabled={entry.disabled}
                    checked={whatsappMode === entry.id}
                    onChange={() => {
                      /* سوق-58: مع واتساب قائم والقناة فارغة → «اتصال»؛ ومع
                       * «لا يوجد» تُرسل القناة null — ما يظهر مختاراً يساوي
                       * ما في القاعدة دائماً. */
                      const nextChannel =
                        entry.id === "same" || entry.id === "other"
                          ? ((input.preferredChannel ?? "call") as "call" | "whatsapp")
                          : null;
                      patch({ whatsappMode: entry.id, preferredChannel: nextChannel });
                    }}
                    data-testid={`market-editor-whatsapp-${entry.id}`}
                  />
                  <span>
                    {t(entry.key)}
                    {entry.id === "same" && entry.disabled ? ` — ${t("mk.ed.whatsapp_landline")}` : ""}
                  </span>
                </label>
              ))}
              {errorText(errors, "whatsappMode") !== null ? (
                <span className="market-field__error">{errorText(errors, "whatsappMode")}</span>
              ) : null}
            </fieldset>
            {whatsappMode === "other" ? (
              <label className="market-field">
                <span className="market-field__label">{t("mk.ed.whatsapp_phone")}</span>
                <input
                  type="tel"
                  className="market-field__input"
                  value={input.whatsappPhone ?? ""}
                  onChange={event => patch({ whatsappPhone: event.target.value })}
                  data-testid="market-editor-whatsapp-phone"
                />
                {errorText(errors, "whatsappPhone") !== null ? (
                  <span className="market-field__error">{errorText(errors, "whatsappPhone")}</span>
                ) : null}
              </label>
            ) : null}
            {hasWhatsapp ? (
              <fieldset className="market-field market-segmented">
                <legend className="market-field__label">{t("mk.ed.channel")}</legend>
                {(
                  [
                    { id: "call", key: "mk.ed.channel_call" },
                    { id: "whatsapp", key: "mk.ed.channel_whatsapp" },
                  ] as const
                ).map(entry => (
                  <label key={entry.id} className="market-segmented__option">
                    <input
                      type="radio"
                      name="market-editor-channel"
                      value={entry.id}
                      checked={(input.preferredChannel ?? "call") === entry.id}
                      onChange={() => patch({ preferredChannel: entry.id })}
                      data-testid={`market-editor-channel-${entry.id}`}
                    />
                    <span>{t(entry.key)}</span>
                  </label>
                ))}
                <span className="market-field__hint">{t("mk.ed.channel_hint")}</span>
              </fieldset>
            ) : null}
            <EditorHours
              hours={hours}
              error={errorText(errors, "contactHours")}
              onChange={next => patch({ contactHours: next })}
            />
          </>
        ) : (
          <>
            <p className="market-editor-group__value">{contactPhone}</p>
            <button type="button" className="market-editor-group__edit" onClick={() => editGroup("contact")}>
              {t("mk.ed.contact_group_edit")}
            </button>
          </>
        )}
      </section>

      <LocationSheet
        mode="picker"
        open={locOpen}
        onDismiss={() => setLocOpen(false)}
        cities={cities}
        areaRequired
        title={t("mk.ed.city")}
        onPick={pick => {
          setLocOpen(false);
          patch({ cityId: pick.cityId, areaId: pick.areaId });
        }}
      />
      <LocationSheet
        mode="cities"
        open={citiesOpen}
        onDismiss={() => setCitiesOpen(false)}
        cities={cities}
        title={kind === "service" ? t("mk.ed.serves_in") : t("mk.ed.deliver_to")}
        selection={{ cityIds: deliveryCities, areaIds: [] }}
        onApply={selection => {
          setCitiesOpen(false);
          if (kind === "service") {
            patch({ servesCityIds: selection.cityIds });
          } else {
            patch({ deliverCityIds: selection.cityIds });
          }
        }}
      />
    </div>
  );
}
