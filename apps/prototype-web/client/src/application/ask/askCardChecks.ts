/**
 * فحص ما قبل الحفظ لبطاقة التسجيل (أمر الشاشة 31/12/2026 — DOC-079/WS-277، ح4) وشكل
 * عرضها: ملاحظات `draft-check` بنصوص القسم 3 المعتمدة، وشروط تفعيل «تأكيد»، وأثر
 * أزرار الملاحظات، وكل ما تحتاجه المكوّنات محسوباً (`cardView`). دوال نقية على
 * نموذج البطاقة (`askCard`)؛ فُصلت عنه التزاماً بحاتم الحجم.
 */
import type { AskOperationDraft } from "@micro-domain/ask/index.js";
import { composeRecording, type AskDraftCheck } from "@micro-domain/ask/index.js";
import {
  ROW_LABELS,
  cardRows,
  cardTitle,
  nextQuestion,
  reviewQuestion,
  type AskCard,
  type CardQuestion,
  type CardRow,
} from "./askCard";
import type { AskQuestionContext } from "./askQuestion";
import { BOX_NAMES, BOX_NAMES_IN_TEXT, EXPENSE_CATEGORY_KEYS } from "./askTexts";

/** ملاحظة من فحص ما قبل الحفظ: نصّها المعتمد وأزرارها، وعملية البطاقة التي تخصّها. */
export interface CardNotice {
  key: "duplicate" | "negative_box" | "over_outstanding" | "new_name" | "no_open_payment" | "past_schedule";
  operation: number;
  text: string;
  buttons: string[];
}

/** وقت عمّان «HH:MM» من لحظة — لقالب «تكرار» ({وقت})؛ لا ساعة جهاز ولا حساب تاريخ. */
export function ammanClock(instant: string): string | null {
  const parsed = new Date(instant);
  if (Number.isNaN(parsed.valueOf())) return null;
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Amman",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(parsed);
  const part = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find(item => item.type === type)?.value ?? "";
  return part("hour") && part("minute") ? `${part("hour")}:${part("minute")}` : null;
}

/* ---------- فحص ما قبل الحفظ ---------- */

/** ملاحظات الفحص بنصوص القسم 3 المعتمدة؛ لكل عملية ما ينطبق عليها. */
export function checkNotices(card: AskCard, ctx: AskQuestionContext): CardNotice[] {
  const notices: CardNotice[] = [];
  card.operations.forEach((draft, operation) => {
    const check = card.checks[operation];
    if (!check) return;
    const add = (key: CardNotice["key"], line: { text: string; buttons: string[] } | null): void => {
      if (line) notices.push({ key, operation, text: line.text, buttons: line.buttons });
    };
    if (check.duplicateOf && !card.accepted.second) {
      add("duplicate", composeRecording("تكرار", [ammanClock(check.duplicateOf.recordedAt) ?? ""]));
    }
    if (typeof check.boxAfterFils === "number" && check.boxAfterFils < 0) {
      const box =
        draft.box === null
          ? ""
          : draft.box === "personal"
            ? "من مالي الشخصي"
            : (BOX_NAMES_IN_TEXT[draft.box] ?? draft.box);
      add(
        "negative_box",
        composeRecording("الصندوق يصير سالباً", [box, { value: -check.boxAfterFils, unit: "fils" }]),
      );
    }
    if (typeof check.outstandingFils === "number" && (draft.amountFils ?? 0) > check.outstandingFils) {
      add(
        "over_outstanding",
        composeRecording("أكبر من المستحق", [
          { value: check.outstandingFils, unit: "fils" },
          { value: draft.amountFils, unit: "fils" },
        ]),
      );
    }
    if (check.personKnown === false && !card.accepted.newName) {
      add("new_name", composeRecording("اسم غير موجود", [draft.personName ?? ""]));
    }
    if (draft.type === "pay_schedule" && !check.dueSchedule) {
      add("no_open_payment", composeRecording("لا دفعة مفتوحة", [draft.personName ?? ""]));
    }
    if (
      draft.type === "pay_schedule" &&
      check.dueSchedule &&
      draft.effectiveOn !== null &&
      draft.effectiveOn !== ctx.today
    ) {
      add("past_schedule", composeRecording("دفع موعد بتاريخ سابق"));
    }
  });
  return notices;
}

/** أزرار خيار الموعد المقترح: الربط اختيار صريح، والمتابعة دون ربط لا تمنع الحفظ. */
export const OCCURRENCE_BUTTONS = ["اربطه بالموعد", "متابعة دون ربط"] as const;

/** هل يمكن الضغط على «تأكيد»؟ لا سؤال ناقص، ومراجعة صريحة حيث تلزم، ولا ملاحظة تنتظر جواباً. */
export function canConfirm(card: AskCard, ctx: AskQuestionContext): boolean {
  if (card.phase !== "review") return false;
  /* بلا فحص الخادم لا حفظ: التكرار والموعد المطابق لا يُعرفان بدونه. */
  if (card.checks.some(check => check === null)) return false;
  if (nextQuestion(card, ctx) !== null) return false;
  if ((card.unread.length > 0 || card.notConfident) && !card.reviewed) return false;
  return checkNotices(card, ctx).every(
    notice => notice.key === "negative_box" || notice.key === "over_outstanding",
  );
}

