/**
 * M-12 + د3 + «الإعداد مرة واحدة» (أمر phase3-general — 27/12/2026 — DOC-054):
 * بيانات الأدوار والبيانات الأساسية للحساب في جدول إعدادات واحد
 * (account_setup — الترحيل 0047). قراءة وحفظ فقط:
 *
 * - الأدوار اختيار متعدد (يدير مشروعاً، يبيع للمشاريع، يوصّل، يتصفّح) —
 *   تفضيل محفوظ لا يمنح صلاحية ولا ينشئ دوراً أبداً؛ الدور ينشأ عند إكمال
 *   خطوته كما اليوم.
 * - البيانات الأساسية (اسم المشروع، اسم صاحبه، رقمه، مدينته ومنطقته)
 *   تُحفظ مرة وتعرضها الأقسام جاهزة قابلة للتعديل. الرقم المعبأ بلا توثيق
 *   (لا يعتبر موثقاً).
 * - الخطوة (roles → basics → done) تُحفظ — من خرج قبل الإكمال يعود إلى
 *   الخطوة نفسها وبياناته محفوظة.
 * - التحديث جزئي: ما ورد في الجسم وحده يُحدّث، والباقي كما هو (ON CONFLICT
 *   DO UPDATE). الحفظ يُدقَّق سطراً واحداً بلا أي بيانات شخصية في الميتا.
 * - الجدول يُحذف مع حذف الحساب (داخل معاملة الحذف الواحدة) وتظهر بياناته
 *   في تصدير نسخة الحساب (exportManageProject).
 */
import { HttpError, jsonResponse } from "../http.ts";
import { readJsonBody, type RouteContext } from "../router.ts";
import type { AuthenticatedContext } from "../auth/session.ts";
import type { Db } from "../db/db.ts";
import { nowMs } from "../clock.ts";
import { audit } from "../audit.ts";

export interface AccountSetupRoles {
  manageProject: boolean;
  vendor: boolean;
  driver: boolean;
  browser: boolean;
}

export interface AccountSetupBasics {
  projectName: string | null;
  ownerName: string | null;
  ownerPhone: string | null;
  cityName: string | null;
  areaName: string | null;
}

export interface AccountSetupView {
  roles: AccountSetupRoles;
  basics: AccountSetupBasics;
  setupStep: "roles" | "basics" | "done";
  updatedAt: number;
}

const SETUP_STEPS = ["roles", "basics", "done"] as const;

function optionalText(value: unknown, maxLength: number): string | null | undefined {
  if (value === undefined) return undefined; /* الحقل لم يُرسل — لا يُمس */
  if (value === null) return null; /* حذف صريح للقيمة */
  if (typeof value !== "string") {
    throw new HttpError(400, "bad_request", { field: "value", reason: "not_text" });
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) return null;
  if (trimmed.length > maxLength) {
    throw new HttpError(400, "bad_request", { field: "value", reason: "too_long" });
  }
  return trimmed;
}

function optionalFlag(value: unknown): boolean | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "boolean") {
    throw new HttpError(400, "bad_request", { field: "value", reason: "not_boolean" });
  }
  return value;
}

/** الجسم المقبول: كل قسم اختياري، وكل حقل داخله اختياري (تحديث جزئي). */
interface SetupPatch {
  roles?: Partial<AccountSetupRoles>;
  basics?: Partial<AccountSetupBasics>;
  setupStep?: string;
}

function viewOf(row: Record<string, unknown>): AccountSetupView {
  const step = String(row.setup_step);
  return {
    roles: {
      manageProject: Boolean(row.role_manage_project),
      vendor: Boolean(row.role_vendor),
      driver: Boolean(row.role_driver),
      browser: Boolean(row.role_browser),
    },
    basics: {
      projectName: row.project_name === null ? null : String(row.project_name),
      ownerName: row.owner_name === null ? null : String(row.owner_name),
      ownerPhone: row.owner_phone === null || row.owner_phone === "" ? null : String(row.owner_phone),
      cityName: row.city_name === null ? null : String(row.city_name),
      areaName: row.area_name === null ? null : String(row.area_name),
    },
    setupStep: (SETUP_STEPS as readonly string[]).includes(step)
      ? (step as AccountSetupView["setupStep"])
      : "roles",
    updatedAt: Number(row.updated_at),
  };
}

