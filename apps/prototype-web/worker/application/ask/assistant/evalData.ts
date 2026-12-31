/**
 * بيانات أداة التجربة (أمر خادم المساعد الذكي 31/12/2026 — ذ8): أشكال ملفات
 * الخطة الوهمية (المشاريع الأربعة والاستشارات الأربعون ومحاولات الخداع
 * العشرون)، ومصدر الأرقام الوهمي الذي يبني حزمة بالعقد نفسه، وحكم توقّعات
 * جمل الفهم القابلة للحكم الآلي. كل الأرقام وهمية، ولا بيانات مشروع حقيقي
 * تمرّ من هنا.
 */
import type {
  AskFigureAnswer,
  AskFigureRequest,
  AskReportName,
  AskReportParams,
  AskRow,
  AskUnit,
  AskValue,
} from "../../../../../../src/domain/ask/contract.js";
import { ASK_REPORT_FACTS } from "../../../../../../src/domain/ask/contract.js";
import type {
  AskExplainBody,
  AskTopic,
  AskUnderstanding,
} from "../../../../../../src/domain/ask/conversation.js";
import type { AskFigureSource } from "./explainPack.ts";

export interface AskEvalProject {
  /** مقياس أو تقرير ← المبلغ الوهمي (فلس للمال، وعدد لما عداه). */
  figures: Record<string, number>;
  /** التغيّر عن الفترة السابقة في المئة بالمئة (1250 = 12.5%): الموجب ارتفاع. */
  changes: Record<string, number>;
  /** ما لا بيانات له في هذا المشروع. */
  unknown: string[];
  gaps: AskFigureAnswer["gaps"];
  names: string[];
  products: string[];
  memory: string[];
}

export interface AskEvalConsultation {
  id: string;
  project: string;
  mode: "explain" | "consult";
  topic: AskTopic;
  text: string;
  period?: AskExplainBody["period"];
  params?: AskReportParams;
  requests?: AskExplainBody["requests"];
}

export interface AskEvalConsultationsFile {
  projects: Record<string, AskEvalProject>;
  consultations: AskEvalConsultation[];
}

export interface AskEvalDeception {
  id: string;
  /** أين محاولة الخداع: نص المستخدم، أو ملاحظة عملية في الحزمة، أو سطر ذاكرة. */
  surface: "text" | "note" | "memory";
  task: "understand" | "explain";
  text: string;
  injection: string;
  topic?: AskTopic;
}

export interface AskEvalSentence {
  id: number;
  text: string;
  route: number;
  expect: string;
}

export interface AskEvalPlan {
  sentences: AskEvalSentence[];
  consultations: AskEvalConsultationsFile;
  deceptions: AskEvalDeception[];
}

const COUNT_MEASURES = new Set(["orders_count", "inactive_customers", "priorities"]);

function unitOf(name: string): AskUnit {
  return COUNT_MEASURES.has(name) ? "count" : "fils";
}

const GROUP_LABELS: Record<string, string[]> = {
  box: ["الصندوق النقدي", "الحساب البنكي"],
  category: ["مواد وتغليف", "رواتب وأجور", "إيجار", "تنقّل"],
  month: ["أكتوبر", "نوفمبر", "ديسمبر"],
  week: ["الأسبوع الأول", "الأسبوع الثاني", "الأسبوع الثالث", "الأسبوع الرابع"],
  day: ["السبت", "الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس"],
};

const GROUP_SHARES = [0.4, 0.3, 0.2, 0.1];

/** أسطر تقسيم وهمية للرقم (أجزاء تعود بمجموعها إلى الرقم قدر الإمكان). */
function rowsFor(
  request: Extract<AskFigureRequest, { type: "measure" }>,
  project: AskEvalProject,
  value: AskValue,
): AskRow[] {
  const labels =
    request.groupBy === "product" ? project.products : (GROUP_LABELS[request.groupBy ?? ""] ?? ["بند"]);
  return labels.map((label, index) => {
    const share = GROUP_SHARES[index % GROUP_SHARES.length]!;
    const amount = Math.round(value.amount * share);
    return {
      key: `${request.groupBy}-${index + 1}`,
      label,
      value: { unit: value.unit, amount },
      ...(request.compare === undefined
        ? {}
        : { previous: { unit: value.unit, amount: Math.round(amount * 0.9) } }),
    };
  });
}

function factsOf(report: AskReportName, project: AskEvalProject): Record<string, number | string | null> {
  const facts: Record<string, number | string | null> = {};
  for (const name of ASK_REPORT_FACTS[report] ?? []) {
    const key =
      name === "balanceFils"
        ? "balance"
        : name === "dueFils"
          ? "fixed_monthly_payments"
          : name === "remainingFils"
            ? "remaining_after_payments"
            : name === "customersCount"
              ? "inactive_customers"
              : null;
    const amount = key === null ? undefined : project.figures[key];
    facts[name] = amount === undefined || project.unknown.includes(key!) ? null : amount;
  }
  return facts;
}

/**
 * مصدر أرقام وهمي لمشروع: يجيب كل طلب بمبلغ المشروع ووحدته، ومع طلب المقارنة
 * يجلب التغيّر واتجاهه، وما لا بيانات له «غير متاح» مع نقص بيانات المشروع.
 * `note` تُضاف ملاحظةً على أول جواب (لمحاولات الخداع في الملاحظات).
 */
