/**
 * EXE-016 (الموجة ٣ — NAV-003): اختبار تزامن معجم معاملات الوصل العميقة.
 *
 * القاعدة الملزمة (عقد ٢٦ كما عدّلته الموجة ٣): كل معامل استعلامي في الإنتاج
 * له مستهلك موثق واسم معلن — ولا قراءة خام لمعامل خارج المعجم، ولا إنتاج
 * لروابط بالمعاملات المتقاعدة (`from` القديم يُقرأ توافقًا فقط، والمعامل
 * العام `to` تقاعد كليًا). هذا الاختبار هو حارس الانحراف الصامت: معامل جديد
 * بلا تسجيل هنا يفشل البناء، ومعامل مسجل بلا مستهلك حقيقي يفشل أيضًا.
 *
 * (نمط routeKnowledgeSync: يقرأ مصادر الإنتاج حية — لا نسخة ثالثة من القوائم.)
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function readRepoFile(relative: string): string {
  return readFileSync(fileURLToPath(new URL(relative, import.meta.url)), "utf8");
}

/** المعجم الموثق (عقد ٢٦ §3 بعد EXE-016): الاسم ← دوره. أي إضافة قرار موثق. */
const DOCUMENTED_PARAMS: Readonly<Record<string, string>> = {
  returnTo: "وجهة الرجوع القانونية (EXE-016) — إنتاج جديد حصرًا",
  from: "توافق خلفي فقط — يُقرأ ولا يُنتج",
  focus: "فتح قسم/فعل داخل الصفحة الهدف",
  layer: "فتح طبقة عرض داخل مالي",
  mode: "وضع التغطية في توزيع الكاش",
  event: "تركيز حدث مالي محدد",
  entry: "تركيز حركة محفظة محددة",
  /* UNIT-013 (تنفيذ S15 بالأمر الموحد §5): معامل view أزيل مع شريط
   * التبويبات الداخلي — قسم نتيجة الفترة على الصفحة نفسها؛ الوصلات
   * القديمة التي تحمله تُهمل بهدوء بلا انفجار (لا منتج ولا مستهلك). */
  source: "الذمة المصدر لورقة التحصيل",
  product: "المرجع المختار مسبقًا في محرر البيع",
  estimate: "التقدير المصدر للمسودة/لحاسبة التعديل",
  intent: "نية المسودة (طلب عميل/مسودة تصميم)",
  order: "سياق طلب في محرر الاستهلاك",
  sale: "سياق بيع مباشر في محرر الحركة",
  purchase: "جسر الاستلام: محرر الاستلام بشراء محدد",
  material: "مادة محددة في محررات حركة المخزون",
  setup: "لافتة نجاح الإعداد الأول لمرة واحدة",
  /* M5.2 (مانج-في₂ المرحلة 5): خط الرصيد المستهدف في تأكيد التسوية P-14
   * (تدفق العودة بعد الانقطاع §7.2) — مستهلكه ReturnConfirmPage حصرًا؛
   * M5.6: وخط الرصيد المقفول عليه نموذج تحصيل/سداد P-63 من P-45. */
  line: "خط الرصيد المستهدف في تأكيد التسوية P-14 (مانج-في₂ M5.2)؛ والمقفول عليه نموذج P-63 من P-45 (M5.6)",
  created: "لافتة نجاح إنشاء الاتفاق لمرة واحدة",
  destinationWalletId: "المحفظة المقصودة في توزيع الكاش (EXE-016)",
  propose:
    "S13 (CAL-C — أمر 2158b0fc §6): موعد التسليم المقترح من اليوم المختار في تقويم الطلبات — يصل محرر المسودة اقتراحًا ظاهرًا قابلًا للتعديل/الإزالة ويُستهلك عند خطوة الاتفاق مرة واحدة؛ لا حفظ من الفتح ولا حجز يوم",
  /* S13 (U018-ACD032/UNIT-006 ORD-D2 — أمر 2158b0fc §6.7، تصحيح المراجعة
   * الخامسة S13-R5-F02): URL والرجوع يحفظان السياق — سياق العرض المطبق
   * للوجهتين الجديدتين يُحمل في الوصل (replace بلا تكديس تاريخ) فيرجع
   * الرجوع بالقائمة/اليوم/الفلتر نفسها؛ لا from/to المتقاعدان (لهما
   * since/until). */
  kind: "S13 (ACD032): نوع المهمة المطبق في تصفية المتابعة (delivery/receivable/supplier_payable/expense_payable/recurring_review) — عرض فقط لا قراءة مالية",
  since:
    "S13 (ACD032) + S16 (HOME-X04/3D-C1): بداية الفترة المطبقة (YYYY-MM-DD) — تصفية المتابعة، ونطاق كشف الفترة المحمول من الرئيسية إلى 016؛ بداية مفتوحة عند غيابها",
  until:
    "S13 (ACD032) + S16 (HOME-X04/3D-C1): نهاية الفترة المطبقة (YYYY-MM-DD) — تصفية المتابعة، ونطاق كشف الفترة المحمول من الرئيسية إلى 016؛ نهاية مفتوحة عند غيابها",
  listing: "S13 (ACD032): وضع وجهة الطلبات — calendar تعني عرض التقويم؛ الغياب قائمة",
  scope: "S13 (ACD032): نطاق قائمة الطلبات المطبق — past/all؛ الغياب الحالية",
  dates: "S13 (ACD032): تصفية الموعد المطبقة — dated/undated؛ الغياب الكل",
  sort: "S13 (ACD032): ترتيب القائمة المطبق — byDate؛ الغياب الأحدث تعديلًا",
  q: "S13 (ACD032): نص البحث المطبق في قائمة الطلبات — عرض فقط",
  cmode: "S13 (ACD032): وضع تقويم الطلبات — week/day؛ الغياب شهر",
  cday: "S13 (ACD032): اليوم المختار في تقويم الطلبات (YYYY-MM-DD)",
  canchor: "S13 (ACD032): مرساة نافذة تقويم الطلبات (YYYY-MM-DD)",
  /* التوسعة الشبكية (عقد ٢٦ §8 — 2026-11-12): سائق مختار مسبقًا من دليل
   * السائقين يصل محرر الحجز الموجه اختيارًا ظاهرًا قابلًا للتغيير — يُستهلك
   * عند الفتح مرة واحدة ولا يدخل أي حالة محفوظة. */
  driver: "التوسعة (2026-11-12): السائق المختار مسبقًا في محرر حجز التوصيل من دليل السائقين",
  /* M5.3 (مانج-في₂ المرحلة 5): اليوم المختار في متتبّع مانج P-20
   * (YYYY-MM-DD) — وصول «عرض الكل (اليوم والغد)» من مشروعي الآن إلى
   * يومه؛ مستهلكه TrackerPage حصرًا (cday القديم لتقويم الطلبات 016). */
  day: "M5.3 (مانج-في₂): اليوم المختار في متتبّع مانج P-20 (YYYY-MM-DD) — وصول «عرض الكل» من مشروعي الآن إلى يومه",
  /* M5.4 (مانج-في₂ المرحلة 5): الفترة المختارة في قائمة الدخل P-31 —
   * تصل من بطاقة صافي الربح في P-30 (لتغيير الفترة يرجع إليه — عقد P-31)؛
   * M5.6: وفلترة فترة سجل الحركات P-41 (مستهلكاه IncomePage وActivityPage). */
  period:
    "M5.4 (مانج-في₂): الفترة المختارة في قائمة الدخل P-31 — تصل من P-30 (لتغييرها يرجع إليه)؛ وفلترة فترة سجل الحركات P-41 (M5.6)",
  /* M5.6 (مانج-في₂ المرحلة 5): معاملات سجل الحركات والمستحقات. */
  search: "M5.6 (مانج-في₂): بحث بالاسم في سجل الحركات P-41 (بحث الخادم)",
  type: "M5.6 (مانج-في₂): مجموعة فلتر النوع في سجل الحركات P-41 (ج-١)",
  tab: "M5.6 (مانج-في₂): جهة المستحقات والالتزامات P-44 (to_me/by_me — تفتح على الجهة التي جاء منها النداء)",
  direction: "M5.6 (مانج-في₂): جهة إضافة السابق P-46 (to_me/by_me — من نص الزر الذي فتحها)",
  /* M5.8 (مانج-في₂ المرحلة 5): معاملات نماذج العمليات P-60–P-68 — كلها
   * قراءة عرض/قفل عند الفتح ولا تدخل أي حالة محفوظة. */
  id: "M5.8 (مانج-في₂): معرّف الطلب في وضع تعديل P-60 من P-21 (?id=)",
  recon: "M5.8 (مانج-في₂): قفل وضع المطابقة في نماذج العمليات (من أسئلة P-52 — G-21)",
  box: "M5.8 (مانج-في₂): صندوق الفرق في وضع المطابقة (cash/account — من P-52)",
  amount: "M5.8 (مانج-في₂): نص |Δ| الخادم في وضع المطابقة (تعبة أولية للمبلغ/السعر)",
  refund: "M5.8 (مانج-في₂): معرّف الطلب في تحصيل رد لعميل P-63 (قفل على خط الرد)",
  pay: "M5.8 (مانج-في₂): قفل نموذج P-63 على السداد من P-45 (pay=1)",
  correct: "M5.8 (مانج-في₂): معرّف الحركة في وضع التصحيح (OP-CORRECT من P-42)",
  mode: "M5.8 (مانج-في₂): قفل نوع إيداع/سحب المالك P-65 حسب سؤال المطابقة (withdraw/withdraw_loan/deposit/deposit_borrowed)",
};

