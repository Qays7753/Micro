/**
 * فحص الفهم (أمر خادم المساعد الذكي 31/12/2026 — ذ5): جواب النموذج بيانات غير
 * موثوق، ومايكرو يفحصه قبل أن يراه أحد (القسم 5 «في الفهم» من
 * 4-AI-INSTRUCTIONS.md):
 *  - القصد والنوع والصندوق من القوائم المعروفة، وما خرج عنها يُسقط.
 *  - كل مبلغ له أصل في نص المستخدم (قارئ `amounts.ts`)، وما لا أصل له يبقى
 *    مع «تأكّد منه» (`guessed`) و`confident = false`.
 *  - التاريخ ليس قادماً في التسجيل.
 *  - الاسم يُطابق المسجّل (برمزه أو بنصه)، وما عدّ ذلك يُسقط ويُسأل عنه.
 * دالة خالصة: لا قاعدة ولا شبكة، وتُختبر بمزوّد يخترع ما يشاء.
 */
import {
  ASK_TOPICS,
  type AskDraftField,
  type AskOperationDraft,
  type AskUnderstanding,
} from "../../../../../../src/domain/ask/conversation.js";
import { ASK_QUESTIONS } from "../../../../../../src/domain/ask/questions.js";
import type { AskPeriod, AskCompare } from "../../../../../../src/domain/ask/contract.js";
import { EXPENSE_CATEGORIES } from "../../../../../../src/domain/manage/ledger/accounts.js";
import { parseDateOnly } from "../../../clock.ts";
import { normalizeDecimal, readAmountsInText } from "./amounts.ts";
import { ASK_OPERATION_TYPES, ASK_INTENT_KINDS } from "./schemas.ts";
import type { NameTokenizer } from "./privacy.ts";

export interface UnderstandCheckContext {
  /** نص المستخدم بعد التنظيف (الهواتف محذوفة والأسماء رموز). */
  cleanText: string;
  /** الرسالتان السابقتان بعد التنظيف. */
  cleanRecent: string[];
  /** اليوم بتوقيت عمّان (YYYY-MM-DD) — ما بعده تاريخ قادم. */
  today: string;
  names: NameTokenizer;
}

const QUESTION_IDS = new Set(ASK_QUESTIONS.map(question => question.id));
const TOPICS = new Set<string>(ASK_TOPICS);
const BOXES = new Set(["cash", "account", "personal"]);
const TO_BOXES = new Set(["cash", "account"]);

/** الحقول الواجبة لكل نوع عملية — ما نقص منها يدخل `missing`. */
const REQUIRED: Record<(typeof ASK_OPERATION_TYPES)[number], AskDraftField[]> = {
  expense: ["amount", "category"],
  credit_purchase: ["amount", "category"],
  sale: ["amount"],
  order: ["item"],
  collect: ["amount", "person"],
  pay_debt: ["amount", "person"],
  pay_schedule: ["person"],
  withdrawal: ["amount"],
  deposit: ["amount"],
  transfer: ["amount", "box", "to_box"],
};