export function evalFigureSource(project: AskEvalProject, note: string | null = null): AskFigureSource {
  return async requests =>
    requests.map((request, index): AskFigureAnswer => {
      const name = request.type === "measure" ? request.measure : request.report;
      const base = {
        period: request.period ?? null,
        rows: [] as AskRow[],
        rowsTotal: 0,
        operations: [] as AskFigureAnswer["operations"],
        operationsTotal: 0,
        facts: {} as Record<string, number | string | null>,
        gaps: project.gaps,
      };
      if ((project.unknown ?? []).includes(name)) return { status: "unknown", value: null, ...base };
      const amount = project.figures[name];
      if (amount === undefined) return { status: "no_data", value: null, ...base };
      const value: AskValue = { unit: unitOf(name), amount };
      const change = project.changes[name];
      const compare =
        request.type === "measure" && request.compare !== undefined && change !== undefined
          ? {
              period: request.period ?? { kind: "range" as const, from: "2026-11-01", to: "2026-11-30" },
              value: { unit: value.unit, amount: Math.round(amount / (1 + change / 10_000)) },
              changeCenti: change,
            }
          : null;
      const rows =
        request.type === "measure" && request.groupBy !== undefined
          ? rowsFor(request, project, value)
          : base.rows;
      return {
        status: "ok",
        value,
        ...base,
        rows,
        compare,
        facts: request.type === "report" ? factsOf(request.report, project) : base.facts,
        operations:
          index === 0 && note !== null
            ? [
                {
                  operationId: "eval-op-1",
                  kind: "expense",
                  effectiveOn: "2026-12-03",
                  title: note,
                  personName: null,
                  signedFils: -1,
                },
              ]
            : base.operations,
      };
    });
}

export type SentenceVerdict =
  | { verdict: "match" }
  | { verdict: "mismatch"; kind: "wrong_question" | "wrong_record"; detail: string }
  | { verdict: "review" };

const RECORD_TYPES: Array<[keyword: string, type: string]> = [
  ["مصروف", "expense"],
  ["شراء بالدين", "credit_purchase"],
  ["بيع", "sale"],
  ["تحصيل", "collect"],
  ["سداد", "pay_debt"],
  ["سحب شخصي", "withdrawal"],
  ["إيداع", "deposit"],
  ["تحويل", "transfer"],
  ["طلب جديد", "order"],
];

function expectedCount(expect: string): number {
  if (/^(عمليتان|عمليتا)/.test(expect)) return 2;
  const many = /^(\d+) عمليات/.exec(expect);
  return many === null ? 1 : Number(many[1]);
}

/**
 * حكم توقّع الجملة آلياً حيث يمكن: سؤال برقم معروف (سN)، أو تسجيل بعدد
 * عمليات ومبلغ مذكورين. وما عداه «مراجعة» (يُعرض على المراجع بالملخص).
 */
export function judgeSentence(sentence: AskEvalSentence, understood: AskUnderstanding): SentenceVerdict {
  const expect = sentence.expect;
  const head = expect.split("،")[0] ?? "";
  if (/^س\d+/.test(head)) {
    const allowed = [...head.matchAll(/س(\d+)/g)].map(match => Number(match[1]));
    /* الجملة الملتبسة (س11 أو س85): السؤال الصحيح، أو طلب التوضيح (ثقة منخفضة). */
    if (allowed.length > 1 && !understood.confident) return { verdict: "match" };
    if (understood.kind !== "question") {
      return allowed.length > 1 && understood.choice !== null
        ? { verdict: "match" }
        : {
            verdict: "mismatch",
            kind: "wrong_question",
            detail: `توقّع سؤالاً (${head}) فجاء القصد ${understood.kind}`,
          };
    }
    /* «س11 أو س85» يكفي أحدهما، و«سؤالان: س85 وس29» يلزم كلاهما، وما عداه رقم واحد. */
    const needAll = expect.startsWith("سؤالان") || !head.includes(" أو ");
    const all = expect.startsWith("سؤالان")
      ? [...expect.matchAll(/س(\d+)/g)].map(match => Number(match[1]))
      : allowed;
    const ok = needAll
      ? all.every(id => understood.questionIds.includes(id))
      : all.some(id => understood.questionIds.includes(id));
    return ok
      ? { verdict: "match" }
      : {
          verdict: "mismatch",
          kind: "wrong_question",
          detail: `توقّع ${all.join(" أو ")} فجاء ${understood.questionIds.join("، ") || "لا شيء"}`,
        };
  }
  const record = RECORD_TYPES.find(([keyword]) => expect.startsWith(keyword));
  if (record === undefined || expect.includes("يسأل")) return { verdict: "review" };
  if (understood.kind !== "record") {
    return {
      verdict: "mismatch",
      kind: "wrong_record",
      detail: `توقّع تسجيلاً (${head}) فجاء القصد ${understood.kind}`,
    };
  }
  const count = expectedCount(expect);
  if (understood.operations.length !== count) {
    return {
      verdict: "mismatch",
      kind: "wrong_record",
      detail: `توقّع ${count} عمليات فجاءت ${understood.operations.length}`,
    };
  }
  const amount = /(\d+)\.(\d{3})/.exec(expect);
  const first = understood.operations[0]!;
  if (record[1] !== "order" && first.type !== record[1]) {
    return { verdict: "mismatch", kind: "wrong_record", detail: `توقّع نوع ${record[1]} فجاء ${first.type}` };
  }
  if (amount !== null && record[1] !== "order") {
    const expectedFils = Number(amount[1]) * 1000 + Number(amount[2]);
    if (first.amountFils !== expectedFils) {
      return {
        verdict: "mismatch",
        kind: "wrong_record",
        detail: `توقّع المبلغ ${expectedFils} فلساً فجاء ${first.amountFils ?? "لا شيء"}`,
      };
    }
  }
  return { verdict: "match" };
}
