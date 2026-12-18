/**
 * خريطة أيقونات سوق Micro v2 (الموجة 1): أسماء الأيقونات المخزنة في
 * `mk_category.icon` هي أسماء Phosphor من المواصفة (جدول 3.7)، والمكتبة
 * المتاحة في هذا المستودع هي lucide-react — فتُعرض كل اسم على أقرب مكافئ
 * بالوزن نفسه، وتُسجَّل الخريطة كاملة في تقرير الموجة (قاعدة المواصفة
 * 2.3.2: إن غاب الاسم يُختار أقرب بديل ويُسجَّل؛ وموجود المستودع وحده
 * يحدد الأسرة). بلا لون جديد ولا مقاس جديد — الرموز القائمة فقط.
 */

import {
  ArrowLeft,
  ArrowUpDown,
  BadgeCheck,
  Bell,
  Download,
  Ban,
  Bookmark,
  Briefcase,
  BrickWall,
  Brush,
  Camera,
  Check,
  ChevronDown,
  CircleCheck,
  CircleDashed,
  Clock,
  CirclePause,
  CircleX,
  Cog,
  CookingPot,
  Copy,
  Cross,
  Droplet,
  Factory,
  Flag,
  EyeOff,
  GripVertical,
  HardHat,
  Hourglass,
  History,
  Info,
  LayoutGrid,
  MapPin,
  MoreHorizontal,
  MapPinned,
  MessageCircle,
  Monitor,
  NotebookPen,
  Pencil,
  Timer,
  Package,
  Phone,
  Plus,
  Printer,
  Search,
  Share2,
  ShieldCheck,
  Shirt,
  ShoppingBasket,
  SlidersHorizontal,
  Sprout,
  Store,
  Trees,
  Truck,
  Wallet,
  Wrench,
  X,
  type LucideIcon,
  Image,
  Minus,
  Trash2,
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
  /* الموجة 3 (أمر wave-3.md — مواصفة 2.3.2: أيقونات التفاصيل والتواصل
   * بمكافئات lucide القريبة بالوزن نفسه — سجلت في تقرير الموجة): map-pin /
   * clock / payment / min-order / availability / service-area (جدول M-09-7)،
   * وphone / whatsapp / report / safety / share / copy / forward / info /
   * prohibit (الأوراق والشريط). «forward» في RTL يتقدم لليسار فمكافئه
   * ArrowLeft (لا انعكاس آلي لأيقونات lucide). */
  mapPin: MapPin,
  minOrder: Package,
  availability: CircleCheck,
  payment: Wallet,
  serviceArea: MapPinned,
  clock: Clock,
  phone: Phone,
  whatsapp: MessageCircle,
  report: Flag,
  safety: ShieldCheck,
  share: Share2,
  copy: Copy,
  forward: ArrowLeft,
  info: Info,
  prohibit: Ban,
  /* الموجة 4 (سوق Micro — أمر wave-4.md الخطوة 3؛ مظلة MK-11 نفسها):
   * أقرب مكافئ lucide لعناصر المحرر — الكاميرا والصورة والإمساك والحذف
   * والناقص والسهمان لتقديم الصورة وتأخيرها. */
  camera: Camera,
  image: Image,
  grip: GripVertical,
  trash: Trash2,
  minus: Minus,
  /* الموجة 5 (سوق Micro — أمر wave-5.md الخطوة 4؛ مظلة MK-11 نفسها):
   * مكافئات lucide القريبة بالوزن نفسه لشارات 2.1.10 (PencilSimple
   * وHourglassSimple وNotePencil وXCircle وCheckCircle وClockCountdown
   * وEyeSlash وPauseCircle) وزر «⋯» في صف إعلاناتي (DotsThree). */
  pencil: Pencil,
  hourglass: Hourglass,
  notePencil: NotebookPen,
  xCircle: CircleX,
  checkCircle: CircleCheck,
  clockCountdown: Timer,
  eyeSlash: EyeOff,
  pauseCircle: CirclePause,
  moreHorizontal: MoreHorizontal,
  /* الموجة 6 (سوق Micro — أمر wave-6.md الخطوتان 0 و3؛ مظلة MK-11 نفسها):
   * جرس M-01 (Bell لمكافئ Phosphor Bell) وأيقونة الدعوة install (Download
   * لمكافئ DownloadSimple) — يدخلان عبر المظلة الموصولة نفسها. */
  bell: Bell,
  install: Download,
} as const;