/** GET /api/account-setup — إعدادات الحساب المحفوظة أو null. */
export async function getAccountSetup(db: Db, auth: AuthenticatedContext): Promise<Response> {
  const row = await db
    .prepare("SELECT * FROM account_setup WHERE identity_id = ?")
    .bind(auth.identityId)
    .first<Record<string, unknown>>();
  if (row === null) return jsonResponse({ setup: null });
  return jsonResponse({ setup: viewOf(row) });
}

/** POST /api/account-setup — حفظ جزئي (upsert) مع تحقق الحقول المرسلة حصراً. */
export async function saveAccountSetup(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const body = (await readJsonBody(ctx.request)) as Partial<SetupPatch> & Record<string, unknown>;
  const columns: string[] = [];
  const values: unknown[] = [];

  const roles = body.roles;
  if (roles !== undefined) {
    if (typeof roles !== "object" || roles === null || Array.isArray(roles)) {
      throw new HttpError(400, "bad_request", { field: "roles", reason: "not_object" });
    }
    const source = roles as Record<string, unknown>;
    const pairs: [string, unknown][] = [
      ["role_manage_project", source.manageProject],
      ["role_vendor", source.vendor],
      ["role_driver", source.driver],
      ["role_browser", source.browser],
    ];
    for (const [column, raw] of pairs) {
      const flag = optionalFlag(raw);
      if (flag !== undefined) {
        columns.push(column);
        /* قيمة منطقية حرفياً لا رقم: تمرير 1/0 عبر محول Db يصل false
         * في عمود BOOLEAN — boolean JS يمر صحيحاً (مثبت بالتحقيق). */
        values.push(flag);
      }
    }
  }

  const basics = body.basics;
  if (basics !== undefined) {
    if (typeof basics !== "object" || basics === null || Array.isArray(basics)) {
      throw new HttpError(400, "bad_request", { field: "basics", reason: "not_object" });
    }
    const source = basics as Record<string, unknown>;
    const pairs: [string, unknown, number][] = [
      ["project_name", source.projectName, 80],
      ["owner_name", source.ownerName, 80],
      ["owner_phone", source.ownerPhone, 20],
      ["city_name", source.cityName, 80],
      ["area_name", source.areaName, 80],
    ];
    for (const [column, raw, maxLength] of pairs) {
      const text = optionalText(raw, maxLength);
      if (text !== undefined) {
        columns.push(column);
        values.push(text);
      }
    }
    /* شكل الرقم إن وُرد: أرقام ومسافات و+ فقط (بلا توثيق — تفضيل). */
    if (source.ownerPhone !== undefined && source.ownerPhone !== null) {
      const sent = typeof source.ownerPhone === "string" ? source.ownerPhone.trim() : "";
      if (sent.length > 0 && !/^[0-9+ ]{7,20}$/.test(sent)) {
        throw new HttpError(400, "bad_request", { field: "ownerPhone", reason: "phone_shape" });
      }
    }
  }

  if (body.setupStep !== undefined) {
    if (typeof body.setupStep !== "string" || !(SETUP_STEPS as readonly string[]).includes(body.setupStep)) {
      throw new HttpError(400, "bad_request", { field: "setupStep", reason: "invalid_step" });
    }
    columns.push("setup_step");
    values.push(body.setupStep);
  }

  if (columns.length === 0) {
    throw new HttpError(400, "bad_request", { reason: "empty_patch" });
  }

  const db = ctx.env.DB;
  const now = nowMs();
  const placeholders = ["?", ...columns.map(() => "?")].join(", ");
  const assignments = [
    ...columns.map(column => `${column} = excluded.${column}`),
    "updated_at = excluded.updated_at",
  ].join(", ");
  await db
    .prepare(
      `INSERT INTO account_setup (identity_id, ${columns.join(", ")}, updated_at) VALUES (${placeholders}, ?) ` +
        `ON CONFLICT (identity_id) DO UPDATE SET ${assignments}`,
    )
    .bind(auth.identityId, ...values, now)
    .run();
  await audit(
    db,
    {
      actorIdentityId: auth.identityId,
      action: "account_setup_saved",
      objectType: "network_identity",
      objectId: auth.identityId,
      result: "success",
      meta: { fields: columns.length },
    },
    now,
  );
  const row = await db
    .prepare("SELECT * FROM account_setup WHERE identity_id = ?")
    .bind(auth.identityId)
    .first<Record<string, unknown>>();
  return jsonResponse({ setup: row === null ? null : viewOf(row) });
}