/** أثر زر ملاحظة فحص على البطاقة: قبول التكرار أو الاسم الجديد، أو جدولة الدفع اليوم، أو إلغاء، أو صفحة. */
export function noticeAction(
  card: AskCard,
  notice: CardNotice,
  label: string,
  ctx: AskQuestionContext,
): { card: AskCard; cancel: boolean; page: string | null } {
  const keep = (patch: Partial<AskCard>) => ({ card: { ...card, ...patch }, cancel: false, page: null });
  if (label === "لا، ألغِها" || label === "إلغاء") return { card, cancel: true, page: null };
  if (label === "افتح المواعيد") return { card, cancel: false, page: "/manage/payment-dates" };
  if (notice.key === "duplicate" && label === "سجّل عملية ثانية") {
    return keep({ accepted: { ...card.accepted, second: true } });
  }
  if (notice.key === "new_name" && label === "نعم، جديد")
    return keep({ accepted: { ...card.accepted, newName: true } });
  if (notice.key === "past_schedule" && label === "سجّله اليوم") {
    return keep({
      operations: card.operations.map((draft, index) =>
        index === notice.operation ? { ...draft, effectiveOn: ctx.today } : draft,
      ),
    });
  }
  if (notice.key === "new_name" && label === "اختر من القائمة") {
    /* يختار اسماً من القائمة: يسأل سؤال الشخص من جديد بأسماء المشروع. */
    const operations: AskOperationDraft[] = card.operations.map((draft, index) =>
      index === notice.operation
        ? {
            ...draft,
            personName: null,
            missing: draft.missing.includes("person") ? draft.missing : [...draft.missing, "person"],
          }
        : draft,
    );
    return keep({ operations, phase: "asking" });
  }
  return { card, cancel: false, page: null };
}

/** شكل البطاقة للعرض: كل ما تحتاجه المكوّنات محسوباً هنا، بلا منطق في المكوّن. */
export interface AskCardView {
  title: string;
  /** صفوف كل عملية، وملاحظات فحصها بترقيمها في قائمة ملاحظات البطاقة (لأحداث الأزرار). */
  operations: Array<{ rows: CardRow[]; notices: Array<CardNotice & { index: number }> }>;
  unread: string[];
  /** ما استنتجه المساعد خارج حقول البطاقة (ح5). */
  guessedOther: string[];
  /** «هل تسجّل هذه العملية؟» حين يلزم مراجعة صريحة ولم تتم. */
  review: { text: string; buttons: string[] } | null;
  /** اقتراح ربط المصروف بموعد دفع مفتوح بنوعه: خيار غير محدد، بعد أسئلة البطاقة كلها وقبل «تأكيد». */
  occurrence: { text: string; buttons: string[] } | null;
  question: CardQuestion | null;
  confirmEnabled: boolean;
  /** «حُفظ جزء» بعد حفظ بعض العمليات. */
  partial: string | null;
  /** خيارات حقول التعديل من البطاقة: أنواع المصروف بأسمائها والصناديق بكلماتها المعتمدة،
   * وأسماء حقول التعديل كما عُرضت في صفوف البطاقة (بلا تكرار نصي في المكوّن). */
  editOptions: {
    categories: string[];
    boxes: string[];
    labels: { amount: string; paid: string; person: string; category: string; box: string; date: string };
  };
}

export function cardView(card: AskCard, ctx: AskQuestionContext): AskCardView {
  const notices = checkNotices(card, ctx);
  const needed = card.unread.length > 0 || card.notConfident;
  return {
    title: cardTitle(card),
    operations: card.operations.map((draft, operation) => ({
      rows: cardRows(draft, ctx),
      notices: notices.flatMap((notice, index) =>
        notice.operation === operation ? [{ ...notice, index }] : [],
      ),
    })),
    unread: card.unread,
    guessedOther: card.guessedOther,
    review: needed && !card.reviewed ? reviewQuestion() : null,
    occurrence:
      card.occurrence !== null && !card.occurrenceAnswered && card.phase === "review"
        ? {
            text: `يوجد موعد دفع مفتوح بنفس النوع: ${card.occurrence.name}، بتاريخ ${card.occurrence.dueOn}، بمبلغ ${card.occurrence.amountText}.`,
            buttons: [...OCCURRENCE_BUTTONS],
          }
        : null,
    question: nextQuestion(card, ctx),
    confirmEnabled: canConfirm(card, ctx),
    partial:
      card.partial === null
        ? null
        : (composeRecording("حُفظ جزء", [card.partial.saved, card.partial.remaining])?.text ?? null),
    editOptions: {
      categories: EXPENSE_CATEGORY_KEYS.flatMap(key => (ctx.labels[key] ? [ctx.labels[key]] : [])),
      boxes: [BOX_NAMES.cash, BOX_NAMES.account, "من مالي الشخصي"],
      labels: {
        amount: ROW_LABELS.amount,
        paid: ROW_LABELS.paid,
        person: ROW_LABELS.person,
        category: ROW_LABELS.category,
        box: ROW_LABELS.box,
        date: ROW_LABELS.date,
      },
    },
  };
}
