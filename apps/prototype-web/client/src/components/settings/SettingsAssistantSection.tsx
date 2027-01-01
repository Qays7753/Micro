/**
 * قسم «المساعد الذكي» في الإعدادات — عرض فقط (أمر الشاشة 31/12/2026 —
 * DOC-079/WS-277، ح7): حالة الإذن وزر إيقافه، و«ما يتذكّره المساعد» مع حذف
 * كل سطر وتراجعه، وحذف المحادثات بتأكيد. والمساعد مطفأً: حذف المحادثات فقط.
 * الحالة والأحداث من بيت التطبيق (`askSettings`)؛ كل نص جاهز. بلا شبكة ولا
 * تخزين هنا.
 */
import { Button, Notice } from "@/components/primitives";
import { SETTINGS, type AskSettingsState } from "@/application/ask";

export interface SettingsAssistantEvents {
  assistantRevoke(): void;
  assistantDeleteMemory(id: string): void;
  assistantUndoDelete(): void;
  assistantDeleteConversations(): void;
  assistantConfirmDeleteConversations(): void;
  assistantCancelDeleteConversations(): void;
}

export function SettingsAssistantSection({
  state,
  on,
}: {
  state: AskSettingsState;
  on: SettingsAssistantEvents;
}) {
  /* الحالة تُقرأ عند فتح القسم؛ ما دامت null فالقسم يعرض حذف المحادثات فقط. */
  const enabled = state.status?.enabled === true;
  const granted = state.status?.consent === "granted";
  return (
    <details className="micro-decision-layer" open data-testid="settings-assistant">
      <summary className="micro-decision-layer-summary">
        <span>
          <b>{SETTINGS.title}</b>
        </span>
      </summary>
      <section className="micro-settings-list" aria-label={SETTINGS.title}>
        {enabled ? (
          <>
            <article className="micro-setting-row" data-testid="settings-assistant-consent">
              <div>
                <h2>{SETTINGS.title}</h2>
                <p>{granted ? SETTINGS.working : SETTINGS.stopped}</p>
              </div>
              {granted ? (
                <Button
                  action="secondary"
                  data-testid="settings-assistant-stop"
                  disabled={state.busy}
                  onClick={on.assistantRevoke}
                >
                  {SETTINGS.stop}
                </Button>
              ) : null}
            </article>
            <article className="micro-setting-row" data-testid="settings-assistant-memory">
              <div>
                <h2>{SETTINGS.memoryTitle}</h2>
                <p>{SETTINGS.memoryExplanation}</p>
                {state.memory.length === 0 ? (
                  <p data-testid="settings-assistant-memory-empty">{SETTINGS.memoryEmpty}</p>
                ) : null}
                <ul className="micro-ask-history__list">
                  {state.memory.map(line => (
                    <li
                      className="micro-setting-row"
                      key={line.id}
                      data-testid="settings-assistant-memory-line"
                    >
                      <div>
                        <p>{line.text}</p>
                      </div>
                      <Button
                        action="quiet"
                        disabled={state.busy}
                        onClick={() => on.assistantDeleteMemory(line.id)}
                      >
                        {SETTINGS.deleteLine}
                      </Button>
                    </li>
                  ))}
                </ul>
                {state.undone !== null ? (
                  <Notice tone="neutral" data-testid="settings-assistant-deleted">
                    <span>{SETTINGS.deleted}</span>{" "}
                    <Button action="quiet" disabled={state.busy} onClick={on.assistantUndoDelete}>
                      {SETTINGS.undo}
                    </Button>
                  </Notice>
                ) : null}
              </div>
            </article>
          </>
        ) : null}
        <article className="micro-setting-row" data-testid="settings-assistant-conversations">
          <div>
            <h2>{SETTINGS.deleteConversations}</h2>
          </div>
          {state.confirming ? (
            <div data-testid="settings-assistant-confirm">
              <Button
                action="commit"
                data-testid="settings-assistant-confirm-delete"
                disabled={state.busy}
                onClick={on.assistantConfirmDeleteConversations}
              >
                {SETTINGS.confirm}
              </Button>{" "}
              <Button action="quiet" disabled={state.busy} onClick={on.assistantCancelDeleteConversations}>
                {SETTINGS.cancel}
              </Button>
            </div>
          ) : (
            <Button
              action="secondary"
              data-testid="settings-assistant-delete-conversations"
              disabled={state.busy}
              onClick={on.assistantDeleteConversations}
            >
              {SETTINGS.deleteConversations}
            </Button>
          )}
        </article>
      </section>
    </details>
  );
}
