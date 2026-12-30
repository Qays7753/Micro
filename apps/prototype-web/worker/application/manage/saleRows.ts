/**
 * M5.2 (Manage v2 phase 5 — UX §2.0 C-09 «صف الطلب»): قراءة صفوف الطلب —
 * كل ما يحتاجه صف P-10 وP-12 وP-20 من حقول C-09: الاسم (أو لnull
 * «بدون اسم») ووصف أول بند والحالة §6 ونص «المدفوع…» (فلس §8.2 الخام
 * + النصان الجاهزان بالصيغتين — F5 قرار المالك AQ-1).
 *
 * الأرقام كلها من موديول القراءة الواحد (computeManageFigures — لا تنفيذ
 * ثانٍ لأرقام §8/§8.2 أبدًا): هذه الوحدة تضيف حقول العرض وحدها (وصف أول
 * بند من sale_line) وتعيد استخدام أشكال الموديول كما هي. M5.3 تمدّها
 * بتفاصيل الطلب (P-21) من المصدر نفسه.
 */
import type postgres from "postgres";
import { computeManageFigures, moneyFigure } from "./readModel.js";

/** صف C-09: حقول العرض + أرقام §8.2 الخام من موديول القراءة. */
export interface SaleRow {
  id: string;
  /** نق12 (أمر المالك 28/12/2026 — manage-batch-a): رقم الطلب القصير. */
  orderNo: number | null;
  /** نق1 (أمر المالك 28/12/2026 — manage-batch-a): الوقت والمدة بالدقائق. */
  plannedTimeMinutes: number | null;
  plannedDurationMinutes: number | null;
  status: string;
  customerName: string | null;
  /** ق2 (27/12/2026): العنوان الحر كما خُزن والجاهز للعرض (الحقل الوحيد
   *  الذي تعرضه الشاشات — يركّبه الخادم: العنوان أو «الكمية × أول منتج
   *  + عدد الباقي»؛ لا تركيب في الواجهة). */
  title: string | null;
  titleText: string;
  firstLineDescription: string;
  /** ش2 (أمر «البحث داخل الصفحات» 30/12/2026 — DOC-071): أوصاف كل بنود
   *  الطلب بترتيبها — للبحث المحلي في «طلباتي» بلا طلب جديد (كل بيانات
   *  الصفحة محمّلة). */
  lineDescriptions: string[];
  plannedDeliveryOn: string;
  deliveredOn: string | null;
  tracked: boolean;
  hiddenFromTracker: boolean;
  /** §6/§8.2: المدفوع ومنه — قبل التسليم بلا سعر نهائي: ofFils null. */
  paidFils: number;
  ofFils: number | null;
  /** F5 (قرار المالك AQ-1 على R-20): نصا «المدفوع…» بصيغة التقرير
   *  (٣ منازل) جاهزان من الخادم لكل قوائم C-09 خارج «مشروعي الآن»
   *  (P-12 وP-20 وغيرهما) — القيمة جاهزة ولا تنسيق بالعميل. */
  paidTextReport: string;
  ofTextReport: string | null;
  /** F5: نصا «المدفوع…» بصيغة اللوحة (مدوّرة) لسطح «مشروعي الآن» (P-10)
   *  وحده — جاهزان من الخادم كذلك. */
  paidTextDashboard: string;
  ofTextDashboard: string | null;
  /** «المبلغ كاملاً» = السعر النهائي − الدفعات (null بلا سعر نهائي). */
  fullAmountFils: number | null;
}

/** F5 (قرار المالك AQ-1): نصا المؤشر بالصيغتين من المنسّق الوحيد —
 * التقرير ٣ منازل دائمًا، واللوحة مدوّرة — و«د» ملتصقة بكل منهما (R-22). */
function paidIndicatorTexts(paidFils: number, ofFils: number | null) {
  const paid = moneyFigure(paidFils);
  const of = ofFils === null ? null : moneyFigure(ofFils);
  return {
    paidTextReport: paid.text,
    ofTextReport: of?.text ?? null,
    paidTextDashboard: paid.textDashboard,
    ofTextDashboard: of?.textDashboard ?? null,
  };
}

/** صفوف الطلب كلها بأشكال §8.2 + وصف أول بند. */
export async function readSaleRows(sql: postgres.Sql, projectId: string, today: string): Promise<SaleRow[]> {
  const figures = await computeManageFigures(sql, projectId, today, "month");

  // أوصاف بنود كل طلب بترتيبها — قراءة عرض خالصة فوق الأشكال؛ أول بند
  // للعرض كما كان (ترتيب الإنشاء) وكلها للبحث المحلي (ش2 — DOC-071).
  const lines = (await sql`
    SELECT sale_id, description
    FROM sale_line
    WHERE project_id = ${projectId}
    ORDER BY sale_id, position`) as Array<{ sale_id: string; description: string }>;
  const descriptionsBySale = new Map<string, string[]>();
  for (const line of lines) {
    const key = String(line.sale_id);
    const descriptions = descriptionsBySale.get(key) ?? [];
    descriptions.push(String(line.description));
    descriptionsBySale.set(key, descriptions);
  }
  const firstLine = new Map(
    [...descriptionsBySale].map(([saleId, descriptions]) => [saleId, descriptions[0] ?? ""] as const),
  );

  return figures.salesList.map(sale => ({
    id: sale.id,
    orderNo: sale.orderNo,
    plannedTimeMinutes: sale.plannedTimeMinutes,
    plannedDurationMinutes: sale.plannedDurationMinutes,
    status: sale.status,
    customerName: sale.customerName,
    title: sale.title,
    titleText: sale.titleText,
    firstLineDescription: firstLine.get(sale.id) ?? "",
    lineDescriptions: descriptionsBySale.get(sale.id) ?? [],
    plannedDeliveryOn: sale.plannedDeliveryOn,
    deliveredOn: sale.deliveredOn,
    tracked: sale.tracked,
    hiddenFromTracker: sale.hiddenFromTracker,
    paidFils: sale.paid.paidFils,
    ofFils: sale.paid.ofFils,
    ...paidIndicatorTexts(sale.paid.paidFils, sale.paid.ofFils),
    fullAmountFils: sale.fullAmountFils,
  }));
}
