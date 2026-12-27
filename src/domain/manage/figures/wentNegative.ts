/**
 * ر2 (أمر المالك — المرحلة 3 المالية 27/12/2026، عبر DOC-055): العلامة على
 * الحركة التي أنزلت الصندوق تحت الصفر.
 *
 * القاعدة (نص القبول): الحركة المعلَّمة هي التي نقلت رصيد صندوقها من صفر
 * أو أكثر إلى أقل من صفر. مثال: صندوق فيه 50، ثم مصروف 80، ثم 10 —
 * العلامة على 80 وحده. الإلغاء والتصحيح يعيدان الحساب (قيود المعكوس
 * وأصله يلغي بعضهما في المشي، والعلامة على القيد المعكوس تسقط). رصيد
 * افتتاحي غير معروف: لا علامة (مشاؤه بلا بداية معلومة).
 *
 * الدالة نقية صرف (R-6: لا ساعة ولا عشوائية): تمر على قيود BOX بترتيب
 * effective_on ثم created_at — بمرور واحد لكل صندوق. المشي يشمل كل
 * القيود (فعّالة ومعكوسة معاً) فتلغي أزواج العكس أثرها كما في مجموع
 * الصندوق نفسه، والعلامة لا تُعلَّق إلا على قيد فعّال عبر الحد.
 *
 * الحقل الناتج wentNegative في صفوف السجل وآخر الحركات وتفاصيل العملية
 * (ر2: العلامة نفسها في الثلاثة) — عرض فقط، لا تغيير أي قاعدة مالية.
 */

/** صندوق واحد كما تحتاجه العلامة: هل افتتاحه معروف؟ */
export interface NegativeMarkBox {
  id: string;
  openingStatus: string;
}

/** قيد BOX واحد كما تمر عليه العلامة (سواء أثره سالباً أم موجباً). */
export interface NegativeMarkPosting {
  boxId: string;
  operationId: string;
  deltaFils: number;
  effectiveOn: string;
  /** طابع تسجيل القيد — كسر التعادل بعد التاريخ. */
  createdAt: number;
  /** false: القيد معكوس (ألغي) — يُمشى ولا يُعلَّم. */
  active: boolean;
}

/** معرّفات العمليات المعلَّمة — مجموعة لأن العلامة لكل عملية. */
export function wentNegativeOperationIds(
  boxes: NegativeMarkBox[],
  postings: NegativeMarkPosting[],
): Set<string> {
  /* رصيد افتتاحي غير معروف: لا علامة — يُستثنى الصندوق كله. */
  const knownBoxIds = new Set(boxes.filter(box => box.openingStatus === "known").map(box => box.id));
  const byBox = new Map<string, NegativeMarkPosting[]>();
  for (const posting of postings) {
    if (!knownBoxIds.has(posting.boxId)) continue;
    const bucket = byBox.get(posting.boxId) ?? [];
    bucket.push(posting);
    byBox.set(posting.boxId, bucket);
  }
  const marked = new Set<string>();
  for (const list of byBox.values()) {
    list.sort(
      (a, b) =>
        a.effectiveOn.localeCompare(b.effectiveOn) ||
        a.createdAt - b.createdAt ||
        a.operationId.localeCompare(b.operationId),
    );
    let balance = 0;
    for (const posting of list) {
      const after = balance + posting.deltaFils;
      /* العلامة: القيد الفعّال وحده هو الذي عبر بالصندوق من ≥0 إلى <0. */
      if (posting.active && balance >= 0 && after < 0) {
        marked.add(posting.operationId);
      }
      balance = after;
    }
  }
  return marked;
}
