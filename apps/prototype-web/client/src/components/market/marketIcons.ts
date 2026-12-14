/**
 * خريطة أيقونات سوق Micro v2 (الموجة 1): أسماء الأيقونات المخزنة في
 * `mk_category.icon` هي أسماء Phosphor من المواصفة (جدول 3.7)، والمكتبة
 * المتاحة في هذا المستودع هي lucide-react — فتُعرض كل اسم على أقرب مكافئ
 * بالوزن نفسه، وتُسجَّل الخريطة كاملة في تقرير الموجة (قاعدة المواصفة
 * 2.3.2: إن غاب الاسم يُختار أقرب بديل ويُسجَّل؛ وموجود المستودع وحده
 * يحدد الأسرة). بلا لون جديد ولا مقاس جديد — الرموز القائمة فقط.
 */

import {
  ArrowUpDown,
  BadgeCheck,
  Bookmark,
  Briefcase,
  BrickWall,
  Brush,
  Check,
  ChevronDown,
  CircleDashed,
  Clock,
  Cog,
  CookingPot,
  Cross,
  Droplet,
  Factory,
  HardHat,
  History,
  LayoutGrid,
  Monitor,
  Package,
  Plus,
  Printer,
  Search,
  Shirt,
  ShoppingBasket,
  SlidersHorizontal,
  Sprout,
  Store,
  Trees,
  Truck,
  Wrench,
  X,
  type LucideIcon,
} from "lucide-react";

/** جدول 3.7 — اسم الأيقونة في قاعدة البيانات (Phosphor) → مكافئ lucide. */
const CATEGORY_ICONS: Record<string, LucideIcon> = {
  Package,
  Basket: ShoppingBasket,
  Plant: Sprout,
  TShirt: Shirt,
  Tree: Trees,
  Wall: BrickWall,
  Printer,
  Broom: Brush,
  Drop: Droplet,
  Wrench,
  CookingPot,
  Engine: Cog,
  Storefront: Store,
  FirstAidKit: Cross,
  Desktop: Monitor,
  Toolbox: Wrench,
  TruckTrailer: Truck,
  HardHat,
  Briefcase,
  DotsThreeCircle: CircleDashed,
};

/** البلاطة الأخيرة في M-01: «كل الأقسام» (SquaresFour في المواصفة). */
export const ALL_CATEGORIES_TILE_ICON: LucideIcon = LayoutGrid;

/** أيقونة قسم بالاسم المخزن — بديل محايد إن غاب الاسم (بلا مساحة فارغة). */
export function categoryIconByName(name: string | null): LucideIcon {
  if (name !== null && name in CATEGORY_ICONS) return CATEGORY_ICONS[name];
  return CircleDashed;
}

/** الأيقونات الدلالية المشتركة لمكوّنات التصفح (2.3.2 بمكافئاتها). */
export const MARKET_ICONS = {
  save: Bookmark,
  verified: BadgeCheck,
  search: Search,
  clear: X,
  history: Clock,
  recent: History,
  add: Plus,
  delivery: Truck,
  fallback: CircleDashed,
  /* الموجة 2 (أمر wave-2.md — مواصفة 2.3.2: filters = SlidersHorizontal
   * Regular 16 وsort = ArrowsDownUp 16): أقرب مكافئ lucide بالوزن نفسه
   * (MK-11 — مظلة MK-02 لخريطة الأيقونات). */
  filters: SlidersHorizontal,
  sort: ArrowUpDown,
  chevron: ChevronDown,
  check: Check,
} as const;
