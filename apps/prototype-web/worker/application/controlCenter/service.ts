/**
 * مركز التحكم (أمر 2/1/2027 — البنود 1 و2): قراءة القائمة بحاليها وتاريخها،
 * والحفظ الواحد الآمن، وقراءة المفاتيح العامة.
 *
 * الحفظ الآمن (مديران يحفظان الإعداد نفسه): الطلب يحمل القيمة التي رآها
 * المدير (expected). الخادم يتحقق منها ثم يكتب بشرط ألا تكون القيمة
 * المخزّنة قد تغيّرت منذ ذلك (ON CONFLICT … WHERE value IS NOT DISTINCT FROM
 * ?) — فإن سبقه أحد إليها لم يُكتب شيء وأُعيد 409 setting_changed مع القيمة
 * الجديدة. والسجل يُكتب في المعاملة نفسها فلا يوجد تغيير بلا سجل.
 *
 * الاسترجاع (البند 2) ليس مساراً خاصاً: «إعادة القيمة السابقة» و«إعادة
 * القيمة الأصلية» حفظان بالقيمة السابقة أو الافتراضية عبر الطريق نفسه،
 * فيمرّان بالفحص والتأكيد والتسجيل نفسه، ولا يُمسح شيء.
 *
 * لا استعلام إضافي على القراءات: قراءة المفاتيح العامة (readControlSwitches)
 * استعلام واحد يُستعمل في رد الجلسة وفي بوابات المسار فقط.
 */
import { withDbTransaction, type Db } from "../../db/db.ts";
import { HttpError } from "../../http.ts";
import { CONTROL_GROUPS, exposedControlSettings, type ControlSetting } from "./registry.ts";
import { parseJson } from "./switches.ts";

/** حد السبب الأدنى الموحّد في شاشات الإدارة (ADMIN_REASON_MIN). */
const REASON_MIN = 3;

export interface SettingHistoryEntry {
  /** القيمة بعد التغيير. */
  value: unknown;
  /** القيمة قبل التغيير — بها تُعرف «القيمة السابقة» بدقة. */
  before: unknown;
  actorName: string | null;
  at: number;
  reason: string | null;
}

export interface ControlSettingView {
  key: string;
  field: string | null;
  group: string;
  name: string;
  description: string;
  type: string;
  default: unknown;
  value: unknown;
  unit: string | null;
  min: number | null;
  max: number | null;
  maxLength: number | null;
  options: Array<{ value: string; label: string }> | null;
  confirmText: string | null;
  /** القيم التي تطلب التأكيد الثاني (تُحسب من القائمة، فلا قاعدة في العميل). */
  confirmValues: string[];
  labels: { true: string; false: string } | null;
  history: SettingHistoryEntry[];
}

export interface ControlCenterView {
  groups: Array<{ id: string; name: string }>;
  settings: ControlSettingView[];
}

/** آخر تغييرات تُعرض تحت الإعداد. */
const HISTORY_PER_SETTING = 5;
const HISTORY_PAGE_ROWS = 400;
/** حد أقصى لطول السبب (كما في المسار القديم). */
export const REASON_MAX = 500;

/** الصف المخزّن للإعداد: النص الخام (للمقارنة عند الكتابة) والقيمة المفهومة. */
interface StoredRow {
  exists: boolean;
  rawText: unknown;
  value: unknown;
}

async function readStoredRows(
  db: Db,
  settings: readonly ControlSetting[],
): Promise<Map<ControlSetting, StoredRow>> {
  const networkKeys = [
    ...new Set(settings.filter(s => (s.store ?? "network") === "network").map(s => s.key)),
  ];
  const mkKeys = [...new Set(settings.filter(s => s.store === "mk").map(s => s.key))];
  const networkRows = new Map<string, string>();
  const mkRows = new Map<string, unknown>();
  if (networkKeys.length > 0) {
    const rows = await db
      .prepare(
        `SELECT key, value_json FROM network_settings WHERE key IN (${networkKeys.map(() => "?").join(", ")})`,
      )
      .bind(...networkKeys)
      .all<{ key: string; value_json: string }>();
    for (const row of rows.results) networkRows.set(row.key, row.value_json);
  }
  if (mkKeys.length > 0) {
    const rows = await db
      .prepare(`SELECT key, value FROM mk_settings WHERE key IN (${mkKeys.map(() => "?").join(", ")})`)
      .bind(...mkKeys)
      .all<{ key: string; value: unknown }>();
    for (const row of rows.results) mkRows.set(row.key, row.value);
  }
  const out = new Map<ControlSetting, StoredRow>();
  for (const setting of settings) {
    if ((setting.store ?? "network") === "network") {
      const text = networkRows.get(setting.key);
      out.set(
        setting,
        text === undefined
          ? { exists: false, rawText: null, value: undefined }
          : { exists: true, rawText: text, value: parseJson(text) },
      );
    } else {
      const value = mkRows.get(setting.key);
      out.set(
        setting,
        value === undefined
          ? { exists: false, rawText: null, value: undefined }
          : { exists: true, rawText: value, value },
      );
    }
  }
  return out;
}

