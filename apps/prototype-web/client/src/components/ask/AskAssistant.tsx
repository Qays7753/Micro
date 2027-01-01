/**
 * المساعد الذكي في «اسأل مايكرو» — عرض فقط (أمر الشاشة 31/12/2026 — DOC-079/WS-277، ح5).
 *
 * بطاقة الإذن (القسم 6) بنصوصها المعتمدة وأزراريها، وجواب المساعد تحت رقمه
 * (سطر الرأي، والجواب، وسؤاله بأزرار خياراته، و«هل أتذكّر هذا؟» بأزرارها،
 * وسطر الحد). كل نص يصل جاهزاً من بيت التطبيق، وكل ضغط حدث إلى الأعلى.
 * بلا شبكة ولا حساب؛ المبالغ المخفية تُحجب في الجواب كما في كل الشاشة.
 */
import { Button } from "@/components/primitives";
import type { AskTurn } from "@/application/ask";
import { maskAmounts } from "./askMask";

type AssistantTurn = Extract<AskTurn, { who: "micro"; kind: "assistant" }>;
type ConsentTurn = Extract<AskTurn, { who: "micro"; kind: "consent" }>;

export interface AskAssistantEvents {
  assistantConsent(turnId: string, label: string): void;
  assistantAsk(turnId: string, option: string): void;
  assistantRemember(turnId: string, label: string): void;
}

export function AskConsentCard({ turn, on }: { turn: ConsentTurn; on: AskAssistantEvents }) {
  const { card } = turn;
  return (
    <div
      className="micro-ask-turn micro-ask-turn--micro micro-ask-consent"
      data-testid="ask-consent"
      aria-label={card.title}
    >
      {card.renewed ? (
        <p className="micro-ask-turn__text" data-testid="ask-consent-renewed">
          {card.renewed}
        </p>
      ) : null}
      <p className="micro-ask-turn__text micro-ask-turn__text--title">{card.title}</p>
      <p className="micro-ask-turn__text">{card.explanation}</p>
      <div className="micro-ask-consent__lines">
        <p>{card.sent}</p>
        <p>{card.notSent}</p>
        <p>{card.note}</p>
        {card.voice ? <p>{card.voice}</p> : null}
      </div>
      <div className="micro-ask-turn__actions" data-testid="ask-consent-buttons">
        <Button action="commit" onClick={() => on.assistantConsent(turn.id, card.allow)}>
          {card.allow}
        </Button>
        <Button action="quiet" onClick={() => on.assistantConsent(turn.id, card.later)}>
          {card.later}
        </Button>
      </div>
      <p className="micro-ask-turn__meta">{card.footer}</p>
    </div>
  );
}

export function AskAssistantView({
  turn,
  amountsHidden,
  on,
}: {
  turn: AssistantTurn;
  amountsHidden: boolean;
  on: AskAssistantEvents;
}) {
  return (
    <div
      className="micro-ask-turn micro-ask-turn--micro micro-ask-assistant"
      data-testid="ask-assistant"
    >
      {turn.opinion ? (
        <p className="micro-ask-assistant__opinion" data-testid="ask-assistant-opinion">
          {turn.opinion}
        </p>
      ) : null}
      <p className="micro-ask-turn__text" data-testid="ask-assistant-answer">
        {maskAmounts(turn.answer, amountsHidden)}
      </p>
      {turn.limit ? (
        <p className="micro-ask-turn__meta" data-testid="ask-assistant-limit">
          {turn.limit}
        </p>
      ) : null}
      {turn.ask ? (
        <div className="micro-ask-assistant__ask" data-testid="ask-assistant-ask">
          <p className="micro-ask-turn__text">{turn.ask.text}</p>
          <div className="micro-ask-turn__actions">
            {turn.ask.options.map(option => (
              <Button action="secondary" key={option} onClick={() => on.assistantAsk(turn.id, option)}>
                {option}
              </Button>
            ))}
          </div>
        </div>
      ) : null}
      {turn.memory ? (
        <div className="micro-ask-assistant__memory" data-testid="ask-assistant-memory">
          <p className="micro-ask-turn__text">{turn.memory.question}</p>
          <div className="micro-ask-turn__actions">
            {turn.memory.buttons.map(label => (
              <Button action="secondary" key={label} onClick={() => on.assistantRemember(turn.id, label)}>
                {label}
              </Button>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
