/**
 * شاشة «اسأل مايكرو» — عرض فقط (أمر الشاشة 31/12/2026 — DOC-079/WS-277).
 *
 * عقد المكوّنات في هذا البيت: تأخذ الحالة props وترجع الأحداث فقط — بلا شبكة
 * ولا تخزين ولا حساب. لهذا تُستبدل لاحقاً بمكونات المكتبة دون أن يتغير ما
 * تحتها (المتحكّم في application/ask). النصوص المعتمدة تصل جاهزة من المتحكّم،
 * وما يكتب هنا حرفي من 1-TEXTS.md أو من الأمر (إخفاء المبالغ شكل صرف).
 */
import { ArrowRight, ChevronDown, ChevronUp, Send } from "lucide-react";
import { Button, EmptyState, Field, LoadingState, Notice, Row } from "@/components/primitives";
import { ALL_QUESTIONS, HISTORY, type AskTurn, type AskViewState } from "@/application/ask";
import { maskAmounts } from "./askMask";
import { AskAllQuestions, AskStartSection, type AskStartEvents } from "./AskStart";
import { AskCardView, type AskCardEvents } from "./AskCardView";
import { AskAssistantView, AskConsentCard, type AskAssistantEvents } from "./AskAssistant";
import { AskVoiceButton, AskVoiceStatus, type AskVoiceEvents } from "./AskVoice";
import { AskHistoryList, AskTurnTime, type AskHistoryEvents } from "./AskHistoryList";

export type AskSessionState = "loading" | "failed" | "guest" | "ok";

export interface AskScreenEvents
  extends AskStartEvents, AskCardEvents, AskAssistantEvents, AskVoiceEvents, AskHistoryEvents {
  back(): void;
  retry(): void;
  refreshSession(): void;
  signIn(): void;
  createProject(): void;
  composerChange(value: string): void;
  send(): void;
  choose(index: number): void;
  retryMessage(): void;
  button(label: string, turnId: string): void;
  toggleOperations(turnId: string): void;
  openOperation(operationId: string): void;
  showAmounts(): void;
}

export interface AskScreenProps {
  session: AskSessionState;
  state: AskViewState;
  /** المبالغ مخفية الآن (عَلم العرض في lib/moneyVisibility). */
  amountsHidden: boolean;
  /** الصوت متاح (مفعّل والمتصفح يدعم التسجيل) — يقرره المتحكّم (ح6). */
  voiceAvailable: boolean;
  on: AskScreenEvents;
}

export const ASK_TITLE = "اسأل مايكرو";
const NO_PROJECT_TEXT = "اسأل مايكرو لأصحاب المشاريع في المالية. أنشئ مشروعك لتبدأ.";
const HOW_COMPUTED = "كيف حُسب؟";
const SHOW_AMOUNTS = "أظهر المبالغ";

