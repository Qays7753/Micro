/**
 * مركز التحكم (أمر 2/1/2027 — الوكيل 2): الصفحة الواحدة التي يفتح منها
 * المالك أقسام مايكرو ويغلقها، ويغيّر الحدود المهمة، ويرجع أي تغيير.
 *
 * كل ما في الصفحة يُرسم من رد الخادم (القائمة الواحدة في
 * worker/application/controlCenter/registry.ts): المجموعات، وكل إعداد باسمه
 * وشرحه وقيمته الحالية، ثم آخر تغييراته (القيمة والشخص والوقت والسبب)
 * مع «إعادة القيمة السابقة» و«إعادة القيمة الأصلية» — وهما حفظان بالقيمة
 * السابقة أو الافتراضية عبر الطريق نفسه، فيمرّان بالتأكيد والتسجيل نفسه.
 *
 * الحفظ يفتح ورقة «غيّر {الاسم}؟» فيها القيمة قبل وبعد والسبب الإلزامي
 * والتأكيد الثاني حين يطلبه الإعداد. الطلب يحمل القيمة التي رآها المدير؛
 * فإن غيّرها أحدٌ في أثناء ذلك يرفضها الخادم، فتعرض الصفحة القيمة الجديدة
 * ولا تحفظ شيئاً.
 *
 * مختبرو التوصيل يبقون في صفحة الإعدادات (رابط منها وإليها)، وإعدادات
 * المساعد الذكي تبقى في صفحتها (رابط). الشكل من مكوّنات مايكرو الحالية.
 */
import { useCallback, useEffect, useState } from "react";
import { useLocation } from "wouter";
import { useNetworkSession } from "@/app/useNetworkSession";
import { ApiError } from "@/application/network";
import { t } from "@/application/market/strings";
import { formatLocalDateTime } from "@/presentation/formatters";
import { Button, Notice } from "@/components/primitives";
import {
  changedValueOf,
  confirmationRequiredOf,
  controlValueText,
  fetchControlCenter,
  msToAmmanWallTime,
  ammanWallTimeToMs,
  saveControlSetting,
  type ControlSettingView,
} from "@/application/admin/controlCenterService";

/** أقل طول للسبب بعد التقليم — القيمة الموحّدة في شاشات الإدارة والخادم. */
const REASON_MIN = 3;

/** مسودة القيمة الجديدة لكل نوع. */
type Draft =
  | { kind: "boolean" | "enum"; value: string }
  | { kind: "number"; value: string }
  | { kind: "text"; value: string }
  | { kind: "window"; start: string; end: string };

function draftOf(setting: ControlSettingView): Draft {
  if (setting.type === "boolean")
    return { kind: "boolean", value: setting.value === true ? "true" : "false" };
  if (setting.type === "enum") return { kind: "enum", value: String(setting.value) };
  if (setting.type === "number") return { kind: "number", value: String(setting.value) };
  if (setting.type === "window") {
    const window = (setting.value as { startAt: number | null; endAt: number | null } | null) ?? {
      startAt: null,
      endAt: null,
    };
    return { kind: "window", start: msToAmmanWallTime(window.startAt), end: msToAmmanWallTime(window.endAt) };
  }
  return { kind: "text", value: String(setting.value ?? "") };
}

/** القيمة كما ستُرسل إلى الخادم، أو null إن كانت المسودة غير صالحة. */
function draftValue(setting: ControlSettingView, draft: Draft): { value: unknown; invalid: string | null } {
  if (draft.kind === "boolean") return { value: draft.value === "true", invalid: null };
  if (draft.kind === "enum") return { value: draft.value, invalid: null };
  if (draft.kind === "number") {
    const parsed = Number(draft.value);
    if (draft.value.trim() === "" || !Number.isInteger(parsed))
      return { value: null, invalid: "اكتب عدداً صحيحاً." };
    if (setting.min !== null && parsed < setting.min)
      return { value: null, invalid: `أقل قيمة هي ${setting.min}.` };
    if (setting.max !== null && parsed > setting.max)
      return { value: null, invalid: `أعلى قيمة هي ${setting.max}.` };
    return { value: parsed, invalid: null };
  }
  if (draft.kind === "window") {
    const startAt = draft.start.trim() === "" ? null : ammanWallTimeToMs(draft.start);
    const endAt = draft.end.trim() === "" ? null : ammanWallTimeToMs(draft.end);
    if ((draft.start.trim() !== "" && startAt === null) || (draft.end.trim() !== "" && endAt === null)) {
      return { value: null, invalid: "اكتب الوقت بصيغة صحيحة." };
    }
    if (startAt !== null && endAt !== null && startAt >= endAt) {
      return { value: null, invalid: "النهاية يجب أن تكون بعد البداية." };
    }
    return { value: { startAt, endAt }, invalid: null };
  }
  const trimmed = draft.value.trim();
  if (setting.maxLength !== null && trimmed.length > setting.maxLength) {
    return { value: null, invalid: `أقصى طول هو ${setting.maxLength} حرفاً.` };
  }
  return { value: trimmed, invalid: null };
}

