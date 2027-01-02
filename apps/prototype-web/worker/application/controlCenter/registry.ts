/**
 * مركز التحكم (أمر 2/1/2027 — البند 1): القائمة الواحدة التي تصف كل إعداد.
 *
 * كل إعداد يملكه المالك يُوصف هنا مرة واحدة: المفتاح، والاسم العربي، وجملة
 * أثر التغيير، والنوع، والحدود، والقيمة الافتراضية، وهل يحتاج تأكيداً ثانياً.
 * صفحة «مركز التحكم» تُرسم من هذه القائمة (عبر GET /api/admin/settings)،
 * وصحة الحفظ تُشتق منها (PUT /api/admin/settings/:key)، والتاريخ يُقرأ من سجل
 * التدقيق بالمفتاح نفسه. إضافة إعداد لاحقاً = إضافة مدخل واحد هنا، بلا شاشة.
 *
 * قواعد الأمر:
 *  - لا يظهر إلا ما يقرأه الكود فعلاً (اختبار controlCenter.limits يثبت أن لكل
 *    مدخل معروض قارئاً حياً).
 *  - كل افتراضي يساوي سلوك main لحظة الدمج.
 *  - إعدادات التوصيل القديمة (delivery.*) تبقى مقبولة في المسار كما كانت اليوم
 *    (exposed: false) لأن فكرة التوصيل يعيد المالك النظر فيها، ولا تُبنى لها
 *    شاشة بأمر هذا البند.
 */

import {
  DELIVERY_MODES,
  deliveryModeOf,
  readTesterEmails,
  validateDeliveryV2SettingValue,
} from "../delivery/settings.ts";

export type ControlSettingType = "boolean" | "enum" | "number" | "text" | "window";

export interface ControlOption {
  value: string;
  label: string;
}

export interface ControlGroup {
  id: string;
  name: string;
}

export interface AnnouncementWindow {
  /** بداية الظهور بالملي ثانية منذ الحقبة، أو null للبدء فوراً. */
  startAt: number | null;
  /** نهاية الظهور بالملي ثانية منذ الحقبة، أو null لتبقى حتى تُحذف. */
  endAt: number | null;
}

export interface ControlSetting {
  /** المفتاح في جدول الإعدادات (network_settings أو mk_settings). */
  key: string;
  /** جدول التخزين: network_settings (الافتراضي) أو mk_settings لحدود السوق. */
  store?: "network" | "mk";
  /** اسم الحقل داخل قيمة كائنية (rate.limits)؛ غيابه يعني الإعداد كل القيمة. */
  field?: string;
  group: string;
  /** الاسم الذي يراه المالك. */
  name: string;
  /** جملة واحدة عن ما يحدث حين يُغيَّر. */
  description: string;
  type: ControlSettingType;
  default: unknown;
  /** وحدة القيمة الرقمية كما تُعرض. */
  unit?: string;
  /** أقل وأعلى قيمة آمنة (بوحدة العرض). */
  min?: number;
  max?: number;
  /** كم وحدة مخزّنة في وحدة عرض واحدة (الملي ثانية ← ثانية: 1000). */
  scale?: number;
  /** أقصى طول للنص. */
  maxLength?: number;
  /** أصغر طول مقبول للنص (الرسائل لا تُترك فارغة). */
  minLength?: number;
  options?: readonly ControlOption[];
  /** نص التأكيد الثاني حين تقتضي القيمة الجديدة ذلك، أو null. */
  confirmText?: string | null;
  /** متى تحتاج القيمة الجديدة التأكيد الثاني (مع confirmText). */
  confirmWhen?: (value: unknown) => boolean;
  /** تسميتا القيمتين للمفتاح الثنائي. */
  labels?: { true: string; false: string };
  /** false = مقبول في المسار كما كان اليوم، ولا يُرسم في المركز. */
  exposed?: boolean;
  /** يتحقق من القيمة كما أرسلها المدير ويعيدها مطابقة لنوعها، أو null إن رُفضت. */
  validate(value: unknown): unknown | null;
  /** يقرأ قيمة الإعداد من القيمة المخزّنة الخام (أو undefined إن لم يوجد صف). */
  read(raw: unknown): unknown;
  /** يكتب القيمة إلى ما يُخزَّن؛ للحقول داخل كائن يدمج الحقل في الكائن الحالي. */
  write(value: unknown, currentRaw: unknown): unknown;
}

