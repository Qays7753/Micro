/**
 * Post-Group 6 continuous completion (WS-251/DOC-041 — owner order 7593b9c4
 * §4 G02): خدمة لوحة المشرف — Q129 وحده.
 *
 * لوحة الإدارة — الخطوة 4 (أ.13): لوحة /admin استُبدلت بـ«بانتظارك»؛
 * بقيت من هذه الخدمة قراءة الإعداد الإداري وتحديثه (شاشة الإعدادات
 * داخل الإطار — أ.8/أ.14.4). الطوابير في القراءة الموحدة
 * (adminAwaitingService)، والبحث وصفحة الشخص في الخطوة 5 (أ.6).
 *
 * وحدة منفصلة في الكود (بيت application/admin) كي يسهل فصلها لاحقًا كما
 * يفرض القرار؛ كل مسار محمي خادميًا (admin فقط) ولا يقرأ أو يكتب أي سجل
 * مالي في Manage إطلاقًا — أقل امتياز.
 */

import { apiFetch } from "@/application/network";

/** قراءة إعداد إداري مسموح (قائمة المختبِرين مثلًا) — المشرف فقط. */
export async function fetchAdminSetting(key: string): Promise<unknown> {
  const body = await apiFetch<{ key: string; value: unknown }>(
    `/api/admin/settings/${encodeURIComponent(key)}`,
  );
  return body.value;
}

/** تحديث إعداد إداري مسموح — المشرف فقط، والتحقق خادمي.
 * أ.14.4 (الخطوة 3): السبب إلزامي (3 أحرف على الأقل بعد التقليم).
 * مركز التحكم (أمر 2/1/2027 — البند 1): الطلب يحمل `expected` — القيمة
 * التي رآها المدير حين فتح الإعداد — فيرفض الخادم الحفظ إن سبقه أحد إليها. */
export async function updateAdminSetting(
  key: string,
  value: unknown,
  reason: string,
  expected: unknown,
): Promise<unknown> {
  const body = await apiFetch<{ key: string; value: unknown }>(
    `/api/admin/settings/${encodeURIComponent(key)}`,
    { method: "PUT", body: JSON.stringify({ value, reason, expected: expected ?? null }) },
  );
  return body.value;
}