/** قيمة الإعداد كما يراها المدير: من الصف المخزّن، أو الافتراضية إن لم يوجد. */
export function settingValueOf(setting: ControlSetting, stored: StoredRow): unknown {
  return stored.exists ? setting.read(stored.value) : setting.default;
}

async function readHistory(
  db: Db,
  settings: readonly ControlSetting[],
): Promise<Map<ControlSetting, SettingHistoryEntry[]>> {
  const keys = [...new Set(settings.map(setting => setting.key))];
  const rows = await db
    .prepare(
      "SELECT e.object_id, e.meta_json, e.created_at, i.display_name, i.deleted_at " +
        "FROM network_audit_event e " +
        "LEFT JOIN network_identity i ON i.id = e.actor_identity_id " +
        `WHERE e.action = 'admin_setting_update' AND e.object_type = 'network_settings' ` +
        `AND e.object_id IN (${keys.map(() => "?").join(", ")}) ` +
        "ORDER BY e.created_at DESC, e.id DESC LIMIT " +
        HISTORY_PAGE_ROWS,
    )
    .bind(...keys)
    .all<{
      object_id: string;
      meta_json: string | null;
      created_at: number;
      display_name: string | null;
      deleted_at: Date | string | null;
    }>();
  const bySetting = new Map<ControlSetting, SettingHistoryEntry[]>();
  for (const row of rows.results) {
    const meta = parseJson(row.meta_json) as
      | {
          key?: unknown;
          field?: unknown;
          before?: unknown;
          after?: unknown;
          reason?: unknown;
        }
      | undefined;
    if (meta === undefined || typeof meta !== "object") continue;
    const field = typeof meta.field === "string" ? meta.field : undefined;
    const setting = settings.find(candidate => candidate.key === row.object_id && candidate.field === field);
    if (setting === undefined) continue;
    const list = bySetting.get(setting) ?? [];
    if (list.length >= HISTORY_PER_SETTING) continue;
    /* قناع «حساب محذوف» (SYS-28) للفاعل المحذوف — لا اسم ولا بريد. */
    const deleted = row.deleted_at !== null && row.deleted_at !== undefined;
    list.push({
      value: meta.after,
      before: meta.before,
      actorName: deleted ? "حساب محذوف" : row.display_name,
      at: Number(row.created_at),
      reason: typeof meta.reason === "string" ? meta.reason : null,
    });
    bySetting.set(setting, list);
  }
  return bySetting;
}

function viewOf(setting: ControlSetting, value: unknown, history: SettingHistoryEntry[]): ControlSettingView {
  return {
    key: setting.key,
    field: setting.field ?? null,
    group: setting.group,
    name: setting.name,
    description: setting.description,
    type: setting.type,
    default: setting.default,
    value,
    unit: setting.unit ?? null,
    min: setting.min ?? null,
    max: setting.max ?? null,
    maxLength: setting.maxLength ?? null,
    options: setting.options ? setting.options.map(option => ({ ...option })) : null,
    confirmText: setting.confirmText ?? null,
    confirmValues:
      setting.type === "enum"
        ? (setting.options ?? [])
            .filter(option => setting.confirmWhen?.(option.value) === true)
            .map(option => option.value)
        : [],
    labels: setting.labels ?? null,
    history,
  };
}

/** القائمة كاملة: المجموعات والقيم الحالية وآخر التغييرات — استعلامات ثلاثة لا أكثر. */
export async function readControlCenter(
  db: Db,
  settings: readonly ControlSetting[],
): Promise<ControlCenterView> {
  const shown = exposedControlSettings(settings);
  const [stored, history] = await Promise.all([readStoredRows(db, shown), readHistory(db, shown)]);
  return {
    groups: CONTROL_GROUPS.map(group => ({ ...group })),
    settings: shown.map(setting =>
      viewOf(setting, settingValueOf(setting, stored.get(setting)!), history.get(setting) ?? []),
    ),
  };
}

