/**
 * المفاتيح العامة لمركز التحكم (أمر 2/1/2027 — البند 3 وما بعده): قراءة
 * واحدة لكل مفتاح يقرؤه الكود العام — بوابة المسار، الجلسة، السوق، التوصيل،
 * الدخول — منفصلة عن خدمة صفحة الإدارة (service.ts) لأن هذا الملف يُستدعى
 * في كل كتابة وفي كل جلسة، وذاك في صفحة الإدارة وحدها.
 */
import type { Db } from "../../db/db.ts";
import { deliveryModeOf, readTesterEmails } from "../delivery/settings.ts";
import {
  ASK_CLOSED_MESSAGE_DEFAULT,
  CONTROL_SWITCH_KEYS,
  DELIVERY_CLOSED_MESSAGE_DEFAULT,
  MAINTENANCE_MESSAGE_DEFAULT,
  MARKET_CLOSED_MESSAGE_DEFAULT,
  SIGNUP_CLOSED_MESSAGE_DEFAULT,
} from "./registry.ts";

/** JSON مخزّن كنص؛ القيمة غير المفهومة تعود undefined (لا رمي). */
export function parseJson(raw: unknown): unknown {
  if (typeof raw !== "string") return undefined;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return undefined;
  }
}

/* ── المفاتيح العامة (البند 3 وما بعده) ─────────────────────────────────── */

export interface ControlSwitches {
  market: { enabled: boolean; message: string };
  delivery: {
    mode: "closed" | "testers" | "everyone";
    /** هل يرى التوصيل هذا الحساب تحديداً (للمختبرين فقط: إن كان منهم). */
    enabled: boolean;
    message: string;
  };
  ask: { enabled: boolean; message: string };
  signup: { enabled: boolean; message: string };
  maintenance: { enabled: boolean; message: string };
  announcement: { text: string; startAt: number | null; endAt: number | null } | null;
}

/**
 * استعلام واحد لكل المفاتيح العامة. النتيجة الآمنة المكتوبة عند فشل قراءة
 * أي مفتاح (صف غائب أو قيمة تالفة): القيمة الافتراضية = سلوك اليوم (السوق
 * مفتوح، التوصيل للمختبرين، اسأل مايكرو يعمل، التسجيل مفتوح، لا صيانة، لا
 * رسالة) — فلا يُقفل المالك ولا مستخدموه خارج التطبيق بخطأ قراءة.
 */
export async function readControlSwitches(
  db: Db,
  now: number,
  /** بريد الحساب الحالي لحساب وصول المختبرين؛ null للزائر وبوابات المسار. */
  email: string | null = null,
): Promise<ControlSwitches> {
  const keys = [...CONTROL_SWITCH_KEYS, "delivery_v2_testers"];
  const settings = new Map(keys.map(key => [key, undefined]) as Array<[string, unknown]>);
  const rows = await db
    .prepare(`SELECT key, value_json FROM network_settings WHERE key IN (${keys.map(() => "?").join(", ")})`)
    .bind(...keys)
    .all<{ key: string; value_json: string }>();
  for (const row of rows.results) {
    if (!settings.has(row.key)) continue;
    const parsed = parseJson(row.value_json);
    if (parsed === undefined) {
      console.error(`control switch unreadable key=${row.key}`);
      continue;
    }
    settings.set(row.key, parsed);
  }
  const message = (key: string, fallback: string): string => {
    const raw = settings.get(key);
    return typeof raw === "string" && raw.trim().length > 0 ? raw : fallback;
  };
  const flag = (key: string, fallback: boolean): boolean => {
    const raw = settings.get(key);
    return typeof raw === "boolean" ? raw : fallback;
  };
  const rawAnnouncement = settings.get("announcement.text");
  const announcementText = typeof rawAnnouncement === "string" ? rawAnnouncement.trim().slice(0, 200) : "";
  const rawWindow = settings.get("announcement.window") as { startAt?: unknown; endAt?: unknown } | undefined;
  const startAt = typeof rawWindow?.startAt === "number" ? rawWindow.startAt : null;
  const endAt = typeof rawWindow?.endAt === "number" ? rawWindow.endAt : null;
  const active =
    announcementText.length > 0 && (startAt === null || startAt <= now) && (endAt === null || endAt > now);
  const deliveryMode = deliveryModeOf(settings.get("delivery_v2"));
  const testers = readTesterEmails(settings.get("delivery_v2_testers"));
  return {
    market: {
      enabled:
        (settings.get("market.enabled") as { market_enabled?: unknown } | undefined)?.market_enabled !==
        false,
      message: message("market.closed_message", MARKET_CLOSED_MESSAGE_DEFAULT),
    },
    delivery: {
      mode: deliveryMode,
      /* الجلسة تحمل بريد الهوية الحالي، فمطابقته للقائمة يعادل فحص الهوية في deliveryV2Access. */
      enabled:
        deliveryMode === "everyone" ||
        (deliveryMode === "testers" && email !== null && testers.includes(email.trim().toLowerCase())),
      message: message("delivery.closed_message", DELIVERY_CLOSED_MESSAGE_DEFAULT),
    },
    ask: {
      enabled: flag("ask.enabled", true),
      message: message("ask.closed_message", ASK_CLOSED_MESSAGE_DEFAULT),
    },
    signup: {
      enabled: flag("signup.enabled", true),
      message: message("signup.closed_message", SIGNUP_CLOSED_MESSAGE_DEFAULT),
    },
    maintenance: {
      enabled: flag("maintenance.enabled", false),
      message: message("maintenance.message", MAINTENANCE_MESSAGE_DEFAULT),
    },
    announcement: active ? { text: announcementText, startAt, endAt } : null,
  };
}
