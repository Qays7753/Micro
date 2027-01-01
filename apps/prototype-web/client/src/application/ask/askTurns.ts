/**
 * خيط المحادثة في «اسأل مايكرو» (أمر الشاشة 31/12/2026 — DOC-079/WS-277): أشكال
 * الرسائل التي تعرضها المكوّنات، ودوال نقية تضع كل جواب تحت رسالته. لا حالة
 * ولا شبكة هنا؛ المتحكّم يستعملها.
 */
import { formatDate, formatMoney } from "@micro-domain/ask/index.js";
import type { AskAnswerItem, AskLine } from "./askQuestion";
import type { AskCard } from "./askCard";
import type { AskCardView } from "./askCardChecks";
import type { AssistantTurn, ConsentTurn } from "./askAssistantTurns";
import { operationKindName } from "./askTexts";

/** عملية دخلت في الرقم، بصيغة عرضها (لا تُحفظ). */
export interface AskOperationRow {
  operationId: string;
  title: string;
  date: string | null;
  /** المبلغ بإشارته بصيغة المحرّك (ثلاث منازل). */
  amount: string;
}

/** رسالة في خيط المحادثة. */
export type AskTurn =
  | { id: string; who: "user"; text: string; at?: string }
  | {
      id: string;
      who: "micro";
      kind: "answer";
      item: AskAnswerItem;
      operations: AskOperationRow[];
      operationsOpen: boolean;
      /** محادثة قديمة فُتحت (ح7): وقتها الظاهر، ونص سؤالها لزر «حدّث الجواب». */
      at?: string;
      refresh?: string;
    }
  | { id: string; who: "micro"; kind: "ask"; text: string; buttons: string[] }
  | { id: string; who: "micro"; kind: "line"; line: AskLine }
  | { id: string; who: "micro"; kind: "card"; card: AskCard; view: AskCardView }
  /* المساعد الذكي (ح5): جواب المساعد تحت رقم، وبطاقة الإذن. */
  | AssistantTurn
  | ConsentTurn;

let sequence = 0;
/** معرّف رسالة جديد في هذه الجلسة. */
export function nextTurnId(): string {
  sequence += 1;
  return `t${sequence}`;
}

/** جواب سؤال واحد كرسالة: عملياته بصيغة عرضها (العنوان أو الشخص أو نوعها، لا مفتاحها). */
export function answerTurn(item: AskAnswerItem): AskTurn {
  return {
    id: nextTurnId(),
    who: "micro",
    kind: "answer",
    item,
    operations: item.operations.map(operation => ({
      operationId: operation.operationId,
      title: operation.title ?? operation.personName ?? operationKindName(operation.kind) ?? "",
      date: formatDate(operation.effectiveOn),
      amount: formatMoney(operation.signedFils) ?? "",
    })),
    operationsOpen: false,
  };
}

export function askTurn(text: string, buttons: string[]): AskTurn {
  return { id: nextTurnId(), who: "micro", kind: "ask", text, buttons };
}

export function lineTurn(line: AskLine): AskTurn {
  return { id: nextTurnId(), who: "micro", kind: "line", line };
}

export function userTurn(text: string): AskTurn {
  return { id: nextTurnId(), who: "user", text };
}

/** يضع رسائل مايكرو بعد رسالتها وما أُدرج بعدها من جوابها (سؤالان في رسالة:
 * جوابان متتاليان)، فلا تختلط الأجوبة حين تتأخر رسالة عن أخرى. */
export function insertTurns(
  turns: readonly AskTurn[],
  afterTurnId: string | undefined,
  added: readonly AskTurn[],
): AskTurn[] {
  const at = turns.findIndex(turn => turn.id === afterTurnId);
  if (at < 0) return [...turns, ...added];
  let end = at + 1;
  while (end < turns.length && turns[end]?.who === "micro") end += 1;
  return [...turns.slice(0, end), ...added, ...turns.slice(end)];
}

/** آخر رسالة من المستخدم في الخيط: ما يُوضع بعدها من جواب. */
export function lastUserTurnId(turns: readonly AskTurn[]): string | undefined {
  for (let at = turns.length - 1; at >= 0; at -= 1) {
    const turn = turns[at];
    if (turn?.who === "user") return turn.id;
  }
  return undefined;
}

/** نص آخر رسالة من المستخدم. */
export function lastUserText(turns: readonly AskTurn[]): string | undefined {
  for (let at = turns.length - 1; at >= 0; at -= 1) {
    const turn = turns[at];
    if (turn?.who === "user") return turn.text;
  }
  return undefined;
}
