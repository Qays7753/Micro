/**
 * شاشة «اسأل مايكرو» — عرض فقط (أمر الشاشة 31/12/2026 — DOC-079/WS-277).
 *
 * عقد المكوّنات في هذا البيت: تأخذ الحالة props وترجع الأحداث فقط — بلا شبكة
 * ولا تخزين ولا حساب ولا نصوص محسوبة. لهذا تُستبدل لاحقاً بمكونات المكتبة
 * دون أن يتغير ما تحتها (المتحكّم في application/ask). النصوص المعتمدة تمرَّر
 * جاهزة من المتحكّم أو تُكتب هنا حرفياً من 1-TEXTS.md ومن الأمر.
 */
import { ArrowRight, Send } from "lucide-react";
import { Button, EmptyState, Field, LoadingState, Notice } from "@/components/primitives";
import type { AskViewState } from "@/application/ask";

export type AskSessionState = "loading" | "failed" | "guest" | "ok";

export interface AskScreenEvents {
  back(): void;
  retry(): void;
  refreshSession(): void;
  signIn(): void;
  createProject(): void;
  composerChange(value: string): void;
  send(): void;
}

export interface AskScreenProps {
  session: AskSessionState;
  state: AskViewState;
  on: AskScreenEvents;
}

export const ASK_TITLE = "اسأل مايكرو";

export function AskScreen({ session, state, on }: AskScreenProps) {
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
          <div className="micro-ask-thread" data-testid="ask-thread">
            {state.turns.map(turn => (
              <div
                key={turn.id}
                className={`micro-ask-turn micro-ask-turn--${turn.who}`}
                data-testid={`ask-turn-${turn.who}`}
              >
                <p className="micro-ask-turn__text">{turn.text}</p>
              </div>
            ))}
          </div>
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
          </form>
        </>
      ) : null}
    </div>
  );
}

/* نصوص الصفحة التي ليست في 1-TEXTS.md — من الأمر نفسه حرفياً حيث ورد. */
const NO_PROJECT_TEXT = "اسأل مايكرو لأصحاب المشاريع في المالية. أنشئ مشروعك لتبدأ.";
