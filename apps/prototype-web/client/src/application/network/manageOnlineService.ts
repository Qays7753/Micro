/**
 * EX-D23 (M3 — 2026-11-14): خدمة Manage المتصلة — أصغر حد تطبيقي متوافق
 * يصل الأسطح القائمة بحالة Manage المتصلة وقراءاتها الخادمية. كل القراءات
 * تمر بالعامل (حد التصريح) — المتصفح لا يتصل بPostgreSQL أبدًا؛ ولا تكتب
 * هذه الخدمة أي تخزين محلي إطلاقًا (Manage محلي أولًا محفوظ).
 *
 * حالات الصدق: غير موثق (الجلسة)، غير مهيأ (503 manage_not_configured)،
 * القدرة معطلة، غير مربوط — كل واحدة تُعرض كما هي ولا تتحول إلى «نجاح».
 *
 * المرحلة ٦ (M6.5 — قرار المالك ٣/D-8): قراءات السجلات والعائلات ومسار
 * الترحيل القديم (families/records/migrate) أُزيلت مع مخزن manage_record
 * وخادمها؛ الباقي هو حالة الربط والوضع المحروس فقط — السطح المالي الحي هو
 * مانج-في٢ (application/manage).
 */

import { apiFetch, newIdempotencyKey } from "./apiClient";

/** حالة ربط Manage لمساحة واحدة كما يحسبها الخادم (M2). */
export interface ManageWorkspaceOnlineState {
  id: string;
  displayName: string;
  role: string;
  manageEnabled: boolean;
  linkStatus: "none" | "pending" | "linked" | "taken";
}

export interface ManageOnlineState {
  configured: boolean;
  workspaces: ManageWorkspaceOnlineState[];
}

export async function fetchManageOnlineState(signal?: AbortSignal): Promise<ManageOnlineState> {
  return apiFetch<ManageOnlineState>("/api/manage/state", { signal });
}

/** نتيجة بدء الربط: بانتظار التأكيد الثاني داخل هذه الجلسة نفسها. */
export interface ManageLinkStartResult {
  pending: true;
  workspaceId: string;
  nonce: string;
  expiresAt: number;
}

export async function startManageLink(
  proofSecret: string,
  workspaceId?: string,
): Promise<ManageLinkStartResult> {
  return apiFetch<ManageLinkStartResult>(
    "/api/manage/link/start",
    { method: "POST", body: JSON.stringify({ proofSecret, workspaceId }) },
    { idempotencyKey: newIdempotencyKey() },
  );
}

export async function confirmManageLink(nonce: string): Promise<{ linked: boolean; workspaceId: string }> {
  return apiFetch<{ linked: boolean; workspaceId: string }>(
    "/api/manage/link/confirm",
    { method: "POST", body: JSON.stringify({ nonce }) },
    { idempotencyKey: newIdempotencyKey() },
  );
}

export async function unlinkManage(): Promise<{ unlinked: boolean; workspaceId: string }> {
  return apiFetch<{ unlinked: boolean; workspaceId: string }>(
    "/api/manage/link",
    { method: "DELETE" },
    { idempotencyKey: newIdempotencyKey() },
  );
}

/**
 * توليد سر إثبات الملكية داخل Manage (محليًا في الذاكرة فقط — لا يُخزن في
 * أي مخزن محلي ولا يدخل ملف التصدير أبدًا). البروتوكول §2-ب: السر يُولَّد
 * هنا ويعرض للمالك لنسخه، ثم يقدَّم في الجلسة السحابية، ولا يخزن الخادم
 * إلا بصمته (SHA-256) — مطابقة البريد وحدها لا تُقرأ أصلًا في أي خطوة.
 */
export function generateManageProofSecret(): string {
  const bytes = new Uint8Array(32);
  globalThis.crypto?.getRandomValues?.(bytes);
  if (bytes.every(byte => byte === 0) && !globalThis.crypto) {
    // بيئة بلا crypto (لا تحدث في المتصفحات الحديثة) — رفض صادق لا سر ضعيف.
    throw new Error("crypto-unavailable");
  }
  return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
}

/** وضع القطع المحروس (EX-D23 M6): يقرأه المالك المربوط وحده؛ معطل افتراضيًا
 * ولا مسار يبدله — تفعيله قرار مشغل مباشر بعد بوابة المالك النهائية. */
export async function fetchManageMode(
  workspaceId?: string,
  signal?: AbortSignal,
): Promise<{ workspaceId: string; onlineOnly: boolean }> {
  const query = workspaceId === undefined ? "" : `?workspaceId=${encodeURIComponent(workspaceId)}`;
  return apiFetch<{ workspaceId: string; onlineOnly: boolean }>(`/api/manage/mode${query}`, {
    signal,
  });
}