/** قيمة نصية بسيطة: نص بلا محارف تحكم، داخل الطول المسموح. */
export function validateText(value: unknown, minLength: number, maxLength: number): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (trimmed.length < minLength || trimmed.length > maxLength) return null;
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(trimmed)) return null;
  return trimmed;
}

/** عدد صحيح داخل المدى (بوحدة العرض). */
export function validateNumber(value: unknown, min: number, max: number): number | null {
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) return null;
  return value;
}

export function isWindow(value: unknown): value is AnnouncementWindow {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const startAt = (value as Record<string, unknown>).startAt;
  const endAt = (value as Record<string, unknown>).endAt;
  const ok = (v: unknown): boolean => v === null || (typeof v === "number" && Number.isInteger(v) && v > 0);
  return ok(startAt) && ok(endAt) && !(startAt !== null && endAt !== null && startAt! >= endAt!);
}

export function sameValue(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/* ── الإدخالات ──────────────────────────────────────────────────────────── */

function booleanSetting(
  base: Omit<ControlSetting, "type" | "validate" | "read" | "write" | "default"> & { default: boolean },
) {
  return {
    ...base,
    type: "boolean" as const,
    labels: base.labels ?? { true: "مفتوح", false: "مغلق" },
    validate: (value: unknown): boolean | null => (typeof value === "boolean" ? value : null),
    read: (raw: unknown): boolean => (typeof raw === "boolean" ? raw : (base.default as boolean)),
    write: (value: unknown): unknown => value,
  };
}

function textSetting(
  base: Omit<
    ControlSetting,
    "type" | "validate" | "read" | "write" | "default" | "minLength" | "maxLength"
  > & {
    default: string;
    maxLength: number;
    minLength?: number;
  },
) {
  const minLength = base.minLength ?? 1;
  const maxLength = base.maxLength ?? 500;
  return {
    ...base,
    type: "text" as const,
    minLength,
    maxLength,
    validate: (value: unknown): string | null => validateText(value, minLength, maxLength),
    read: (raw: unknown): string => (typeof raw === "string" ? raw : base.default),
    write: (value: unknown): unknown => value,
  };
}

function enumSetting(
  base: Omit<ControlSetting, "type" | "validate" | "read" | "write"> & { options: readonly ControlOption[] },
) {
  const values = base.options.map(option => option.value);
  return {
    ...base,
    type: "enum" as const,
    validate: (value: unknown): string | null =>
      typeof value === "string" && values.includes(value) ? value : null,
    read: (raw: unknown): string =>
      typeof raw === "string" && values.includes(raw) ? raw : String(base.default),
    write: (value: unknown): unknown => value,
  };
}

/** حدّ رقمي كائني المفتاح: حقل واحد داخل كائن rate.limits. */
function limitField(
  field: string,
  base: Omit<
    ControlSetting,
    "key" | "field" | "type" | "validate" | "read" | "write" | "scale" | "default" | "min" | "max"
  > & {
    scale?: number;
    default: number;
    min: number;
    max: number;
  },
): ControlSetting {
  const scale = base.scale ?? 1;
  return {
    ...base,
    key: "rate.limits",
    field,
    type: "number",
    scale,
    validate: (value: unknown): number | null => validateNumber(value, base.min ?? 1, base.max ?? 1_000_000),
    read: (raw: unknown): number => {
      const stored = (raw as Record<string, unknown> | null | undefined)?.[field];
      return typeof stored === "number" && Number.isInteger(stored) ? stored / scale : base.default;
    },
    write: (value: unknown, currentRaw: unknown): unknown => {
      const current = rawObject(currentRaw);
      return { ...current, [field]: Number(value) * scale };
    },
  };
}

/** حدّ رقمي في mk_settings (حدود السوق المزروعة). */
function marketLimit(
  key: string,
  base: Omit<
    ControlSetting,
    "key" | "store" | "type" | "validate" | "read" | "write" | "scale" | "default" | "min" | "max"
  > & {
    scale?: number;
    default: number;
    min: number;
    max: number;
  },
): ControlSetting {
  const scale = base.scale ?? 1;
  return {
    ...base,
    key,
    store: "mk",
    type: "number",
    scale,
    validate: (value: unknown): number | null => validateNumber(value, base.min ?? 1, base.max ?? 1_000_000),
    read: (raw: unknown): number => {
      const stored = Number(raw);
      return raw !== undefined && raw !== null && Number.isSafeInteger(stored) && stored > 0
        ? stored / scale
        : base.default;
    },
    write: (value: unknown): unknown => Number(value) * scale,
  };
}

function rawObject(raw: unknown): Record<string, unknown> {
  return raw !== null && typeof raw === "object" && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : {};
}

/** مفاتيح rate.limits السبعة المقبولة في الكائن القديم (كما كانت اليوم). */
export const RATE_LIMIT_KEYS = [
  "submissionsPerDay",
  "imagesPerDay",
  "reportsPerDay",
  "guestReadsPerMinute",
  "marketWritesPerMinute",
  "deliveryWritesPer10Min",
  "authStartsPerMinute",
] as const;

const LEGACY_DELIVERY_KEYS = [
  "delivery.evidence_expiry_warn_days",
  "delivery.max_fare_minor",
  "delivery.notify_no_reply_hours",
  "delivery.notifications_retention_days",
  "delivery.auto_close_reminder_hours",
  "delivery.pickup_reminder_minutes",
  "delivery.delivery_day_reminder_minutes",
  "delivery.evening_reminder_minutes",
  "delivery.repeat_flags_threshold",
  "delivery.route_request_duplicate_days",
];

export const CONTROL_GROUPS: readonly ControlGroup[] = [
  { id: "parts", name: "فتح الأقسام وإغلاقها" },
  { id: "maintenance", name: "الصيانة" },
  { id: "announcement", name: "رسالة للمستخدمين" },
  { id: "limits", name: "الحدود" },
];

export const MARKET_CLOSED_MESSAGE_DEFAULT =
  "السوق متوقف مؤقتاً بقرار من الإدارة. سيعود إلى العمل قريباً، وبياناتك محفوظة.";
export const DELIVERY_CLOSED_MESSAGE_DEFAULT = "التوصيل غير متاح الآن. سيعود قريباً، وبياناتك محفوظة.";
export const ASK_CLOSED_MESSAGE_DEFAULT = "«اسأل مايكرو» متوقف مؤقتاً بقرار من الإدارة. سيعود قريباً.";
export const SIGNUP_CLOSED_MESSAGE_DEFAULT =
  "التسجيل في مايكرو متوقف مؤقتاً. يمكن لحسابات المستخدمين الحاليين تسجيل الدخول كالمعتاد.";
export const MAINTENANCE_MESSAGE_DEFAULT =
  "مايكرو في صيانة الآن. يمكنك التصفح، وسيُعاد الحفظ بعد انتهاء الصيانة. ما كتبته باقٍ على شاشتك.";
export const DELIVERY_EVERYONE_CONFIRM =
  "التوصيل الجديدة غير مكتملة بعد. فتحها للجميع يعني أن كل مستخدم سيراها ويجربها. هل تريد المتابعة؟";

export const CONTROL_SETTINGS: readonly ControlSetting[] = [
  /* ── فتح الأقسام وإغلاقها ── */
  {
    key: "market.enabled",
    group: "parts",
    name: "السوق",
    description:
      "إيقافه يمنع أفعال البيع والشراء في السوق ويعرض رسالة الإغلاق للمستخدمين، وتشغيله يعيد السوق كما كان.",
    type: "boolean",
    default: true,
    labels: { true: "مفتوح", false: "مغلق" },
    /* الشكلان القديمان ("enabled"/"disabled") يبقيان مقبولين كما كانا اليوم. */
    validate: (value: unknown): boolean | null => {
      if (value === "enabled") return true;
      if (value === "disabled") return false;
      return typeof value === "boolean" ? value : null;
    },
    read: (raw: unknown): boolean => (rawObject(raw).market_enabled === false ? false : true),
    write: (value: boolean): unknown => ({ market_enabled: value }),
  },
  textSetting({
    key: "market.closed_message",
    group: "parts",
    name: "رسالة السوق المغلق",
    description: "تظهر للمستخدمين بدل أفعال السوق حين يكون مغلقًا.",
    default: MARKET_CLOSED_MESSAGE_DEFAULT,
    maxLength: 300,
  }),
  {
    key: "delivery_v2",
    group: "parts",
    name: "التوصيل",
    description:
      "مغلق: لا يراه أحد. للمختبرين فقط: يراه أصحاب الإيميلات في قائمة المختبرين. للجميع: يراه كل المستخدمين.",
    type: "enum",
    default: "testers",
    options: [
      { value: "closed", label: "مغلق" },
      { value: "testers", label: "للمختبرين فقط" },
      { value: "everyone", label: "للجميع" },
    ],
    confirmText: DELIVERY_EVERYONE_CONFIRM,
    confirmWhen: (value: unknown): boolean => value === "everyone",
    validate: (value: unknown): string | null => {
      /* القيم القديمة true/false تبقى مقبولة كما كانت (true = للجميع، false = للمختبرين). */
      if (value === true) return "everyone";
      if (value === false) return "testers";
      return typeof value === "string" && (DELIVERY_MODES as readonly string[]).includes(value)
        ? value
        : null;
    },
    read: (raw: unknown): string => deliveryModeOf(raw),
    write: (value: string): unknown => value,
  },
  textSetting({
    key: "delivery.closed_message",
    group: "parts",
    name: "رسالة التوصيل المغلق",
    description: "تظهر لمن لا يرى التوصيل (وهو مغلق، أو مفتوح للمختبرين فقط وليس منهم).",
    default: DELIVERY_CLOSED_MESSAGE_DEFAULT,
    maxLength: 300,
  }),
  booleanSetting({
    key: "ask.enabled",
    group: "parts",
    name: "اسأل مايكرو",
    description:
      "إيقافه يخفي زر «اسأل مايكرو» ويعرض رسالة الإغلاق في صفحته، ولا علاقة له بإعدادات المساعد الذكي.",
    default: true,
    labels: { true: "يعمل", false: "متوقف" },
  }),
  textSetting({
    key: "ask.closed_message",
    group: "parts",
    name: "رسالة «اسأل مايكرو» المغلق",
    description: "تظهر في صفحة «اسأل مايكرو» حين يكون متوقفاً.",
    default: ASK_CLOSED_MESSAGE_DEFAULT,
    maxLength: 300,
  }),
  booleanSetting({
    key: "signup.enabled",
    group: "parts",
    name: "إنشاء حسابات جديدة",
    description:
      "عند الإيقاف يدخل المستخدمون الحاليون كالمعتاد، ويرى من ليس له حساب رسالة الإغلاق، ولا يُمنع إنشاء أول حساب إدارة.",
    default: true,
    labels: { true: "مفتوح", false: "مغلق" },
  }),
  textSetting({
    key: "signup.closed_message",
    group: "parts",
    name: "رسالة التسجيل المغلق",
    description: "تظهر لمن يحاول إنشاء حساباً جديداً حين التسجيل مغلق.",
    default: SIGNUP_CLOSED_MESSAGE_DEFAULT,
    maxLength: 300,
  }),

  /* ── الصيانة ── */
  booleanSetting({
    key: "maintenance.enabled",
    group: "maintenance",
    name: "وضع الصيانة",
    description:
      "تشغيله يمنع كل حفظ من المستخدمين ويعرض رسالة الصيانة، ويبقى التصفح وتسجيل الدخول والخروج وتصدير البيانات وكل عمل الإدارة يعمل.",
    default: false,
    labels: { true: "مشغّل", false: "متوقف" },
  }),
  textSetting({
    key: "maintenance.message",
    group: "maintenance",
    name: "رسالة الصيانة",
    description: "تظهر للمستخدم حين يحاول الحفظ أثناء الصيانة.",
    default: MAINTENANCE_MESSAGE_DEFAULT,
    maxLength: 300,
  }),

  /* ── رسالة للمستخدمين ── */
  textSetting({
    key: "announcement.text",
    group: "announcement",
    name: "نص الرسالة",
    description:
      "تظهر مرة واحدة في أعلى التطبيق لكل جهاز حتى يغلقها المستخدم، وتُحذف حين تُمسح. تُعرض نصاً عادياً لا روابط ولا شيفرة.",
    default: "",
    minLength: 0,
    maxLength: 200,
  }),
  {
    key: "announcement.window",
    group: "announcement",
    name: "وقت الرسالة",
    description: "بداية ونهاية اختياريتان بتوقيت عمّان. فارغتان تعني أن الرسالة تظهر ما دام نصها موجوداً.",
    type: "window",
    default: { startAt: null, endAt: null },
    validate: (value: unknown): AnnouncementWindow | null =>
      isWindow(value) ? { startAt: value.startAt, endAt: value.endAt } : null,
    read: (raw: unknown): AnnouncementWindow => (isWindow(raw) ? raw : { startAt: null, endAt: null }),
    write: (value: AnnouncementWindow): unknown => value,
  },

  /* ── الحدود: ما يقرأه الكود فعلاً من rate.limits ── */
  limitField("imagesPerDay", {
    group: "limits",
    name: "صور اليوم لكل حساب",
    description: "أعلى عدد صور يرفعه الحساب في اليوم.",
    unit: "صورة في اليوم",
    default: 60,
    min: 5,
    max: 1000,
  }),
  limitField("authStartsPerMinute", {
    group: "limits",
    name: "محاولات الدخول من الشبكة الواحدة",
    description: "أعلى عدد محاولات بدء الدخول في الدقيقة من الشبكة الواحدة، للحماية من إساءة الاستعمال.",
    unit: "محاولة في الدقيقة",
    default: 10,
    min: 2,
    max: 120,
  }),
  limitField("guestReadsPerMinute", {
    group: "limits",
    name: "تصفح الزائر",
    description: "أعلى عدد طلبات تصفح في الدقيقة للزائر الواحد أو الشبكة الواحدة.",
    unit: "طلب في الدقيقة",
    default: 600,
    min: 60,
    max: 6000,
  }),
  limitField("marketWritesPerMinute", {
    group: "limits",
    name: "كتابات السوق لكل حساب",
    description: "أعلى عدد أفعال كتابة في السوق (حفظ، تواصل، بلاغ) في الدقيقة للحساب الواحد.",
    unit: "فعل في الدقيقة",
    default: 60,
    min: 5,
    max: 600,
  }),
  limitField("deliveryWritesPer10Min", {
    group: "limits",
    name: "كتابات التوصيل لكل حساب",
    description: "أعلى عدد أفعال كتابة في التوصيل كل 10 دقائق للحساب الواحد.",
    unit: "فعل كل 10 دقائق",
    default: 30,
    min: 5,
    max: 300,
  }),

  /* ── الحدود: ما يقرأه الكود فعلاً من mk_settings ── */
  marketLimit("market.contact_daily_distinct_vendors", {
    group: "limits",
    name: "التواصل اليومي في السوق",
    description: "أعلى عدد موردين مختلفين يتواصل معهم المستخدم في اليوم الواحد.",
    unit: "مورّداً في اليوم",
    default: 50,
    min: 1,
    max: 500,
  }),
  marketLimit("market.reachability_after_ms", {
    group: "limits",
    name: "مهلة سؤال «هل وصلت إلى المورّد؟»",
    description: "بعد هذه المدة يُسأل المستخدم هل وصل إلى المورّد الذي تواصل معه.",
    unit: "ثانية",
    default: 30,
    min: 5,
    max: 600,
    scale: 1000,
  }),
  marketLimit("market.view_count_window_days", {
    group: "limits",
    name: "مدة عدّ مشاهدات الإعلان",
    description: "المدة التي تُحسب خلالها مشاهدات الإعلان المعروضة لعددها.",
    unit: "يوماً",
    default: 30,
    min: 1,
    max: 365,
  }),
  marketLimit("market.similar_limit", {
    group: "limits",
    name: "عدد الإعلانات المشابهة",
    description: "أعلى عدد إعلانات مشابهة تظهر تحت الإعلان.",
    unit: "إعلاناً",
    default: 10,
    min: 1,
    max: 50,
  }),
  marketLimit("market.active_listings_limit", {
    group: "limits",
    name: "إعلانات المورّد النشطة",
    description: "أعلى عدد إعلانات نشطة (منشورة) للمورّد الواحد في الوقت نفسه.",
    unit: "إعلاناً",
    default: 50,
    min: 1,
    max: 500,
  }),
  marketLimit("market.trust.accepted_listings", {
    group: "limits",
    name: "إعلانات الثقة",
    description: "عدد الإعلانات المقبولة التي يحتاجها المورّد ليظهر عليه وسم الثقة.",
    unit: "إعلاناً",
    default: 3,
    min: 1,
    max: 100,
  }),
  marketLimit("market.trust.no_proven_report_days", {
    group: "limits",
    name: "مدة خلوّ المورّد من البلاغات",
    description: "عدد الأيام التي يجب أن يخلو فيها المورّد من البلاغات المؤكدة ليظهر عليه وسم الثقة.",
    unit: "يوماً",
    default: 90,
    min: 1,
    max: 3650,
  }),

  /* ── المقبول في المسار كما كان اليوم، ولا يُرسم في المركز ── */
  /* قائمة المختبرين تُحرَّر من بطاقتها القائمة (تبقى في مكانها اليوم). */
  {
    key: "delivery_v2_testers",
    group: "parts",
    name: "مختبرو التوصيل الجديد",
    description: "تُحرَّر من صفحة الإعدادات.",
    type: "text",
    default: null,
    exposed: false,
    validate: (value: unknown): unknown => {
      if (!Array.isArray(value) || value.length > 200) return null;
      const emails = readTesterEmails(value);
      return emails.length === value.length ? emails : null;
    },
    /* كما كان اليوم: القراءة تعيد المخزّن كما هو (null قبل أول حفظ). */
    read: (raw: unknown): unknown => raw,
    write: (value: unknown): unknown => value,
  },
  /* كائن rate.limits كاملاً بالشكل القديم (مفاتيح جزئية) — كما كان اليوم. */
  {
    key: "rate.limits",
    group: "limits",
    name: "حدود الاستعمال (الكائن القديم)",
    description: "يُقبل كما كان اليوم.",
    type: "text",
    default: null,
    exposed: false,
    validate: (value: unknown): unknown => {
      if (value === null || typeof value !== "object" || Array.isArray(value)) return null;
      const parsed = value as Record<string, unknown>;
      const out: Record<string, number> = {};
      for (const key of RATE_LIMIT_KEYS) {
        const raw = parsed[key];
        if (raw === undefined) continue;
        if (typeof raw !== "number" || !Number.isInteger(raw) || raw < 1 || raw > 1_000_000) return null;
        out[key] = raw;
      }
      return Object.keys(out).length === 0 ? null : out;
    },
    read: (raw: unknown): unknown => raw,
    write: (value: unknown): unknown => value,
  },
  /* إعدادات التوصيل القديمة: تبقى مقبولة في المسار (سلوك اليوم) ولا تُرسم. */
  ...LEGACY_DELIVERY_KEYS.map((key): ControlSetting => ({
    key,
    group: "limits",
    name: key,
    description: "إعداد توصيل قديم — مقبول في المسار كما كان اليوم.",
    type: "text",
    default: null,
    exposed: false,
    validate: (value: unknown): unknown => validateDeliveryV2SettingValue(key, value),
    read: (raw: unknown): unknown => raw,
    write: (value: unknown): unknown => value,
  })),
];

/** المفاتيح التي تُقرأ في استجابة الجلسة وفي بوابات المسار (المفاتيح العامة). */
export const CONTROL_SWITCH_KEYS = [
  "market.enabled",
  "market.closed_message",
  "delivery_v2",
  "delivery.closed_message",
  "ask.enabled",
  "ask.closed_message",
  "signup.enabled",
  "signup.closed_message",
  "maintenance.enabled",
  "maintenance.message",
  "announcement.text",
  "announcement.window",
] as const;

/** يجد مدخل القائمة بالمفتاح والحقل (الحقل undefined للإعداد الكامل). */
export function findControlSetting(
  settings: readonly ControlSetting[],
  key: string,
  field?: string,
): ControlSetting | undefined {
  return settings.find(
    setting =>
      setting.key === key && (field === undefined ? setting.field === undefined : setting.field === field),
  );
}

/** المدخلات المعروضة في المركز (بترتيب القائمة). */
export function exposedControlSettings(settings: readonly ControlSetting[]): ControlSetting[] {
  return settings.filter(setting => setting.exposed !== false);
}

/** نص القيمة كما تُعرض للمدير. */
export function controlValueLabel(setting: ControlSetting, value: unknown): string {
  if (setting.type === "boolean") {
    const labels = setting.labels ?? { true: "مفتوح", false: "مغلق" };
    return value === true ? labels.true : labels.false;
  }
  if (setting.type === "enum") {
    return setting.options?.find(option => option.value === value)?.label ?? String(value);
  }
  if (setting.type === "text") {
    return value === "" ? "—" : String(value);
  }
  if (setting.type === "window") {
    const window = value as AnnouncementWindow | null;
    return JSON.stringify(window ?? { startAt: null, endAt: null });
  }
  return setting.unit === undefined ? String(value) : `${String(value)} ${setting.unit}`;
}
