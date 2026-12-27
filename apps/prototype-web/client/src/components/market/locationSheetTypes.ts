/**
 * locationSheetTypes — سوق Micro (الموجة 2 — أمر docs/market/orders/wave-2.md
 * الخطوة 5): الأنواع والثوابت والمساعدات النقية لورقة المدينة والمنطقة M-08
 * بأوضاعها الثلاثة (filter/picker/cities — القرار 9 وجدول M-08). قسمة
 * الملف الأصلية (LocationSheet.tsx) إلى أجزائه الطبيعية بأمر المالك
 * (الفصل لا الإرساء — حل فشل حارس حجم الملف): هذا الملف النقائي بلا JSX،
 * والصفوف في LocationSheetRows.tsx، وصفحة المدينة في LocationSheetCityPage.tsx،
 * والقشرة (الحالة والأوضاع والشريط) في LocationSheet.tsx.
 */

import type { BrowseListingsParams, MarketCityDto } from "@/application/market";
import type { MkStringKey } from "@/application/market/strings";
import { areaNameMatches, normalizeArabicText } from "@/application/market";

export type LocationSheetMode = "filter" | "picker" | "cities";

/** اختيار فلتر الموقع (M-03/M-04): مدن كاملة أو مناطق محددة — «أو» بينهما. */
export interface LocationFilterSelection {
  cityIds: number[];
  areaIds: number[];
}

/** اختيار واحد (picker): مدينة ومنطقة اختيارية («منطقتي» — MK-13). */
export interface LocationPick {
  cityId: number;
  areaId: number | null;
}

/** أعداد الموقع من facets: مدينة ثم منطقة (تعاد مع كل فتح في filter). */
export interface LocationSheetCounts {
  cities: Map<number, number>;
  areas: Map<number, number>;
}

export interface LocationSheetProps {
  mode: LocationSheetMode;
  open: boolean;
  onDismiss: () => void;
  /** القائمة الكاملة (14 مدينة بمناطقها) — من marketCities() المحملة مرة. */
  cities: MarketCityDto[];
  /** الأعداد — filter وحده (M-08 «الأداء»). */
  counts?: LocationSheetCounts | null;
  /** الاختيار المطبق حالياً (filter/cities) — نسخة العمل تعمل فوقه. */
  selection?: LocationFilterSelection;
  onApply?: (selection: LocationFilterSelection) => void;
  /** picker: الاختيار يغلق فوراً (بلا شريط أفعال). */
  onPick?: (pick: LocationPick) => void;
  /** العنوان (الافتراضي «الموقع»؛ «أين مشروعك؟» لسؤال «منطقتي»). */
  title?: string;
  /** معاملات الأب المطبقة بلا بعد الموقع (filter): فوقها يحسب العد المتأخر. */
  countParams?: BrowseListingsParams | null;
  /** الرقم الحالي الأولي (العدد الكلي الحالي للشبكة) يظهر قبل أول تحديث. */
  initialCount?: number | null;
  /** سوق-60 (أمر باقي السوق): ورقة موقع الإعلان وحدها — المنطقة إلزامية
   * (S-05.3: مدينة ومنطقة) فيُخفى «كل {المدينة}»؛ «منطقتي» والفلاتر
   * والترتيب كما هي (المنطقة فيها اختيارية — MK-13). */
  areaRequired?: boolean;
}

/** صف منطقة واحد في القوائم (الأولى وصفحة المدينة والبحث المسطح). */
export interface AreaRowItem {
  city: MarketCityDto;
  areaId: number;
  areaName: string;
  count: number;
}

/** «الأكثر إعلانات» — أكثر مناطق المدينة إعلانات (المواصفة M-08). */
export const TOP_AREAS_LIMIT = 8;

/** النافذة المقصوصة (M-08 «الأداء»: 223 صفاً بلا مكتبة جديدة). */
export const VIRTUAL_ROW_HEIGHT = 48;
const VIRTUAL_WINDOW = 14;
const VIRTUAL_OVERSCAN = 6;

/** حجم نافذة الصفوف المعروضة حول موضع التمرير (مع الفراغين). */
export function virtualWindow(): number {
  return VIRTUAL_WINDOW + VIRTUAL_OVERSCAN * 2;
}

/** أول صف مرئي حول موضع التمرير الحالي (مع تجاوز مزدوج للاتجاهين). */
export function virtualFirstRow(scrollTop: number): number {
  return Math.max(0, Math.floor(scrollTop / VIRTUAL_ROW_HEIGHT) - VIRTUAL_OVERSCAN);
}

/** تطابق الاسم — العربية دائماً واللاتينية بعد التطبيق (الموجة 8 — MK-06
 * منفّذ): مطابقة التوأم areaNameMatches من marketText (المساران بتطبيعيهما). */
export const nameMatches = areaNameMatches;

/** مواضع الاسم الأصلي المقابلة لأول تطابق مطبّع (الإبراز body-strong). */
export function highlightRange(name: string, query: string): [number, number] | null {
  const normalized = normalizeArabicText(query);
  if (normalized === "") return null;
  /* كل محرف أصلي يقابل محرفاً مطبعاً واحداً في الحالة السائدة (بلا تشكيل). */
  const chars: { flat: string; index: number }[] = [];
  for (let i = 0; i < name.length; i += 1) {
    const ch = name[i]!;
    if (/[\u064B-\u0652]/.test(ch)) continue; /* تشكيل يُهمل */
    chars.push({ flat: normalizeArabicText(ch), index: i });
  }
  const flattened = chars.map(part => part.flat).join("");
  const at = flattened.indexOf(normalized);
  if (at < 0) return null;
  const start = chars[at]?.index ?? 0;
  const end = chars[at + normalized.length - 1]?.index ?? start;
  return [start, Math.max(start + 1, end + 1)];
}

/** ملخص عدد المناطق المختارة تحت مدينة («منطقة واحدة»/«منطقتان»/«{N} مناطق»). */
export function areasCountText(
  count: number,
  t: (key: MkStringKey) => string,
  tf: (key: MkStringKey, vars: Record<string, string | number>) => string,
): string {
  if (count === 1) return t("mk.loc.one_area");
  if (count === 2) return t("mk.loc.two_areas");
  return tf("mk.loc.n_areas", { N: String(count) });
}

/** ترتيب المناطق أبجدياً و«أخرى» آخرها — مع عناوين الحروف عند تغيرها. */
export function alphabeticalAreas(areas: AreaRowItem[]): { letter: string | null; area: AreaRowItem }[] {
  const sorted = [...areas].sort((a, b) => {
    if (a.areaName === "أخرى") return 1;
    if (b.areaName === "أخرى") return -1;
    return a.areaName.localeCompare(b.areaName, "ar");
  });
  const out: { letter: string | null; area: AreaRowItem }[] = [];
  let lastLetter: string | null = null;
  for (const area of sorted) {
    const letter = area.areaName.slice(0, 1);
    const changed = letter !== lastLetter && area.areaName !== "أخرى";
    out.push({ letter: changed ? letter : null, area });
    lastLetter = letter;
  }
  return out;
}
