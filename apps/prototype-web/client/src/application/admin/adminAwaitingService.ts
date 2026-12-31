/**
 * لوحة الإدارة — الخطوة 4 (أ.4): خدمة «بانتظارك» العميلية — قراءة الصفوف
 * الموحدة من نقطة الخادم الواحدة GET /api/admin/awaiting، والمصادر الفاشلة
 * (علامة القسم الفاشل)، والفئات الأربع وفلتر القسم الواحد على الواجهة.
 *
 * وحدة منفصلة في بيت application/admin كما بقية أبواب الإدارة: لا تقرأ
 * ولا تكتب أي سجل مالي، والمسار محمي خادميًا (المدير وحده).
 */

import { apiFetch } from "@/application/network";

/** أقسام لوحة الإدارة كما تُعرض في الفلتر (أ.4): الكل، السوق، التوصيل. */
export type AdminAwaitingSectionFilter = "all" | "market" | "delivery";

/** صف موحد واحد من صفوف «بانتظارك» — كما تعيده النقطة الخادمية حرفياً. */
export interface AdminAwaitingRow {
  /** مفتاح الصف الثابت: `${type}:${targetId}`. */
  id: string;
  /** رمز النوع الثابت (مرجعه الجزء 6 من المواصفة). */
  type: string;
  /** اسم النوع كما يظهر للمدير: «حجز لدى الإدارة». */
  typeName: string;
  section: "market" | "delivery";
  /** 1 أغراض ومبالغ وسلامة، 2 ينتظرون قراراً، 3 محتوى وجودة، 4 متابعة. */
  category: 1 | 2 | 3 | 4;
  /** وقت دخول العنصر الطابور (مللي) — أو null للوثائق (موعد لا عمر). */
  createdAt: number | null;
  /** موعد الانتهاء للوثائق (مللي) — وإلا null. */
  deadlineAt: number | null;
  /** الموضوع ورقمه: «الحجز 20931 · نقل أثاث». */
  subject: string;
  /** سطر القائمة: «مورد جديد · 6 صور» — أو null حين لا معلومة إضافية. */
  line: string | null;
  /** عدد المجمّع حين يُجمع السبب — وإلا null. */
  count: number | null;
  /** الرابط الذي يفتحه الصف داخل الإطار. */
  href: string;
  /** معرّف ما يفتحه الصف — لوضع التضمين في الواجهة. */
  targetId: string;
}

/** استجابة النقطة الخادمية الموحدة. */
export interface AdminAwaitingResponse {
  rows: AdminAwaitingRow[];
  /** رموز المصادر الفاشلة (أ.4: فشل مصدر واحد لا يُسقط القائمة). */
  failed: string[];
  computedAt: number;
}

/** عناوين الفئات الأربع بأرقامها (أ.4) — بالترتيب نفسه من الخادم. */
export const AWAITING_CATEGORY_TITLES: readonly { category: 1 | 2 | 3 | 4; title: string }[] = [
  { category: 1, title: "أغراض ومبالغ وسلامة" },
  { category: 2, title: "ينتظرون قراراً" },
  { category: 3, title: "محتوى وجودة" },
  { category: 4, title: "متابعة" },
];

/** أسماء أقسام الفلتر كما تُعرض (أ.4). */
export const AWAITING_SECTION_LABELS: Record<"market" | "delivery", string> = {
  market: "السوق",
  delivery: "التوصيل",
};

/** المصادر الخادمية التي تنتمي لكل قسم — لتحويل الفشل الجزئي إلى رسالة
 * القسم (أ.4: «لم نتمكن من تحميل طوابير {القسم}.»). */
const FAILED_SOURCE_SECTIONS: Record<string, "market" | "delivery"> = {
  cases: "delivery",
  driver_applications: "delivery",
  driver_changes: "delivery",
  flags: "delivery",
  documents: "delivery",
  route_requests: "delivery",
  market_listings: "market",
  market_verification: "market",
  market_reports: "market",
};

/** الأقسام التي فشل تحميل بعض طوابيرها — بلا تكرار وبترتيب الفلتر. */
export function failedSectionsOf(failed: string[]): ("market" | "delivery")[] {
  const sections = new Set<"market" | "delivery">();
  for (const source of failed) {
    const section = FAILED_SOURCE_SECTIONS[source];
    if (section !== undefined) sections.add(section);
  }
  const order: ("market" | "delivery")[] = ["market", "delivery"];
  return order.filter(section => sections.has(section));
}

/** عمر العنصر بلغة مباشرة (أ.4: «منذ 5 ساعات») — من وقت الخادم الذي
 * تعيده النقطة، لا من ساعة العميل وحدها. */
/* عمر العنصر بلغة مباشرة (أ.4: «منذ 5 ساعات» و«تنتهي بعد {N} يوم») — من
 * وقت الخادم الذي تعيده النقطة لا من ساعة العميل وحدها. تجزئة زمنية
 * صرفة للعرض (سوابقها الموثقة في استثناءات STR-038: فرق أيام للتعرض
 * وقسمة عرض الكمية) — لا تقريب مال ولا كمية (Math.floor هنا يفكك
 * المدة ولا يقرب قيمة). */
export function awaitingAgeLabel(createdAt: number | null, deadlineAt: number | null, now: number): string {
  if (deadlineAt !== null) {
    const days = Math.floor((deadlineAt - now) / (24 * 60 * 60 * 1000));
    return days < 0 ? "منتهية" : `تنتهي بعد ${days} يوم`;
  }
  if (createdAt === null) return "بلا وقت معلوم";
  const minutes = Math.floor((now - createdAt) / 60000);
  if (minutes < 1) return "الآن";
  if (minutes < 60) return `منذ ${minutes} دقيقة`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `منذ ${hours} ساعة`;
  const days = Math.floor(hours / 24);
  return `منذ ${days} يوم`;
}

/** التنبيه الوحيد على العمر (أ.4): «حجز لدى الإدارة» أقدم من 24 ساعة. */
export const AWAITING_AGE_ALERT_MS = 24 * 60 * 60 * 1000;

export function isAwaitingAgeAlerted(row: AdminAwaitingRow, now: number): boolean {
  return (
    row.type === "delivery.case" && row.createdAt !== null && now - row.createdAt > AWAITING_AGE_ALERT_MS
  );
}

export async function fetchAdminAwaiting(signal?: AbortSignal): Promise<AdminAwaitingResponse> {
  return apiFetch<AdminAwaitingResponse>("/api/admin/awaiting", { signal });
}