function stringOrNull(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

function isoDateOrNull(value: unknown): string | null {
  const text = stringOrNull(value);
  return text !== null && parseDateOnly(text) !== null ? text : null;
}

function timeMinutesOrNull(value: unknown): number | null {
  const text = stringOrNull(value);
  if (text === null) return null;
  const match = /^(\d{1,2}):(\d{2})$/.exec(text);
  if (match === null) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  return hours < 24 && minutes < 60 ? hours * 60 + minutes : null;
}

/** مبلغ من النموذج: نصاً → فلس، ومعه هل له أصل في النص. */
function moneyOrNull(value: unknown, origins: Set<string>): { fils: number | null; hasOrigin: boolean } {
  const text = stringOrNull(value);
  if (text === null) return { fils: null, hasOrigin: false };
  const normalized = normalizeDecimal(text);
  if (normalized === null) return { fils: null, hasOrigin: false };
  return { fils: Math.round(Number(normalized) * 1000), hasOrigin: origins.has(normalized) };
}

/** الاسم: رمز «شخص N» يُعاد إلى اسمه، أو نص يطابق مسجلاً؛ ما عدّه يُسقط. */
function personOrNull(value: unknown, names: NameTokenizer): string | null {
  const text = stringOrNull(value);
  if (text === null) return null;
  const restored = names.restore(text);
  return names.names.some(name => name === restored) ? restored : null;
}

/**
 * فحص جواب الفهم وبناء `AskUnderstanding`. ما فشل في الفحص لا يُمرّ بثقة:
 * يُسقط أو يُعلَّم تخميناً، و`confident` تصير false.
 */
export function checkUnderstanding(json: unknown, context: UnderstandCheckContext): AskUnderstanding {
  const record =
    typeof json === "object" && json !== null && !Array.isArray(json)
      ? (json as Record<string, unknown>)
      : {};
  const origins = new Set(
    [context.cleanText, ...context.cleanRecent].flatMap(text => [...readAmountsInText(text)]),
  );
  let confident = record.confidence === "high";
  const guessed = new Set<AskDraftField>();
  const guessedOther = new Set<string>();
  const fail = (): void => {
    confident = false;
  };

  const kind =
    typeof record.kind === "string" && (ASK_INTENT_KINDS as readonly string[]).includes(record.kind)
      ? record.kind
      : "unknown";
  if (kind === "unknown" && record.kind !== "unknown") fail();

  const questionIds = Array.isArray(record.question_ids)
    ? record.question_ids.filter((id): id is number => typeof id === "number" && QUESTION_IDS.has(id))
    : [];
  if (Array.isArray(record.question_ids) && questionIds.length !== record.question_ids.length) fail();

  let period: AskPeriod | null = null;
  if (typeof record.period === "object" && record.period !== null) {
    const raw = record.period as Record<string, unknown>;
    const from = isoDateOrNull(raw.from);
    const to = isoDateOrNull(raw.to);
    if (to !== null) {
      period = { kind: "range", from, to };
    } else {
      fail();
    }
  }

  const compareRaw = stringOrNull(record.compare_to);
  const compare: AskCompare | null =
    compareRaw === "previous" || compareRaw === "same_last_year" ? compareRaw : null;
  if (compareRaw !== null && compare === null) fail();

  const categoryRaw = stringOrNull(record.category);
  const category =
    categoryRaw !== null && (EXPENSE_CATEGORIES as readonly string[]).includes(categoryRaw)
      ? categoryRaw
      : undefined;
  if (categoryRaw !== null && category === undefined) fail();

  const person = personOrNull(record.person, context.names);
  if (stringOrNull(record.person) !== null && person === null) fail();

  const boxRaw = stringOrNull(record.box);
  const box = boxRaw !== null && BOXES.has(boxRaw) ? boxRaw : undefined;
  if (boxRaw !== null && box === undefined) fail();

  const orderNumber =
    typeof record.order_no === "number" && Number.isInteger(record.order_no) && record.order_no > 0
      ? record.order_no
      : undefined;
  const topic = typeof record.topic === "string" && TOPICS.has(record.topic) ? record.topic : null;
  if (stringOrNull(record.topic) !== null && topic === null) fail();

  if (Array.isArray(record.guessed)) {
    for (const field of record.guessed) {
      if (typeof field !== "string") continue;
      if (
        (REQUIRED.expense as string[]).includes(field) ||
        [
          "amount",
          "category",
          "person",
          "item",
          "quantity",
          "box",
          "to_box",
          "date",
          "time",
          "paid",
        ].includes(field)
      ) {
        guessed.add(field as AskDraftField);
      } else {
        guessedOther.add(field);
      }
    }
  }

  const operations: AskOperationDraft[] = [];
  if (Array.isArray(record.operations)) {
    for (const rawOperation of record.operations) {
      const operation =
        typeof rawOperation === "object" && rawOperation !== null
          ? (rawOperation as Record<string, unknown>)
          : {};
      const type = stringOrNull(operation.type);
      if (type === null || !(ASK_OPERATION_TYPES as readonly string[]).includes(type)) {
        fail();
        continue;
      }
      const draft: AskOperationDraft = {
        type: type as AskOperationDraft["type"],
        amountFils: null,
        unitPriceFils: null,
        quantityMilli: null,
        paidFils: null,
        category: null,
        personName: null,
        itemName: null,
        box: null,
        toBox: null,
        effectiveOn: null,
        timeMinutes: null,
        missing: [],
        guessed: [],
      };
      const amount = moneyOrNull(operation.amount, origins);
      draft.amountFils = amount.fils;
      if (amount.fils !== null && !amount.hasOrigin) draft.guessed.push("amount");
      const paid = moneyOrNull(operation.paid, origins);
      draft.paidFils = paid.fils;
      if (paid.fils !== null && !paid.hasOrigin) draft.guessed.push("paid");
      const unitPrice = moneyOrNull(operation.unit_price, origins);
      draft.unitPriceFils = unitPrice.fils;
      if (unitPrice.fils !== null && !unitPrice.hasOrigin) draft.guessed.push("amount");
      const quantity = moneyOrNull(operation.quantity, origins);
      draft.quantityMilli = quantity.fils;
      if (quantity.fils !== null && !quantity.hasOrigin) draft.guessed.push("quantity");
      const operationCategory = stringOrNull(operation.category);
      if (
        operationCategory !== null &&
        (EXPENSE_CATEGORIES as readonly string[]).includes(operationCategory)
      ) {
        draft.category = operationCategory;
      } else if (operationCategory !== null) {
        draft.guessed.push("category");
      }
      const operationPerson = personOrNull(operation.person, context.names);
      if (operationPerson !== null) draft.personName = operationPerson;
      else if (stringOrNull(operation.person) !== null) draft.guessed.push("person");
      draft.itemName = stringOrNull(operation.item);
      const operationBox = stringOrNull(operation.box);
      if (operationBox !== null && BOXES.has(operationBox))
        draft.box = operationBox as AskOperationDraft["box"];
      else if (operationBox !== null) draft.guessed.push("box");
      const toBox = stringOrNull(operation.to_box);
      if (toBox !== null && TO_BOXES.has(toBox)) draft.toBox = toBox as AskOperationDraft["toBox"];
      else if (toBox !== null) draft.guessed.push("to_box");
      const date = isoDateOrNull(operation.date);
      if (date !== null) {
        if (parseDateOnly(date)! > parseDateOnly(context.today)!) draft.guessed.push("date");
        else draft.effectiveOn = date;
      } else if (stringOrNull(operation.date) !== null) {
        draft.guessed.push("date");
      }
      draft.timeMinutes = timeMinutesOrNull(operation.time);
      if (draft.timeMinutes === null && stringOrNull(operation.time) !== null) draft.guessed.push("time");
      if (draft.guessed.length > 0) fail();
      draft.missing = REQUIRED[draft.type].filter(
        field =>
          (field === "amount" && draft.amountFils === null) ||
          (field === "category" && draft.category === null) ||
          (field === "person" && draft.personName === null) ||
          (field === "item" && draft.itemName === null) ||
          (field === "box" && draft.box === null) ||
          (field === "to_box" && draft.toBox === null),
      );
      operations.push(draft);
    }
  }
  if (record.confidence !== "high") fail();

  return {
    kind: kind as AskUnderstanding["kind"],
    source: "assistant",
    confident,
    questionIds,
    period,
    compare,
    filter: {
      ...(person === null ? {} : { personName: person }),
      ...(category === undefined ? {} : { category }),
      ...(box === undefined ? {} : { box: box as "cash" | "account" }),
      ...(orderNumber === undefined ? {} : { orderNumber }),
    },
    params: {},
    operations,
    topic: topic as AskUnderstanding["topic"],
    choice: null,
    unread: [],
    ...(guessedOther.size === 0 ? {} : { guessedOther: [...guessedOther] }),
  };
}
