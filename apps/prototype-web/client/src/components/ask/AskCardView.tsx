/**
 * بطاقة التسجيل في «اسأل مايكرو» — عرض فقط (أمر الشاشة 31/12/2026 — DOC-079/WS-277، ح4).
 *
 * تعرض شكل البطاقة المحسوب في بيت التطبيق كما هو: العنوان، وصفوف ما سيُحفظ مع
 * «تأكّد منه» لكل حقل مستنتَلَج، والكلمات التي لم تُقرأ، وملاحظات فحص ما قبل
 * الحفظ بأزرارها، وسؤال الناقص واحداً في كل مرة، و[تأكيد] و[عدّل] و[إلغاء].
 * التعديل من البطاقة بحقول المكوّنات الموجودة، وكل تغيير حدث إلى الأعلى.
 * بلا شبكة ولا حساب؛ المبالغ المخفية تُحجب هنا كما في كل الشاشة.
 */
import { useState } from "react";
import { Button, Field, LoadingState, Notice } from "@/components/primitives";
import type { AskTurn } from "@/application/ask";
import { maskAmounts } from "./askMask";

type CardTurn = Extract<AskTurn, { who: "micro"; kind: "card" }>;

/** «تأكّد منه»: نص الأمر ح4 حرفياً، بجانب كل ما استنتجه مايكرو وما لم يُقرأ. */
const CHECK_IT = "تأكّد منه";
/** أزرار البطاقة: نصوص الأمر ح4 حرفياً. */
const CONFIRM = "تأكيد";
const EDIT = "عدّل";
const CANCEL = "إلغاء";
const RETRY = "أعد المحاولة";

export interface AskCardEvents {
  cardAnswer(turnId: string, label: string): void;
  cardReview(turnId: string, answer: string): void;
  cardNotice(turnId: string, index: number, label: string): void;
  cardEdit(turnId: string, operation: number, field: string, value: string): void;
  cardConfirm(turnId: string): void;
  cardRetry(turnId: string): void;
  /** إعادة فحص الخادم بعد تعذّره. */
  cardRecheck(turnId: string): void;
  cardCancel(turnId: string): void;
}