const sameJson = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

export default function AdminControlCenterPage() {
  const { session, loading: sessionLoading, failed: sessionFailed } = useNetworkSession();
  const [, navigate] = useLocation();
  const [view, setView] = useState<{
    groups: Array<{ id: string; name: string }>;
    settings: ControlSettingView[];
  } | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [changedNotice, setChangedNotice] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [sheet, setSheet] = useState<{ setting: ControlSettingView; value: unknown } | null>(null);
  const [reason, setReason] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [saving, setSaving] = useState(false);

  const draftKey = (setting: ControlSettingView): string =>
    setting.field === null ? setting.key : `${setting.key}#${setting.field}`;

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const body = await fetchControlCenter();
      setView(body);
      setDrafts(Object.fromEntries(body.settings.map(setting => [draftKey(setting), draftOf(setting)])));
    } catch {
      setError("تعذر تحميل مركز التحكم الآن — أعد المحاولة.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (sessionLoading || !session.authenticated || session.isAdmin !== true) return;
    void load();
  }, [sessionLoading, session.authenticated, session.isAdmin, load]);

  function openSheet(setting: ControlSettingView, value: unknown): void {
    setError(null);
    setSavedNotice(null);
    setReason("");
    setConfirmed(false);
    setSheet({ setting, value });
  }

  async function persist(
    setting: ControlSettingView,
    value: unknown,
    expected: unknown,
    confirm: boolean | undefined,
    sheetReason: string,
  ): Promise<boolean> {
    setSaving(true);
    try {
      await saveControlSetting({
        key: setting.key,
        field: setting.field,
        value,
        expected,
        reason: sheetReason,
        ...(confirm === undefined ? {} : { confirm }),
      });
      setSheet(null);
      setSavedNotice(`حُفظ «${setting.name}».`);
      await load();
      return true;
    } catch (cause) {
      if (changedValueOf(cause) !== null) {
        /* سبق أحدٌ إلى الإعداد: تُعرض القيمة الجديدة ولا يُحفظ شيء. */
        setSheet(null);
        setChangedNotice(
          `غيّر مدير آخر «${setting.name}» بعد أن فتحته. القيمة الحالية معروضة الآن، راجعها ثم احفظ من جديد.`,
        );
        await load();
        return false;
      }
      if (confirmationRequiredOf(cause)) {
        setError("هذا التغيير يحتاج تأكيداً ثانياً قبل الحفظ.");
        return false;
      }
      setError(
        cause instanceof ApiError
          ? "تعذر حفظ الإعداد — تأكد من القيمة ومن أن السبب 3 أحرف على الأقل ثم أعد المحاولة."
          : t("mk.adm.offline"),
      );
      return false;
    } finally {
      setSaving(false);
    }
  }

  if (sessionLoading) {
    return (
      <div className="micro-route-loading" role="status">
        جارٍ التحقق من صلاحية الإشراف…
      </div>
    );
  }

  if (sessionFailed) {
    return (
      <div className="micro-page-pad" data-testid="admin-control-session-failed">
        <h1>مركز التحكم</h1>
        <Notice tone="error">
          تعذر التحقق من جلستك الآن — انقطاع الشبكة لا يعني أنك غير مصرح. تحقق من اتصالك ثم أعد المحاولة.
        </Notice>
      </div>
    );
  }

  if (!session.authenticated || session.isAdmin !== true) {
    return (
      <div className="micro-page-pad" data-testid="admin-control-refused">
        <h1>مركز التحكم</h1>
        <Notice tone="error">هذه الشاشة لحساب الإدارة وحده.</Notice>
      </div>
    );
  }

  const sheetSetting = sheet?.setting ?? null;

  return (
    <section className="micro-page" data-testid="admin-control-page">
      <div className="micro-page-heading">
        <span className="micro-overline">لوحة المشرف</span>
        <h1>مركز التحكم</h1>
        <p>تفتح من هنا أقسام مايكرو وتغلقها، وتكتب رسالة لمستخدميها، وتغيّر حدودها، وتستطيع رجوع أي تغيير.</p>
      </div>

      <p className="admin-settings-steady-line" data-testid="admin-control-steady-line">
        إدارة الأقسام تعمل دائماً، مهما كانت هذه المفاتيح.
      </p>

      <div className="admin-settings-sheet-actions">
        <Button
          action="secondary"
          data-testid="admin-control-link-testers"
          onClick={() => navigate("/admin/settings")}
        >
          مختبرو التوصيل
        </Button>
        <Button
          action="secondary"
          data-testid="admin-control-link-ask"
          onClick={() => navigate("/admin/ask")}
        >
          إعدادات المساعد الذكي
        </Button>
      </div>

      {savedNotice !== null ? (
        <Notice tone="success" data-testid="admin-control-saved">
          {savedNotice}
        </Notice>
      ) : null}
      {changedNotice !== null ? (
        <Notice tone="info" data-testid="admin-control-changed">
          {changedNotice}
        </Notice>
      ) : null}
      {error !== null && sheet === null ? <Notice tone="error">{error}</Notice> : null}

      {loading && view === null ? (
        <div className="micro-route-loading" role="status">
          جارٍ تحميل مركز التحكم…
        </div>
      ) : view === null ? (
        <Button action="secondary" onClick={() => void load()}>
          أعد المحاولة
        </Button>
      ) : (
        view.groups.map(group => {
          const settings = view.settings.filter(setting => setting.group === group.id);
          if (settings.length === 0) return null;
          return (
            <section
              className="micro-admin-section"
              key={group.id}
              aria-labelledby={`admin-control-${group.id}`}
            >
              <h2 id={`admin-control-${group.id}`}>{group.name}</h2>
              {group.id === "announcement" ? (
                <AnnouncementPreview drafts={drafts} settings={settings} />
              ) : null}
              {settings.map(setting => {
                const id = draftKey(setting);
                const draft = drafts[id] ?? draftOf(setting);
                const candidate = draftValue(setting, draft);
                const current = setting.value;
                return (
                  <article
                    className="admin-control-setting"
                    key={id}
                    data-testid="admin-control-setting"
                    data-key={setting.key}
                    data-field={setting.field ?? ""}
                  >
                    <h3>{setting.name}</h3>
                    <p className="micro-admin-note">{setting.description}</p>
                    <p className="admin-control-current">
                      القيمة الحالية:{" "}
                      <b data-testid="admin-control-value">{controlValueText(setting, current)}</b>
                    </p>
                    <label className="micro-field">
                      <span className="micro-field-label">القيمة الجديدة</span>
                      {setting.type === "boolean" || setting.type === "enum" ? (
                        <select
                          data-testid="admin-control-input"
                          value={(draft as { value: string }).value}
                          onChange={event =>
                            setDrafts(prev => ({ ...prev, [id]: { ...draft, value: event.target.value } }))
                          }
                        >
                          {setting.type === "boolean"
                            ? [
                                { value: "false", label: setting.labels?.false ?? "مغلق" },
                                { value: "true", label: setting.labels?.true ?? "مفتوح" },
                              ].map(option => (
                                <option key={option.value} value={option.value}>
                                  {option.label}
                                </option>
                              ))
                            : (setting.options ?? []).map(option => (
                                <option key={option.value} value={option.value}>
                                  {option.label}
                                </option>
                              ))}
                        </select>
                      ) : null}
                      {setting.type === "number" ? (
                        <span className="admin-control-number">
                          <input
                            type="number"
                            inputMode="numeric"
                            data-testid="admin-control-input"
                            min={setting.min ?? undefined}
                            max={setting.max ?? undefined}
                            step={1}
                            value={(draft as { value: string }).value}
                            onChange={event =>
                              setDrafts(prev => ({ ...prev, [id]: { ...draft, value: event.target.value } }))
                            }
                          />
                          {setting.unit !== null ? <span>{setting.unit}</span> : null}
                        </span>
                      ) : null}
                      {setting.type === "text" ? (
                        <textarea
                          data-testid="admin-control-input"
                          rows={4}
                          maxLength={setting.maxLength ?? undefined}
                          value={(draft as { value: string }).value}
                          onChange={event =>
                            setDrafts(prev => ({ ...prev, [id]: { ...draft, value: event.target.value } }))
                          }
                        />
                      ) : null}
                      {setting.type === "window" ? (
                        <span className="admin-control-window">
                          <span className="micro-field">
                            <span className="micro-field-label">من (بتوقيت عمّان)</span>
                            <input
                              type="datetime-local"
                              data-testid="admin-control-window-start"
                              value={(draft as { start: string }).start}
                              onChange={event =>
                                setDrafts(prev => ({
                                  ...prev,
                                  [id]: { ...draft, start: event.target.value },
                                }))
                              }
                            />
                          </span>
                          <span className="micro-field">
                            <span className="micro-field-label">إلى (بتوقيت عمّان)</span>
                            <input
                              type="datetime-local"
                              data-testid="admin-control-window-end"
                              value={(draft as { end: string }).end}
                              onChange={event =>
                                setDrafts(prev => ({ ...prev, [id]: { ...draft, end: event.target.value } }))
                              }
                            />
                          </span>
                        </span>
                      ) : null}
                    </label>
                    {candidate.invalid !== null ? (
                      <p className="admin-person-hint" data-testid="admin-control-invalid">
                        {candidate.invalid}
                      </p>
                    ) : null}
                    <div className="admin-person-actions">
                      <Button
                        data-testid="admin-control-save"
                        disabled={candidate.invalid !== null || sameJson(candidate.value, current)}
                        onClick={() => candidate.value !== null && openSheet(setting, candidate.value)}
                      >
                        حفظ
                      </Button>
                    </div>

                    {/* التاريخ والاسترجاع (البند 2): آخر التغييرات، وزرا إعادة القيمة السابقة والأصلية. */}
                    <div className="admin-control-history" data-testid="admin-control-history">
                      <p className="micro-field-label">آخر التغييرات</p>
                      {setting.history.length === 0 ? (
                        <p className="micro-admin-note">لم يُغيَّر هذا الإعداد بعد.</p>
                      ) : (
                        <ul>
                          {setting.history.map((entry, index) => (
                            <li key={`${entry.at}-${index}`}>
                              {historyValueText(setting, entry.value)} · {entry.actorName ?? "مدير"} ·{" "}
                              {formatLocalDateTime(new Date(entry.at).toISOString()) ?? "—"}
                              {entry.reason === null ? "" : ` · السبب: ${entry.reason}`}
                            </li>
                          ))}
                        </ul>
                      )}
                      <div className="admin-person-actions">
                        <Button
                          action="secondary"
                          data-testid="admin-control-undo"
                          disabled={
                            setting.history.length === 0 || sameJson(setting.history[0]?.before, current)
                          }
                          onClick={() => {
                            /* القيمة السابقة = القيمة التي كان عليها الإعداد قبل آخر تغيير. */
                            const previous = setting.history[0]?.before;
                            if (previous !== undefined && !sameJson(previous, current))
                              openSheet(setting, previous);
                          }}
                        >
                          إعادة القيمة السابقة
                        </Button>
                        <Button
                          action="secondary"
                          data-testid="admin-control-default"
                          disabled={sameJson(current, setting.default)}
                          onClick={() => openSheet(setting, setting.default)}
                        >
                          إعادة القيمة الأصلية
                        </Button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </section>
          );
        })
      )}

      {sheet !== null && sheetSetting !== null ? (
        <section
          className="admin-settings-sheet"
          role="alertdialog"
          aria-label={`تغيير ${sheetSetting.name}`}
          data-testid="admin-control-sheet"
        >
          <h2>غيّر {sheetSetting.name}؟</h2>
          <p className="admin-settings-value-pair" data-testid="admin-control-before-after">
            <bdi>قبل: {controlValueText(sheetSetting, sheetSetting.value)}</bdi>
            <bdi>بعد: {controlValueText(sheetSetting, sheet.value)}</bdi>
          </p>
          {needsConfirmation(sheetSetting, sheet.value) ? (
            <Notice tone="info" data-testid="admin-control-confirm-text">
              {sheetSetting.confirmText}
            </Notice>
          ) : null}
          <label className="micro-field">
            <span className="micro-field-label">السبب</span>
            <textarea
              data-testid="admin-control-reason"
              value={reason}
              onChange={event => setReason(event.target.value)}
              rows={3}
            />
          </label>
          {needsConfirmation(sheetSetting, sheet.value) ? (
            <label className="admin-control-confirm">
              <input
                type="checkbox"
                data-testid="admin-control-confirm"
                checked={confirmed}
                onChange={event => setConfirmed(event.target.checked)}
              />
              <span>أؤكد المتابعة بعد قراءة التحذير.</span>
            </label>
          ) : null}
          {error !== null ? <Notice tone="error">{error}</Notice> : null}
          <div className="admin-settings-sheet-actions">
            <Button
              action="create"
              loading={saving}
              disabled={
                reason.trim().length < REASON_MIN ||
                (needsConfirmation(sheetSetting, sheet.value) && !confirmed)
              }
              data-testid="admin-control-confirm-save"
              onClick={() =>
                void persist(
                  sheetSetting,
                  sheet.value,
                  sheetSetting.value,
                  needsConfirmation(sheetSetting, sheet.value) ? true : undefined,
                  reason.trim(),
                )
              }
            >
              غيّر الإعداد
            </Button>
            <Button action="secondary" onClick={() => setSheet(null)} data-testid="admin-control-cancel">
              تراجع
            </Button>
          </div>
        </section>
      ) : null}
    </section>
  );
}

/** معاينة رسالة المستخدمين (البند 4): كيف تظهر الآن بالنص والوقت المكتوبَين. */
function AnnouncementPreview({
  drafts,
  settings,
}: {
  drafts: Record<string, Draft>;
  settings: ControlSettingView[];
}) {
  const textSetting = settings.find(setting => setting.key === "announcement.text");
  const windowSetting = settings.find(setting => setting.key === "announcement.window");
  const text =
    textSetting === undefined
      ? ""
      : String((drafts[textSetting.key] as { value: string } | undefined)?.value ?? "").trim();
  const windowDraft =
    windowSetting === undefined
      ? undefined
      : (drafts[windowSetting.key] as { start: string; end: string } | undefined);
  const startMs =
    windowDraft === undefined || windowDraft.start.trim() === ""
      ? null
      : ammanWallTimeToMs(windowDraft.start);
  const endMs =
    windowDraft === undefined || windowDraft.end.trim() === "" ? null : ammanWallTimeToMs(windowDraft.end);
  const now = Date.now();
  let status = "تظهر الآن أعلى التطبيق.";
  if (text === "") status = "لا تظهر: النص فارغ.";
  else if (startMs !== null && startMs > now) status = "لا تظهر الآن: قبل وقت البداية.";
  else if (endMs !== null && endMs <= now) status = "لا تظهر الآن: انتهى وقتها.";
  return (
    <section
      className="admin-settings-sheet"
      aria-label="معاينة رسالة المستخدمين"
      data-testid="admin-control-preview"
    >
      <h2>معاينة الرسالة</h2>
      <Notice tone="info" data-testid="admin-control-preview-text">
        {text === "" ? "لا يوجد نص بعد." : text}
      </Notice>
      <p className="micro-admin-note" data-testid="admin-control-preview-status">
        {status}
      </p>
    </section>
  );
}

/** هل تطلب القيمة الجديدة تأكيداً ثانياً؟ القيم المطلوبة تأتي من الخادم. */
function needsConfirmation(setting: ControlSettingView, value: unknown): boolean {
  return setting.confirmText !== null && setting.confirmValues.includes(String(value));
}

const historyValueText = controlValueText;
