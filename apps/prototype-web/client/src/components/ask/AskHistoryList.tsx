/**
 * قائمة محادثات «اسأل مايكرو» — عرض فقط (أمر الشاشة 31/12/2026 — DOC-079/WS-277، ح7).
 *
 * محادثات الحساب على الهاتف: السؤال ووقته، وزر فتح وزر حذف لكل واحدة،
 * و«احذف كل المحادثات» بتأكيد ([تأكيد] [إلغاء]). النصوص جاهزة من بيت
 * التطبيق، والمبالغ المخفية تُحجب هنا كما في كل الشاشة، وكل ضغط حدث إلى
 * الأعلى. بلا شبكة ولا تخزين هنا.
 */
import { Button, Notice } from "@/components/primitives";
import { HISTORY, type AskHistoryState } from "@/application/ask";
import { maskAmounts } from "./askMask";

export interface AskHistoryEvents {
  historyToggle(): void;
  historyOpen(id: string): void;
  historyDelete(id: string): void;
  historyDeleteAll(): void;
  historyConfirmAll(): void;
  historyCancelAll(): void;
}

export function AskHistoryList({
  history,
  amountsHidden,
  on,
}: {
  history: AskHistoryState;
  amountsHidden: boolean;
  on: AskHistoryEvents;
}) {
  if (!history.open) return null;
  return (
    <section className="micro-ask-history" data-testid="ask-history" aria-label={HISTORY.title}>
      <h2 className="micro-ask-turn__text micro-ask-turn__text--title">{HISTORY.title}</h2>
      {history.items.length === 0 ? (
        <p className="micro-ask-turn__text" data-testid="ask-history-empty">
          {HISTORY.empty}
        </p>
      ) : (
        <ul className="micro-ask-history__list">
          {history.items.map(item => (
            <li className="micro-ask-history__item" key={item.id} data-testid="ask-history-item">
              <p className="micro-ask-turn__text">{maskAmounts(item.question, amountsHidden)}</p>
              <p className="micro-ask-turn__meta" data-testid="ask-history-time">
                {item.time}
              </p>
              <div className="micro-ask-turn__actions">
                <Button action="secondary" onClick={() => on.historyOpen(item.id)}>
                  {HISTORY.open}
                </Button>
                <Button
                  action="quiet"
                  data-testid="ask-history-delete"
                  onClick={() => on.historyDelete(item.id)}
                >
                  {HISTORY.delete}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {history.items.length > 0 ? (
        history.confirming ? (
          <div className="micro-ask-turn__actions" data-testid="ask-history-confirm">
            <Button action="commit" onClick={on.historyConfirmAll}>
              {HISTORY.confirm}
            </Button>
            <Button action="quiet" onClick={on.historyCancelAll}>
              {HISTORY.cancel}
            </Button>
          </div>
        ) : (
          <div className="micro-ask-turn__actions">
            <Button action="quiet" data-testid="ask-history-delete-all" onClick={on.historyDeleteAll}>
              {HISTORY.deleteAll}
            </Button>
          </div>
        )
      ) : null}
    </section>
  );
}

/** توقيت رسالة محادثة قديمة: وقتها تحت نصّها. */
export function AskTurnTime({ at }: { at: string | undefined }) {
  return at ? <p className="micro-ask-turn__meta">{at}</p> : null;
}

/** تنبيه المبالغ المخفية فوق قائمة المحادثات حين فيها مبالغ. */
export function AskHistoryNotice({ show }: { show: boolean }) {
  return show ? <Notice tone="neutral">المبالغ مخفية.</Notice> : null;
}