/** حقول التعديل من البطاقة: المبلغ والمدفوع والكمية نص أرقام بالدينار، والصندوق ونوع المصروف قائمة، والتاريخ تاريخ. */
function EditField({
  id,
  label,
  field,
  value,
  options,
  date,
  onChange,
}: {
  id: string;
  label: string;
  field: string;
  value: string;
  options?: string[];
  date?: boolean;
  onChange: (field: string, value: string) => void;
}) {
  return (
    <Field label={label} controlId={id}>
      {options ? (
        <select
          id={id}
          value={value}
          onChange={event => onChange(field, event.target.value)}
          data-testid={`${id}-input`}
        >
          <option value=""></option>
          {options.map(option => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
      ) : (
        <input
          id={id}
          type={date ? "date" : "text"}
          inputMode={date ? undefined : "decimal"}
          value={value}
          onChange={event => onChange(field, event.target.value)}
          data-testid={`${id}-input`}
        />
      )}
    </Field>
  );
}

export function AskCardView({
  turn,
  amountsHidden,
  on,
}: {
  turn: CardTurn;
  amountsHidden: boolean;
  on: AskCardEvents;
}) {
  const { card, view } = turn;
  const [editing, setEditing] = useState(false);
  const dinars = (fils: number | null): string => (fils === null ? "" : String(fils / 1000));
  const finished = card.phase === "saved";
  const editable = card.phase === "review" && card.partial === null;

  return (
    <div
      className="micro-ask-turn micro-ask-turn--micro micro-ask-card"
      data-testid="ask-card"
      aria-busy={card.phase === "saving"}
    >
      <p className="micro-ask-turn__text micro-ask-turn__text--title">{view.title}</p>

      {view.operations.map((operation, index) => (
        <div className="micro-ask-card__operation" key={index} data-testid="ask-card-operation">
          <dl className="micro-ask-card__rows">
            {operation.rows.map(row => (
              <div className="micro-ask-card__row" key={row.field}>
                <dt>{row.label}</dt>
                <dd>
                  {maskAmounts(row.value, amountsHidden)}
                  {row.guessed ? (
                    <span className="micro-ask-card__tag" data-testid="ask-card-guessed">
                      {CHECK_IT}
                    </span>
                  ) : null}
                </dd>
              </div>
            ))}
          </dl>
          {editing && editable ? (
            <div className="micro-ask-card__edit" data-testid="ask-card-edit">
              <EditField
                id={`ask-${turn.id}-${index}-amount`}
                label={view.editOptions.labels.amount}
                field="amount"
                value={dinars(card.operations[index]?.amountFils ?? null)}
                onChange={(field, value) => on.cardEdit(turn.id, index, field, value)}
              />
              {card.operations[index]?.paidFils != null ? (
                <EditField
                  id={`ask-${turn.id}-${index}-paid`}
                  label={view.editOptions.labels.paid}
                  field="paid"
                  value={dinars(card.operations[index]?.paidFils ?? null)}
                  onChange={(field, value) => on.cardEdit(turn.id, index, field, value)}
                />
              ) : null}
              <EditField
                id={`ask-${turn.id}-${index}-person`}
                label={view.editOptions.labels.person}
                field="person"
                value={card.operations[index]?.personName ?? ""}
                onChange={(field, value) => on.cardEdit(turn.id, index, field, value)}
              />
              {card.operations[index]?.type === "expense" ||
              card.operations[index]?.type === "credit_purchase" ? (
                <EditField
                  id={`ask-${turn.id}-${index}-category`}
                  label={view.editOptions.labels.category}
                  field="category"
                  value={operation.rows.find(row => row.field === "category")?.value ?? ""}
                  options={view.editOptions.categories}
                  onChange={(field, value) => on.cardEdit(turn.id, index, field, value)}
                />
              ) : null}
              <EditField
                id={`ask-${turn.id}-${index}-box`}
                label={view.editOptions.labels.box}
                field="box"
                value={operation.rows.find(row => row.field === "box")?.value ?? ""}
                options={view.editOptions.boxes}
                onChange={(field, value) => on.cardEdit(turn.id, index, field, value)}
              />
              <EditField
                id={`ask-${turn.id}-${index}-date`}
                label={view.editOptions.labels.date}
                field="date"
                date
                value={card.operations[index]?.effectiveOn ?? ""}
                onChange={(field, value) => on.cardEdit(turn.id, index, field, value)}
              />
            </div>
          ) : null}
          {operation.notices.map(notice => (
            <Notice tone="neutral" key={notice.index} data-testid="ask-card-notice">
              <span>{maskAmounts(notice.text, amountsHidden)}</span>{" "}
              {notice.buttons.map(label => (
                <Button
                  action="secondary"
                  key={label}
                  onClick={() => on.cardNotice(turn.id, notice.index, label)}
                >
                  {label}
                </Button>
              ))}
            </Notice>
          ))}
        </div>
      ))}

      {view.unread.length > 0 ? (
        <p className="micro-ask-card__unread" data-testid="ask-card-unread">
          {view.unread.map(word => (
            <span key={word}>
              {word}{" "}
              <span className="micro-ask-card__tag" data-testid="ask-card-unread-word">
                {CHECK_IT}
              </span>{" "}
            </span>
          ))}
        </p>
      ) : null}

      {view.guessedOther.length > 0 ? (
        /* ما استنتجه المساعد خارج حقول البطاقة: بجانبه «تأكّد منه» كالحقول المستنتَجة. */
        <p className="micro-ask-card__unread" data-testid="ask-card-guessed-other">
          {view.guessedOther.map(entry => (
            <span key={entry}>
              {entry}{" "}
              <span className="micro-ask-card__tag" data-testid="ask-card-guessed-other-entry">
                {CHECK_IT}
              </span>{" "}
            </span>
          ))}
        </p>
      ) : null}

      {view.review ? (
        <div className="micro-ask-card__review" data-testid="ask-card-review">
          <p className="micro-ask-turn__text">{view.review.text}</p>
          <div className="micro-ask-turn__actions">
            {view.review.buttons.map(label => (
              <Button action="secondary" key={label} onClick={() => on.cardReview(turn.id, label)}>
                {label}
              </Button>
            ))}
          </div>
        </div>
      ) : null}

      {view.occurrence && !view.question ? (
        <div className="micro-ask-card__review" data-testid="ask-card-occurrence">
          <p className="micro-ask-turn__text">{view.occurrence.text}</p>
          <div className="micro-ask-turn__actions">
            {view.occurrence.buttons.map(label => (
              <Button action="secondary" key={label} onClick={() => on.cardReview(turn.id, label)}>
                {label}
              </Button>
            ))}
          </div>
        </div>
      ) : null}

      {view.question ? (
        <div className="micro-ask-card__question" data-testid="ask-card-question">
          <p className="micro-ask-turn__text">{view.question.text}</p>
          {view.question.buttons.length > 0 ? (
            <div className="micro-ask-turn__actions" data-testid="ask-card-buttons">
              {view.question.buttons.map(label => (
                <Button action="secondary" key={label} onClick={() => on.cardAnswer(turn.id, label)}>
                  {label}
                </Button>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}

      {card.phase === "saving" ? <LoadingState label="…" data-testid="ask-card-saving" /> : null}
      {finished ? (
        <p className="micro-ask-card__status" data-testid="ask-card-saved">
          تم الحفظ.
        </p>
      ) : null}
      {view.partial ? (
        <Notice tone="neutral" data-testid="ask-card-partial">
          <span>{maskAmounts(view.partial, amountsHidden)}</span>{" "}
          <Button action="secondary" onClick={() => on.cardRetry(turn.id)}>
            {RETRY}
          </Button>
        </Notice>
      ) : null}
      {card.failure ? (
        <Notice tone="error" data-testid="ask-card-failure">
          <span>{card.failure}</span> /* فشل الحفظ: إعادة المحاولة؛ وتعذّر الفحص قبل المراجعة: إعادة الفحص. */
          <Button
            action="secondary"
            onClick={() =>
              card.phase === "failed" || card.phase === "partial"
                ? on.cardRetry(turn.id)
                : on.cardRecheck(turn.id)
            }
          >
            {RETRY}
          </Button>
        </Notice>
      ) : null}

      {card.phase === "asking" ? (
        <div className="micro-ask-turn__actions">
          <Button action="quiet" onClick={() => on.cardCancel(turn.id)}>
            {CANCEL}
          </Button>
        </div>
      ) : null}
      {card.phase === "review" && !view.question && !finished ? (
        <div className="micro-ask-turn__actions" data-testid="ask-card-actions">
          <Button
            action="commit"
            data-testid="ask-card-confirm"
            disabled={!view.confirmEnabled}
            onClick={() => on.cardConfirm(turn.id)}
          >
            {CONFIRM}
          </Button>
          <Button action="secondary" onClick={() => setEditing(value => !value)} aria-pressed={editing}>
            {EDIT}
          </Button>
          <Button action="quiet" onClick={() => on.cardCancel(turn.id)}>
            {CANCEL}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
