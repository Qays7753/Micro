/**
 * بطاقة إعداد واحد في مركز التحكم (البند 1): الاسم والشرح والقيمة الحالية
 * وحقل القيمة الجديدة، ثم آخر التغييرات (القيمة والشخص والوقت والسبب) مع
 * «إعادة القيمة السابقة» و«إعادة القيمة الأصلية» (البند 2). يحدد نوع
 * الإعداد — القادم من القائمة الواحدة في الخادم — حقل الإدخال، فلا شاشة
 * لكل إعداد. كل فعل (حفظ أو استرجاع) يفتح ورقة التأكيد نفسها.
 */
import { Button } from "@/components/primitives";
import { formatLocalDateTime } from "@/presentation/formatters";
import { controlValueText, type ControlSettingView } from "@/application/admin";
import { draftValue, sameJson, type Draft } from "./controlSettingDraft";

export function ControlSettingCard({
  setting,
  draft,
  onDraftChange,
  onRequestChange,
}: {
  setting: ControlSettingView;
  draft: Draft;
  onDraftChange: (draft: Draft) => void;
  /** فتح ورقة التأكيد لهذه القيمة: حفظ، أو إعادة القيمة السابقة أو الأصلية. */
  onRequestChange: (value: unknown) => void;
}) {
  const candidate = draftValue(setting, draft);
  const current = setting.value;
  const valueField = (field: "value" | "start" | "end", value: string): void =>
    onDraftChange({ ...draft, [field]: value } as Draft);
  return (
    <article
      className="admin-control-setting"
      data-testid="admin-control-setting"
      data-key={setting.key}
      data-field={setting.field ?? ""}
    >
      <h3>{setting.name}</h3>
      <p className="micro-admin-note">{setting.description}</p>
      <p className="admin-control-current">
        القيمة الحالية: <b data-testid="admin-control-value">{controlValueText(setting, current)}</b>
      </p>
      <label className="micro-field">
        <span className="micro-field-label">القيمة الجديدة</span>
        {setting.type === "boolean" || setting.type === "enum" ? (
          <select
            data-testid="admin-control-input"
            value={(draft as { value: string }).value}
            onChange={event => valueField("value", event.target.value)}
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
              onChange={event => valueField("value", event.target.value)}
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
            onChange={event => valueField("value", event.target.value)}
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
                onChange={event => valueField("start", event.target.value)}
              />
            </span>
            <span className="micro-field">
              <span className="micro-field-label">إلى (بتوقيت عمّان)</span>
              <input
                type="datetime-local"
                data-testid="admin-control-window-end"
                value={(draft as { end: string }).end}
                onChange={event => valueField("end", event.target.value)}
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
          onClick={() => candidate.value !== null && onRequestChange(candidate.value)}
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
                {controlValueText(setting, entry.value)} · {entry.actorName ?? "مدير"} ·{" "}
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
            disabled={setting.history.length === 0 || sameJson(setting.history[0]?.before, current)}
            onClick={() => {
              /* القيمة السابقة = القيمة التي كان عليها الإعداد قبل آخر تغيير. */
              const previous = setting.history[0]?.before;
              if (previous !== undefined && !sameJson(previous, current)) onRequestChange(previous);
            }}
          >
            إعادة القيمة السابقة
          </Button>
          <Button
            action="secondary"
            data-testid="admin-control-default"
            disabled={sameJson(current, setting.default)}
            onClick={() => onRequestChange(setting.default)}
          >
            إعادة القيمة الأصلية
          </Button>
        </div>
      </div>
    </article>
  );
}
