/**
 * أمر خادم المساعد الذكي (31/12/2026) — ذ8: صفحة إدارة «المساعد الذكي»
 * /admin/ask — مفتاحا المساعد والصوت، والنموذج لكل مهمة من قائمة النماذج،
 * والحدود، واستهلاك آخر 30 يوماً، وأسئلة التحسين مع «تمت المعالجة».
 *
 * الحالة كما هي في الحقيقة: تشغيل المفتاح بلا ربط الذكاء الاصطناعي في بيئة
 * النشر يعرض السبب ولا يقول «يعمل». والحفظ يمرّ بورقة السبب (القيمة قبل
 * وبعد) كنمط إعدادات الإدارة، وكل تغيير يُسجَّل في سجل الإدارة خادمياً.
 * لا نص سؤال في الصفحة إلا أسئلة التحسين التي كتبها المستخدم بنفسه.
 *
 * للإدارة وحدها (الحارس الخادمي في نقطة القراءة نفسها — 403 لغيرها).
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { useNetworkSession } from "@/app/useNetworkSession";
import { ApiError } from "@/application/network";
import { t } from "@/application/market/strings";
import {
  fetchAdminAskOverview,
  setAdminAskImprovementHandled,
  updateAdminAskSettings,
  type AdminAskImprovement,
  type AdminAskOverview,
  type AdminAskSettingsPatch,
} from "@/application/admin";
import { formatInteger, formatLocalDateTime } from "@/presentation/formatters";
import { Button, EmptyState, Notice } from "@/components/primitives";
import {
  ASK_FAILURE_LABELS,
  ASK_FIELD_LABELS,
  ASK_REJECTION_LABELS,
  ASK_TASK_LABELS,
  askStateText,
  askValueText,
} from "./adminAskLabels";

type LoadPhase = "loading" | "ready" | "error" | "refused";

/** أقل طول للسبب بعد التقليم — القيمة نفسها في كل شاشات الإدارة. */
const REASON_MIN = 3;

type Draft = Omit<AdminAskSettingsPatch, "modelVoice">;

const CAP_FIELDS: Array<{
  key: "dailyNeuronsCap" | "userDailyAdvice" | "userDailyUnderstand" | "userDailyVoice";
  min: number;
  max: number;
}> = [
  { key: "dailyNeuronsCap", min: 0, max: 10_000_000 },
  { key: "userDailyAdvice", min: 0, max: 1000 },
  { key: "userDailyUnderstand", min: 0, max: 10_000 },
  { key: "userDailyVoice", min: 0, max: 1000 },
];

function timeLabel(at: number): string {
  return formatLocalDateTime(new Date(at).toISOString()) ?? "—";
}

function draftOf(settings: AdminAskSettingsPatch): Draft {
  return {
    assistantEnabled: settings.assistantEnabled,
    voiceEnabled: settings.voiceEnabled,
    modelUnderstand: settings.modelUnderstand,
    modelExplain: settings.modelExplain,
    modelFallback: settings.modelFallback,
    dailyNeuronsCap: settings.dailyNeuronsCap,
    userDailyAdvice: settings.userDailyAdvice,
    userDailyUnderstand: settings.userDailyUnderstand,
    userDailyVoice: settings.userDailyVoice,
  };
}