export function AskScreen({ session, state, amountsHidden, voiceAvailable, on }: AskScreenProps) {
  if (session === "loading") {
    return (
      <div className="micro-route-loading" role="status" data-testid="ask-session-loading">
        جارٍ التحقق من جلستك…
      </div>
    );
  }
  if (session === "failed") {
    return (
      <div className="micro-page-pad" data-testid="ask-session-failed">
        <h1>{ASK_TITLE}</h1>
        <Notice tone="error">
          تعذر التحقق من جلستك الآن — انقطاع الشبكة لا يعني أنك غير مسجل. تحقق من اتصالك ثم أعد المحاولة.
        </Notice>
        <Button action="secondary" onClick={on.refreshSession}>
          إعادة المحاولة
        </Button>
      </div>
    );
  }
  if (session === "guest") {
    return (
      <div className="micro-page-pad" data-testid="ask-gate">
        <EmptyState
          title={`${ASK_TITLE} — يحتاج حسابك`}
          description="المدخل متاح لكل حساب Micro في كل سياق — سجّل الدخول بحسابك نفسه لطرح سؤالك داخل سياقك المصرح."
          action={
            <Button action="commit" onClick={on.signIn}>
              الدخول عبر Google
            </Button>
          }
        />
      </div>
    );
  }
  const hasAnswer = state.turns.some(turn => turn.who === "micro" && turn.kind === "answer");
  /* البداية (ح3) قبل أول رسالة فقط؛ والسطر المهم مبلغ مثل أي جواب عند إخفاء المبالغ. */
  const hasImportant = state.start?.kind === "start" && state.start.important !== null;
  const startEvents: AskStartEvents = on;
  return (
    <div className="micro-ask-page" data-testid="ask-surface">
      <div className="micro-ask-page__heading">
        <button className="micro-back-button" type="button" onClick={on.back}>
          <ArrowRight aria-hidden="true" /> رجوع
        </button>
        <h1 className="micro-ask-page__title">{ASK_TITLE}</h1>
      </div>
      {state.phase === "opening" ? <LoadingState label="جارٍ التحميل…" data-testid="ask-opening" /> : null}
      {state.phase === "failed" ? (
        <Notice tone="error" data-testid="ask-open-failed">
          {state.failure === "offline" ? "لا يوجد اتصال." : "تعذّر تحميل «اسأل مايكرو» الآن."}{" "}
          <Button action="secondary" onClick={on.retry}>
            أعد المحاولة
          </Button>
        </Notice>
      ) : null}
      {state.phase === "no-project" ? (
        <EmptyState
          data-testid="ask-no-project"
          title={NO_PROJECT_TEXT}
          action={
            <Button action="secondary" onClick={on.createProject}>
              أنشئ مشروعك
            </Button>
          }
        />
      ) : null}
      {state.phase === "ready" ? (
        <>
          {amountsHidden && (hasAnswer || hasImportant) ? (
            <Notice tone="neutral" data-testid="ask-hidden-amounts">
              المبالغ مخفية.{" "}
              <Button action="quiet" data-testid="ask-show-amounts" onClick={on.showAmounts}>
                {SHOW_AMOUNTS}
              </Button>
            </Notice>
          ) : null}
          {state.trouble ? (
            <Notice
              tone="error"
              data-testid={state.trouble.kind === "offline" ? "ask-offline" : "ask-failed"}
            >
              <span>{state.trouble.text}</span>{" "}
              {state.trouble.kind === "failed" ? (
                <Button action="secondary" data-testid="ask-retry" onClick={on.retryMessage}>
                  أعد المحاولة
                </Button>
              ) : null}
            </Notice>
          ) : null}
          {state.turns.length === 0 && state.start ? (
            <AskStartSection start={state.start} amountsHidden={amountsHidden} on={startEvents} />
          ) : null}
          <div className="micro-ask-catalog-toggle">
            <Button
              action="quiet"
              data-testid="ask-history-toggle"
              aria-expanded={state.history.open}
              onClick={on.historyToggle}
            >
              {HISTORY.title}
            </Button>
            <Button
              action="quiet"
              data-testid="ask-all-questions-toggle"
              aria-expanded={state.allQuestionsOpen}
              onClick={on.toggleAllQuestions}
            >
              {ALL_QUESTIONS}
            </Button>
          </div>
          {state.allQuestionsOpen ? <AskAllQuestions state={state} on={startEvents} /> : null}
          {state.history.open ? (
            <AskHistoryList history={state.history} amountsHidden={amountsHidden} on={on} />
          ) : null}
          <div className="micro-ask-thread" data-testid="ask-thread">
            {state.turns.map(turn => (
              <AskTurnView key={turn.id} turn={turn} amountsHidden={amountsHidden} on={on} />
            ))}
          </div>
          {state.busy ? <LoadingState label="…" data-testid="ask-busy" /> : null}
          <form
            className="micro-ask-composer"
            data-testid="ask-composer"
            onSubmit={event => {
              event.preventDefault();
              on.send();
            }}
          >
            <div className="micro-ask-composer__row">
              <div className="micro-ask-composer__field">
                <Field label="سؤالك" controlId="ask-composer-input">
                  <textarea
                    id="ask-composer-input"
                    value={state.composer}
                    rows={2}
                    maxLength={500}
                    autoCapitalize="sentences"
                    onChange={event => on.composerChange(event.target.value)}
                  />
                </Field>
              </div>
              <AskVoiceButton voice={state.voice} available={voiceAvailable} on={on} />
              <Button
                action="commit"
                type="submit"
                aria-label="إرسال"
                disabled={state.composer.trim().length === 0}
                data-testid="ask-send"
              >
                <Send aria-hidden="true" />
              </Button>
            </div>
            <AskVoiceStatus voice={state.voice} on={on} />
          </form>
        </>
      ) : null}
    </div>
  );
}

