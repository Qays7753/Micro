/**
 * شروط حالات الجواب: هل تحققت حالة على جواب الخادم؟
 *
 * الشرط عبارات تُجمع بـ«&»، وكل عبارة مقارنة بين طرفين: `f:netProfitFils>0`، `v=0`،
 * `cmp=null`، `rows=0`، `status=not_found`، `verdict=hard`، `gap:too_few_days`؛ و`else` دائماً حق.
 * الطرف الأيسر مصدر من `sources.ts` أو `cmp` (نسبة تغيّر المقارنة) أو `rows` (عدد الصفوف)؛
 * والأيمن رقم أو `null` أو `today` (يوم الخيارات) أو مصدر آخر. تُقرأ العبارة من الطلب
 * الجاري، ومن الطلب ذي الرقم إن بدئت به: `0.v=0&1.v=0`.
 */
import type { AskFigureAnswer, AskGap } from "../contract.js";
import { resolve, type ComposeOptions, type Raw } from "./sources.js";

type Side = number | string | null;

function sideOf(term: string, scoped: readonly AskFigureAnswer[], options: ComposeOptions): Side {
  const answer = scoped[0];
  if (term === "today") return options.today ?? null;
  if (term === "null") return null;
  if (term === "rows") return answer?.rows.length ?? 0;
  if (term === "cmp") return answer?.compare?.changeCenti ?? null;
  if (/^-?\d+$/u.test(term)) return Number(term);
  const raw: Raw = resolve(term, { answers: scoped, index: 0, options });
  return raw.value;
}

/** الطرفان null معاً متساويان؛ وأحدهما null لا يُقارن بغير المساواة. */
function compare(left: Side, operator: string, right: Side): boolean {
  if (left === null || right === null) {
    return operator === "=" ? left === right : operator === "!=" ? left !== right : false;
  }
  const order =
    typeof left === "string" || typeof right === "string"
      ? String(left).localeCompare(String(right))
      : left - right;
  switch (operator) {
    case "=":
      return order === 0;
    case "!=":
      return order !== 0;
    case "<":
      return order < 0;
    case ">":
      return order > 0;
    case "<=":
      return order <= 0;
    default:
      return order >= 0;
  }
}

function termHolds(
  term: string,
  scoped: readonly AskFigureAnswer[],
  all: readonly AskFigureAnswer[],
  options: ComposeOptions,
): boolean {
  if (term === "else") return true;
  const status = /^(status|verdict)=(\w+)$/u.exec(term);
  if (status) {
    return status[1] === "status" ? scoped[0]?.status === status[2] : scoped[0]?.verdict === status[2];
  }
  const gap = /^gap:(\w+)$/u.exec(term);
  if (gap) return all.some(answer => answer.gaps.some(entry => entry.kind === (gap[1] as AskGap["kind"])));
  const match = /^(.+?)(!=|<=|>=|=|<|>)(.+)$/u.exec(term);
  return match
    ? compare(
        sideOf(match[1] ?? "", scoped, options),
        match[2] ?? "=",
        sideOf(match[3] ?? "", scoped, options),
      )
    : false;
}

/** هل يتحقق الشرط كله؟ كل عبارة تُقرأ من الطلب الجاري، أو من طلب السؤال رقمه إن بدئت به. */
export function conditionHolds(
  when: string,
  answers: readonly AskFigureAnswer[],
  index: number,
  options: ComposeOptions,
): boolean {
  return when.split("&").every(term => {
    const prefixed = /^(\d+)\.(.+)$/u.exec(term);
    const at = prefixed ? Number(prefixed[1]) : index;
    const scoped = answers[at] ? [answers[at] as AskFigureAnswer] : [];
    return termHolds(prefixed ? (prefixed[2] ?? "") : term, scoped, answers, options);
  });
}