/** إعداد واحد بقيمته الحالية (GET /api/admin/settings/:key — كما كان اليوم). */
export async function readControlSettingValue(
  db: Db,
  setting: ControlSetting,
): Promise<{ key: string; value: unknown }> {
  const stored = await readStoredRows(db, [setting]);
  return { key: setting.key, value: settingValueOf(setting, stored.get(setting)!) };
}

export interface SaveControlSettingInput {
  value?: unknown;
  expected?: unknown;
  reason?: unknown;
  confirm?: unknown;
}

export interface ControlSettingSaveResult {
  before: unknown;
  after: unknown;
}

/**
 * الحفظ الواحد: التحقق من القيمة، فالسبب، فالتأكيد الثاني عند الحاجة، فأن
 * القيمة التي رآها المدير ما زالت هي الحالية، فالكتابة والسجل في معاملة.
 */
export async function saveControlSetting(
  db: Db,
  setting: ControlSetting,
  input: SaveControlSettingInput,
  actor: { identityId: string },
  now: number,
): Promise<ControlSettingSaveResult> {
  const value = setting.validate(input.value);
  if (value === null) {
    throw new HttpError(400, "bad_request", {
      field: setting.field === undefined ? "value" : `value.${setting.field}`,
      reason: "invalid_value",
    });
  }
  const reason = typeof input.reason === "string" ? input.reason.trim().slice(0, REASON_MAX) : "";
  if (reason.length < REASON_MIN) throw new HttpError(400, "bad_request", { field: "reason" });
  if (!("expected" in input)) {
    throw new HttpError(400, "bad_request", { field: "expected", reason: "expected_required" });
  }
  /* التأكيد الثاني: حين تقتضي القيمة الجديدة ذلك يجب أن يحمل الطلب confirm=true.
   * يُفحص على القيمة كما أُرسلت: الشكل القديم (true للتوصيل) يبقى كما كان
   * اليوم بلا تأكيد، والشكل الجديد ("everyone") هو الذي يطلبه. */
  if (setting.confirmWhen?.(input.value) === true && input.confirm !== true) {
    throw new HttpError(400, "bad_request", {
      field: "confirm",
      reason: "confirmation_required",
      message: setting.confirmText,
    });
  }

  const stored = (await readStoredRows(db, [setting])).get(setting)!;
  const before = settingValueOf(setting, stored);
  if (!sameJson(before, input.expected)) {
    throw new HttpError(409, "conflict", { reason: "setting_changed", currentValue: before });
  }
  const storedValue = setting.write(value, stored.value);
  const meta = {
    key: setting.key,
    ...(setting.field === undefined ? {} : { field: setting.field }),
    before,
    after: value,
    reason,
  };
  await withDbTransaction(db, async tx => {
    let writeStatement;
    if ((setting.store ?? "network") === "network") {
      writeStatement = tx
        .prepare(
          "INSERT INTO network_settings (key, value_json, updated_at, updated_by) VALUES (?, ?, ?, ?) " +
            "ON CONFLICT (key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at, " +
            "updated_by = excluded.updated_by WHERE network_settings.value_json IS NOT DISTINCT FROM ?",
        )
        .bind(
          setting.key,
          JSON.stringify(storedValue),
          now,
          actor.identityId,
          stored.exists ? String(stored.rawText) : null,
        );
    } else {
      writeStatement = tx
        .prepare(
          "INSERT INTO mk_settings (key, value) VALUES (?, ?) " +
            "ON CONFLICT (key) DO UPDATE SET value = excluded.value WHERE mk_settings.value IS NOT DISTINCT FROM ?",
        )
        .bind(setting.key, storedValue, stored.exists ? stored.rawText : null);
    }
    const written = await writeStatement.run();
    if (Number(written.meta.changes ?? 0) !== 1) {
      /* سبق أحدٌ إلى الإعداد بعد أن رآه المدير: لا كتابة، والرمي يمنع سطر السجل. */
      throw new HttpError(409, "conflict", { reason: "setting_changed" });
    }
    await tx
      .prepare(
        "INSERT INTO network_audit_event (actor_identity_id, action, object_type, object_id, result, created_at, meta_json) " +
          "VALUES (?, 'admin_setting_update', 'network_settings', ?, 'success', ?, ?)",
      )
      .bind(actor.identityId, setting.key, now, JSON.stringify(meta))
      .run();
  });
  return { before, after: value };
}

function sameJson(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