/** الصفحة خلف بوابات الجلسة الأربع — كصفحة «بلاغات المستخدمين». */
export default function AdminAskPage() {
  const { session, loading: sessionLoading, failed: sessionFailed, refresh } = useNetworkSession();
  const [phase, setPhase] = useState<LoadPhase>("loading");
  const [overview, setOverview] = useState<AdminAskOverview | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const [savedChanges, setSavedChanges] = useState<string[] | null>(null);
  const [markingId, setMarkingId] = useState<string | null>(null);
  const [markError, setMarkError] = useState(false);

  const load = useCallback(async () => {
    setPhase("loading");
    try {
      const body = await fetchAdminAskOverview();
      setOverview(body);
      setDraft(draftOf(body.settings));
      setPhase("ready");
    } catch (cause) {
      setOverview(null);
      setPhase(cause instanceof ApiError && cause.status === 403 ? "refused" : "error");
    }
  }, []);

  useEffect(() => {
    if (sessionLoading || !session.authenticated || session.isAdmin !== true) return;
    void load();
  }, [sessionLoading, session.authenticated, session.isAdmin, load]);

  /** الحقول التي تغيّرت في المسودة عن المحفوظ — للعرض في ورقة السبب فقط
   * (الخادم يحسب الفروق الفعلية وحده ويسجّلها). */
  const changes = useMemo<Array<{ key: keyof Draft; before: unknown; after: unknown }>>(() => {
    if (overview === null || draft === null) return [];
    const saved = draftOf(overview.settings) as Record<string, unknown>;
    return (Object.keys(draft) as Array<keyof Draft>)
      .filter(key => (draft as Record<string, unknown>)[key] !== saved[key])
      .map(key => ({ key, before: saved[key], after: (draft as Record<string, unknown>)[key] }));
  }, [overview, draft]);

  const save = async (): Promise<void> => {
    if (saving || changes.length === 0) return;
    setSaving(true);
    setSaveError(false);
    setSavedChanges(null);
    const patch: Partial<AdminAskSettingsPatch> = {};
    for (const change of changes) (patch as Record<string, unknown>)[change.key] = change.after;
    try {
      const result = await updateAdminAskSettings(patch, reason.trim());
      setOverview(current =>
        current === null ? current : { ...current, settings: result.settings, state: result.state },
      );
      setDraft(draftOf(result.settings));
      setSavedChanges(result.changes);
      setReason("");
      setSheetOpen(false);
    } catch {
      setSaveError(true);
    } finally {
      setSaving(false);
    }
  };

  const toggleImprovement = async (row: AdminAskImprovement): Promise<void> => {
    if (markingId !== null) return;
    setMarkingId(row.id);
    setMarkError(false);
    try {
      const result = await setAdminAskImprovementHandled(row.id, row.handledAt === null);
      setOverview(current =>
        current === null
          ? current
          : {
              ...current,
              improvements: current.improvements.map(item =>
                item.id === row.id ? { ...item, handledAt: result.handledAt } : item,
              ),
            },
      );
    } catch {
      setMarkError(true);
    } finally {
      setMarkingId(null);
    }
  };

  if (!sessionLoading && sessionFailed) {
    return (
      <div className="micro-page-pad" data-testid="admin-ask-session-failed">
        <h1>المساعد الذكي</h1>
        <Notice tone="error">
          تعذر التحقق من جلستك الآن — انقطاع الشبكة لا يعني أنك غير مصرح. تحقق من اتصالك ثم أعد المحاولة.
        </Notice>
        <Button action="secondary" onClick={() => void refresh()}>
          إعادة المحاولة
        </Button>
      </div>
    );
  }

  if (sessionLoading) {
    return (
      <div className="micro-route-loading" role="status">
        جارٍ التحقق من صلاحية الإدارة…
      </div>
    );
  }

  if (!session.authenticated) {
    return (
      <div className="micro-page-pad" data-testid="admin-ask-signin-gate">
        <h1>المساعد الذكي</h1>
        <Notice tone="error">هذه الصفحة لحساب الإدارة وحده — سجّل الدخول بحساب الإدارة.</Notice>
      </div>
    );
  }

  if (session.isAdmin !== true) {
    return (
      <div className="micro-page-pad" data-testid="admin-ask-refused">
        <h1>المساعد الذكي</h1>
        <Notice tone="error">حسابك لا يملك صلاحية الإدارة — هذه الصفحة لحساب الإدارة المنفصل وحده.</Notice>
      </div>
    );
  }

  const assistantState = overview?.state.assistant ?? "off";
  const voiceState = overview?.state.voice ?? "off";

  return (
    <section className="admin-ask-page" data-testid="admin-ask-page">
      <div className="micro-page-heading">
        <span className="micro-overline">لوحة المشرف</span>
        <h1>المساعد الذكي</h1>
        <p>تشغيل «اسأل مايكرو» والصوت، والنموذج لكل مهمة، والحدود، والاستهلاك، وأسئلة التحسين.</p>
      </div>

      {phase === "error" ? (
        <Notice tone="error">تعذر تحميل إعدادات المساعد الآن — أعد المحاولة.</Notice>
      ) : null}
      {phase === "refused" ? (
        <Notice tone="error" data-testid="admin-ask-refused">
          حسابك لا يملك صلاحية إدارة المساعد الذكي.
        </Notice>
      ) : null}
      {phase === "loading" ? (
        <p className="micro-route-loading" role="status">
          جارٍ تحميل إعدادات المساعد…
        </p>
      ) : null}

      {phase === "ready" && overview !== null && draft !== null ? (
        <>
          <section className="micro-admin-section" aria-labelledby="admin-ask-state-title">
            <h2 id="admin-ask-state-title">الحالة</h2>
            <Notice
              tone={
                assistantState === "on" ? "success" : assistantState === "unavailable" ? "error" : "neutral"
              }
              data-testid="admin-ask-state-assistant"
            >
              {askStateText("assistant", assistantState)}
            </Notice>
            <p className="micro-admin-note" data-testid="admin-ask-state-voice">
              {askStateText("voice", voiceState)}
            </p>
            {!overview.migrationApplied ? (
              <p className="micro-admin-note">
                لا يمكن حفظ الإعدادات حتى يُطبَّق ترحيل قاعدة البيانات المطلوب على الإنتاج.
              </p>
            ) : null}
          </section>

          <section className="micro-admin-section" aria-labelledby="admin-ask-switches-title">
            <h2 id="admin-ask-switches-title">التشغيل والنماذج</h2>
            <div className="admin-ask-switches">
              <label className="admin-ask-switch">
                <input
                  type="checkbox"
                  role="switch"
                  data-testid="admin-ask-switch-assistant"
                  checked={draft.assistantEnabled === true}
                  disabled={!overview.migrationApplied}
                  onChange={event => setDraft({ ...draft, assistantEnabled: event.target.checked })}
                />
                <span>{ASK_FIELD_LABELS.assistantEnabled}</span>
              </label>
              <label className="admin-ask-switch">
                <input
                  type="checkbox"
                  role="switch"
                  data-testid="admin-ask-switch-voice"
                  checked={draft.voiceEnabled === true}
                  disabled={!overview.migrationApplied}
                  onChange={event => setDraft({ ...draft, voiceEnabled: event.target.checked })}
                />
                <span>{ASK_FIELD_LABELS.voiceEnabled}</span>
              </label>
            </div>
            <div className="admin-ask-models">
              {(["modelUnderstand", "modelExplain", "modelFallback"] as const).map(key => (
                <label className="micro-field" key={key}>
                  <span className="micro-field-label">{ASK_FIELD_LABELS[key]}</span>
                  <select
                    data-testid={`admin-ask-model-${key}`}
                    value={draft[key]}
                    disabled={!overview.migrationApplied}
                    onChange={event => setDraft({ ...draft, [key]: event.target.value })}
                  >
                    {overview.models.map(model => (
                      <option key={model} value={model}>
                        {model}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
              <p className="micro-admin-note">
                {ASK_FIELD_LABELS.modelVoice}: <span dir="ltr">{overview.settings.modelVoice}</span>
              </p>
            </div>
          </section>

          <section className="micro-admin-section" aria-labelledby="admin-ask-limits-title">
            <h2 id="admin-ask-limits-title">الحدود</h2>
            <div className="admin-ask-caps">
              {CAP_FIELDS.map(field => (
                <label className="micro-field" key={field.key}>
                  <span className="micro-field-label">{ASK_FIELD_LABELS[field.key]}</span>
                  <input
                    type="number"
                    data-testid={`admin-ask-cap-${field.key}`}
                    value={draft[field.key] ?? 0}
                    min={field.min}
                    max={field.max}
                    disabled={!overview.migrationApplied}
                    onChange={event =>
                      setDraft({ ...draft, [field.key]: Number.parseInt(event.target.value, 10) || 0 })
                    }
                  />
                </label>
              ))}
            </div>
            <p className="micro-admin-note" data-testid="admin-ask-today">
              استهلاك الحساب اليوم: {formatInteger(overview.usage.today.used)} من أصل{" "}
              {formatInteger(overview.usage.today.cap)} Neurons.
            </p>
            <Button
              onClick={() => {
                setReason("");
                setSavedChanges(null);
                setSaveError(false);
                setSheetOpen(true);
              }}
              disabled={changes.length === 0 || saving}
              data-testid="admin-ask-save"
            >
              حفظ الإعدادات
            </Button>
            {changes.length > 0 && !sheetOpen ? (
              <p className="micro-admin-note" data-testid="admin-ask-unsaved">
                لديك {formatInteger(changes.length)} تغيير لم يُحفظ بعد.
              </p>
            ) : null}
            {savedChanges !== null ? (
              <Notice tone="success" data-testid="admin-ask-saved">
                حُفظت الإعدادات الجديدة، وتسري على الطلب التالي.
              </Notice>
            ) : null}
            {saveError ? <Notice tone="error">تعذّر حفظ الإعدادات — أعد المحاولة.</Notice> : null}
          </section>

          {sheetOpen ? (
            <section className="admin-settings-sheet" aria-labelledby="admin-ask-sheet-title">
              <h2 id="admin-ask-sheet-title">حفظ تغييرات المساعد الذكي؟</h2>
              <dl className="admin-settings-value-pair" data-testid="admin-ask-sheet-changes">
                {changes.map(change => (
                  <div key={change.key}>
                    <dt>{ASK_FIELD_LABELS[change.key]}</dt>
                    <dd>
                      {askValueText(change.key, change.before)} ← {askValueText(change.key, change.after)}
                    </dd>
                  </div>
                ))}
              </dl>
              <label className="micro-field">
                <span className="micro-field-label">سبب التغيير</span>
                <input
                  type="text"
                  data-testid="admin-ask-reason"
                  value={reason}
                  onChange={event => setReason(event.target.value)}
                />
              </label>
              <div className="admin-settings-sheet-actions">
                <Button
                  onClick={() => void save()}
                  disabled={reason.trim().length < REASON_MIN || saving}
                  data-testid="admin-ask-confirm"
                >
                  حفظ التغييرات
                </Button>
                <Button
                  action="ghost"
                  onClick={() => setSheetOpen(false)}
                  disabled={saving}
                  data-testid="admin-ask-cancel"
                >
                  إلغاء
                </Button>
              </div>
            </section>
          ) : null}

          <section className="micro-admin-section" aria-labelledby="admin-ask-usage-title">
            <h2 id="admin-ask-usage-title">الاستهلاك آخر {formatInteger(overview.usage.days)} يوماً</h2>
            <dl className="admin-ask-usage" data-testid="admin-ask-usage">
              <div>
                <dt>الطلبات</dt>
                <dd>{formatInteger(overview.usage.requests)}</dd>
              </div>
              <div>
                <dt>الناجحة</dt>
                <dd>{formatInteger(overview.usage.ok)}</dd>
              </div>
              <div>
                <dt>المرفوضة بعد الفحص</dt>
                <dd>{formatInteger(overview.usage.rejected)}</dd>
              </div>
              <div>
                <dt>الفاشلة</dt>
                <dd>{formatInteger(overview.usage.failed)}</dd>
              </div>
              <div>
                <dt>الاستهلاك (Neurons)</dt>
                <dd>{formatInteger(overview.usage.neurons)}</dd>
              </div>
            </dl>
            <h3>أسباب الرفض بعد الفحص</h3>
            <AskOutcomeList
              outcomes={overview.usage.outcomes}
              kind="rejected"
              labels={ASK_REJECTION_LABELS}
            />
            <h3>أسباب الفشل</h3>
            <AskOutcomeList outcomes={overview.usage.outcomes} kind="failed" labels={ASK_FAILURE_LABELS} />
            <h3>الطلبات حسب المهمة</h3>
            <ul className="admin-ask-outcomes" data-testid="admin-ask-tasks">
              {Object.entries(overview.usage.tasks).map(([task, count]) => (
                <li key={task}>
                  {ASK_TASK_LABELS[task] ?? task}: {formatInteger(count)}
                </li>
              ))}
            </ul>
          </section>

          <section className="micro-admin-section" aria-labelledby="admin-ask-improvements-title">
            <h2 id="admin-ask-improvements-title">أسئلة التحسين</h2>
            {markError ? <Notice tone="error">تعذّر تحديث سؤال التحسين — أعد المحاولة.</Notice> : null}
            {overview.improvements.length === 0 ? (
              <EmptyState data-testid="admin-ask-improvements-empty" title="لا توجد أسئلة تحسين." />
            ) : (
              <div className="admin-ask-improvements" data-testid="admin-ask-improvements">
                {overview.improvements.map(row => (
                  <div
                    className="admin-problem-report-row"
                    key={row.id}
                    data-testid="admin-ask-improvement-row"
                    data-handled={row.handledAt === null ? "false" : "true"}
                  >
                    <p className="admin-problem-report-row__text">{row.text}</p>
                    <span className="admin-problem-report-row__meta">{timeLabel(row.createdAt)}</span>
                    <Button
                      action={row.handledAt === null ? "secondary" : "ghost"}
                      disabled={markingId === row.id}
                      onClick={() => void toggleImprovement(row)}
                      data-testid="admin-ask-improvement-handled"
                    >
                      {row.handledAt === null ? "تمت المعالجة" : "تراجع عن المعالجة"}
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      ) : null}
    </section>
  );
}

const REJECTED_PREFIX = "rejected:";

/** قائمة أسباب مرتّبة تنازلياً — الأعداد فقط، بلا نصوص أسئلة أو أجوبة.
 * `rejected` = ما بدأ بـrejected: (رمز فحص)، و`failed` = ما عدا النجاح والرفض. */
function AskOutcomeList({
  outcomes,
  kind,
  labels,
}: {
  outcomes: Record<string, number>;
  kind: "rejected" | "failed";
  labels: Record<string, string>;
}) {
  const rows = Object.entries(outcomes)
    .filter(([outcome, count]) => {
      if (count <= 0) return false;
      const rejected = outcome.startsWith(REJECTED_PREFIX);
      return kind === "rejected" ? rejected : !rejected && outcome !== "ok";
    })
    .sort((left, right) => right[1] - left[1]);
  if (rows.length === 0) return <p className="micro-admin-note">لا شيء في هذه الفترة.</p>;
  return (
    <ul className="admin-ask-outcomes">
      {rows.map(([outcome, count]) => {
        const code = kind === "rejected" ? outcome.slice(REJECTED_PREFIX.length) : outcome;
        return (
          <li key={outcome}>
            {labels[code] ?? code}: {formatInteger(count)}
          </li>
        );
      })}
    </ul>
  );
}
