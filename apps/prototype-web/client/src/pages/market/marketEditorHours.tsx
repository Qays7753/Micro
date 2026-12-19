/**
 * ساعات التواصل في الخطوة الثالثة (سوق Micro — الموجة 4، أمر
 * docs/market/orders/wave-4.md الخطوة 4؛ مواصفة S-05.3): «في أي وقت» أو
 * «أوقات محددة» — والأخيرة أيام الأسبوع رقاقات متعددة ومن/إلى بحقلَي وقت
 * HH:MM، وخطأ النهاية قبل البداية. فصل DOC-034 عن marketEditorContact.tsx
 * (دخل شريط WATCH فخرج قسمه الأكبر).
 */

import { t } from "@/application/market/strings";
import { TimePicker } from "@/components/market/EditorControls";

/** ساعات التواصل كما تُحمل في حالة المحرر (الحقول الاختيارية نقصها مقبول). */
export interface EditorHoursValue {
  always: boolean;
  days?: string[] | null;
  from?: string | null;
  to?: string | null;
}

const DAYS = (["sat", "sun", "mon", "tue", "wed", "thu", "fri"] as const).map(id => ({
  id,
  key: `mk.ed.day_${id}` as const,
}));

export interface EditorHoursProps {
  hours: EditorHoursValue;
  error: string | null;
  onChange: (hours: EditorHoursValue) => void;
}

export function EditorHours({ hours, error, onChange }: EditorHoursProps) {
  const set = (next: EditorHoursValue) => onChange(next);
  const toggleDay = (dayId: (typeof DAYS)[number]["id"]) => {
    const current = hours.days ?? [];
    const active = current.includes(dayId);
    set({
      always: false,
      days: active ? current.filter(id => id !== dayId) : [...current, dayId],
      from: hours.from ?? null,
      to: hours.to ?? null,
    });
  };
  return (
    <>
      <fieldset className="market-field">
        <legend className="market-field__label">{t("mk.ed.hours")}</legend>
        {(
          [
            { id: "always", key: "mk.ed.hours_always" },
            { id: "limited", key: "mk.ed.hours_limited" },
          ] as const
        ).map(entry => (
          <label key={entry.id} className="market-radio">
            <input
              type="radio"
              name="market-editor-hours"
              value={entry.id}
              checked={hours.always === (entry.id === "always")}
              onChange={() =>
                set(
                  entry.id === "always"
                    ? { always: true }
                    : {
                        always: false,
                        days: hours.days ?? [],
                        from: hours.from ?? null,
                        to: hours.to ?? null,
                      },
                )
              }
              data-testid={`market-editor-hours-${entry.id}`}
            />
            <span>{t(entry.key)}</span>
          </label>
        ))}
        {error !== null ? <span className="market-field__error">{error}</span> : null}
      </fieldset>
      {!hours.always ? (
        <div className="market-editor-hours">
          <div className="market-editor-hours__days" role="group" aria-label={t("mk.ed.hours_days")}>
            {DAYS.map(day => {
              const active = (hours.days ?? []).includes(day.id);
              return (
                <button
                  key={day.id}
                  type="button"
                  className={active ? "market-chip market-chip--selected" : "market-chip"}
                  aria-pressed={active}
                  onClick={() => toggleDay(day.id)}
                  data-testid={`market-editor-day-${day.id}`}
                >
                  <span className="market-chip__label">{t(day.key)}</span>
                </button>
              );
            })}
          </div>
          <div className="market-editor-hours__times">
            <TimePicker
              label={t("mk.ed.hours_from")}
              value={hours.from ?? null}
              onChange={value =>
                set({ always: false, days: hours.days ?? [], from: value, to: hours.to ?? null })
              }
            />
            <TimePicker
              label={t("mk.ed.hours_to")}
              value={hours.to ?? null}
              onChange={value =>
                set({ always: false, days: hours.days ?? [], from: hours.from ?? null, to: value })
              }
            />
          </div>
          {error !== null ? <span className="market-field__error">{error}</span> : null}
        </div>
      ) : null}
    </>
  );
}