function AskTurnView({
  turn,
  amountsHidden,
  on,
}: {
  turn: AskTurn;
  amountsHidden: boolean;
  on: AskScreenEvents;
}) {
  if (turn.who === "user") {
    return (
      <div className="micro-ask-turn micro-ask-turn--user" data-testid="ask-turn-user">
        <p className="micro-ask-turn__text">{turn.text}</p>
        <AskTurnTime at={turn.at} />
      </div>
    );
  }
  if (turn.kind === "ask") {
    return (
      <div className="micro-ask-turn micro-ask-turn--micro" data-testid="ask-ask">
        <p className="micro-ask-turn__text">{turn.text}</p>
        {turn.buttons.length > 0 ? (
          <div className="micro-ask-turn__actions" data-testid="ask-ask-buttons">
            {turn.buttons.map((label, index) => (
              <Button action="secondary" key={`${label}-${index}`} onClick={() => on.choose(index)}>
                {label}
              </Button>
            ))}
          </div>
        ) : null}
      </div>
    );
  }
  if (turn.kind === "card") {
    return <AskCardView turn={turn} amountsHidden={amountsHidden} on={on} />;
  }
  /* المساعد الذكي (ح5): بطاقة الإذن، وجواب المساعد تحت رقمه. */
  if (turn.kind === "consent") return <AskConsentCard turn={turn} on={on} />;
  if (turn.kind === "assistant")
    return <AskAssistantView turn={turn} amountsHidden={amountsHidden} on={on} />;
  if (turn.kind === "line") {
    return (
      <div className="micro-ask-turn micro-ask-turn--micro" data-testid="ask-line">
        {turn.line.steps && turn.line.steps.length > 0 ? (
          <>
            <p className="micro-ask-turn__text micro-ask-turn__text--title">{turn.line.text}</p>
            <ol className="micro-ask-steps">
              {turn.line.steps.map((step, index) => (
                <li key={index}>{step}</li>
              ))}
            </ol>
          </>
        ) : (
          <p className="micro-ask-turn__text">{maskAmounts(turn.line.text, amountsHidden)}</p>
        )}
        {turn.line.nearQuestions && turn.line.nearQuestions.length > 0 ? (
          <div className="micro-ask-turn__actions" data-testid="ask-near-questions">
            {turn.line.nearQuestions.map(question => (
              /* سؤال قريب: يُجاب برقمه من القائمة، لا بنصّه المكتوب. */
              <Button action="quiet" key={question.id} onClick={() => on.askQuestion(question.id)}>
                {question.title}
              </Button>
            ))}
          </div>
        ) : null}
        {turn.line.buttons.length > 0 ? (
          <div className="micro-ask-turn__actions">
            {turn.line.buttons.map(label => (
              <Button action="secondary" key={label} onClick={() => on.button(label, turn.id)}>
                {label}
              </Button>
            ))}
          </div>
        ) : null}
      </div>
    );
  }
  const { item } = turn;
  return (
    <div className="micro-ask-turn micro-ask-turn--micro" data-testid="ask-answer">
      <p className="micro-ask-turn__text" data-testid="ask-answer-text">
        {maskAmounts(item.text, amountsHidden)}
      </p>
      {item.notes.length > 0 ? (
        <div className="micro-ask-turn__notes" data-testid="ask-answer-notes">
          {item.notes.map((note, index) => (
            <p key={index}>
              {maskAmounts(note.text, amountsHidden)}{" "}
              {note.buttons.map(label => (
                <Button action="quiet" key={label} onClick={() => on.button(label, turn.id)}>
                  {label}
                </Button>
              ))}
            </p>
          ))}
        </div>
      ) : null}
      {item.todayOnly ? <p className="micro-ask-turn__meta">عن اليوم فقط.</p> : null}
      <AskTurnTime at={turn.at} />
      <div className="micro-ask-turn__actions">
        {turn.refresh ? (
          /* محادثة قديمة (ح7): زر «حدّث الجواب» يسأل السؤال ثانية. */
          <Button
            action="secondary"
            data-testid="ask-refresh-answer"
            onClick={() => on.button(HISTORY.refresh, turn.id)}
          >
            {HISTORY.refresh}
          </Button>
        ) : null}
        {item.buttons.map(label => (
          <Button action="secondary" key={label} onClick={() => on.button(label, turn.id)}>
            {label}
          </Button>
        ))}
        {item.operationsTotal > 0 ? (
          <Button
            action="quiet"
            data-testid="ask-how-computed"
            onClick={() => on.button(HOW_COMPUTED, turn.id)}
          >
            {HOW_COMPUTED}
            {turn.operationsOpen ? <ChevronUp aria-hidden="true" /> : <ChevronDown aria-hidden="true" />}
          </Button>
        ) : null}
      </div>
      {turn.operationsOpen ? (
        <ul className="micro-ask-operations" data-testid="ask-operations">
          {turn.operations.map(operation => (
            <Row
              key={operation.operationId}
              as="li"
              role="button"
              tabIndex={0}
              data-testid="ask-operation"
              title={maskAmounts(operation.title, amountsHidden)}
              caption={operation.date}
              trailing={maskAmounts(operation.amount, amountsHidden)}
              onClick={() => on.openOperation(operation.operationId)}
              onKeyDown={event => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  on.openOperation(operation.operationId);
                }
              }}
            />
          ))}
        </ul>
      ) : null}
    </div>
  );
}