const PRODUCTION_DIRS = ["../pages", "../app", "../components", "../application"];
const PARAM_READ_PATTERN = /\.get\("([A-Za-z][A-Za-z0-9]*)"\)/g;

function listProductionFiles(): string[] {
  const files: string[] = [];
  for (const dir of PRODUCTION_DIRS) {
    const absolute = fileURLToPath(new URL(dir, import.meta.url));
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir)) {
        const full = `${dir}/${entry}`;
        const stat = statSync(full);
        if (stat.isDirectory()) walk(full);
        else if (/\.(ts|tsx)$/.test(entry) && !/\.test\.(ts|tsx)$/.test(entry)) files.push(full);
      }
    };
    walk(absolute);
  }
  return files;
}

describe("EXE-016 — معجم معاملات الوصل العميقة (تزامن القراءة والإنتاج)", () => {
  it("لا قراءة خام لمعامل خارج المعجم الموثق", () => {
    const files = listProductionFiles();
    expect(files.length).toBeGreaterThan(100);
    const offenders: string[] = [];
    for (const file of files) {
      const content = readFileSync(file, "utf8");
      /* القراءات المرتبطة بـURLSearchParams فقط: نتجاهل قراءات Map/مفاتيح
       * أخرى غير الاستعلام بتحديد أنماط الاستعلام حولها. */
      for (const match of content.matchAll(PARAM_READ_PATTERN)) {
        const param = match[1];
        if (!(param in DOCUMENTED_PARAMS)) {
          const line = content.slice(0, match.index).split("\n").length;
          offenders.push(`${file.split("client/src/")[1]}:${line} يقرأ معامل غير موثق: ${param}`);
        }
      }
    }
    expect(offenders, offenders.join("\n")).toEqual([]);
  });

  it("لا معامل موثق بلا مستهلك حقيقي في الإنتاج", () => {
    const contents = listProductionFiles().map(file => readFileSync(file, "utf8"));
    const allProduction = contents.join("\n");
    const unconsumed: string[] = [];
    for (const param of Object.keys(DOCUMENTED_PARAMS)) {
      if (!allProduction.includes(`.get("${param}")`)) {
        unconsumed.push(param);
      }
    }
    expect(unconsumed, `معاملات بلا مستهلك: ${unconsumed.join(", ")}`).toEqual([]);
  });

  it("لا إنتاج لروابط بالمعاملات المتقاعدة: from يُقرأ توافقًا فقط وto تقاعد كليًا", () => {
    const files = listProductionFiles();
    const offenders: string[] = [];
    for (const file of files) {
      const content = readFileSync(file, "utf8");
      const path = file.split("client/src/")[1];
      for (const line of content.split("\n")) {
        const trimmed = line.trim();
        /* السطور الإنتاجية (لا تعليقات) التي تُنتج from=/to= داخل URL حرفيًا. */
        if (trimmed.startsWith("*") || trimmed.startsWith("//") || trimmed.startsWith("/*")) continue;
        if (/[`"'](\?|&)from=/.test(line) || /[`"'](\?|&)to=/.test(line)) {
          offenders.push(`${path}: ${trimmed.slice(0, 90)}`);
        }
      }
    }
    expect(offenders, offenders.join("\n")).toEqual([]);
  });

  it("قيم focus المعجمية الحية فقط (الميتة حُذفت مع EXE-016)", () => {
    const contract = readRepoFile("../app/navigationContract.ts");
    expect(contract).toContain('"capacity"');
    expect(contract).toContain('"recurrence"');
    expect(contract).toContain('"guided-import"');
    expect(contract).not.toContain('"export"');
    expect(contract).not.toContain('"today"');
    expect(contract).not.toContain('"priority"');
  });
});
