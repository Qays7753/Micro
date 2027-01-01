/**
 * أمر خادم المساعد الذكي (31/12/2026) — ذ8: خدمة صفحة إدارة «المساعد الذكي»
 * /admin/ask — قراءة واحدة (الإعدادات والحالة الصادقة والاستهلاك وأسئلة
 * التحسين)، وحفظ الإعدادات بالفروق الفعلية وبسبب، وتعليم «تمت المعالجة».
 * واجهة النقاط الخادمية الثلاث GET/PUT /api/admin/ask وPOST
 * /api/admin/ask/improvements/:id/handled (الإدارة وحدها خادمياً).
 */
import { apiFetch } from "@/application/network";

/** حالة المفتاح كما هي في الحقيقة: مطفأ، أو مشغَّل بلا ربط ذكاء فلا يعمل،
 * أو يعمل، أو غير متاح (الترحيل غير مطبَّق). */
export type AdminAskState = "off" | "no_binding" | "on" | "unavailable";

export interface AdminAskSettings {
  assistantEnabled: boolean;
  voiceEnabled: boolean;
  modelUnderstand: string;
  modelExplain: string;
  modelFallback: string;
  modelVoice: string;
  dailyNeuronsCap: number;
  userDailyAdvice: number;
  userDailyUnderstand: number;
  userDailyVoice: number;
  updatedAt: number;
  updatedBy: string | null;
}

export interface AdminAskUsageDay {
  day: string;
  requests: number;
  neurons: number;
}

export interface AdminAskUsage {
  days: number;
  /** نداءات النموذج: سطور السجل بلا سطور الرفض (سطر الرفض إضافي بجانب ندائه). */
  requests: number;
  /** النداءات التي مرّ جوابها الفحص (ok ناقص أجوبة الرفض). */
  ok: number;
  /** أجوبة رفضها الفحص (كل محاولة رفض سطر). */
  rejected: number;
  /** نداءات فشلت عند المزوّد أو انقطعت. */
  failed: number;
  neurons: number;
  /** عدد كل نتيجة: ok، أو rejected:<رمز الفحص>، أو سبب فشل المزوّد. */
  outcomes: Record<string, number>;
  /** النداءات حسب المهمة (بلا سطور الرفض). */
  tasks: Record<string, number>;
  today: { cap: number; used: number; reserved: number };
  series: AdminAskUsageDay[];
}

export interface AdminAskImprovement {
  id: string;
  text: string;
  createdAt: number;
  handledAt: number | null;
}

export interface AdminAskOverview {
  settings: AdminAskSettings;
  state: { assistant: AdminAskState; voice: AdminAskState };
  aiBound: boolean;
  migrationApplied: boolean;
  models: string[];
  voiceModels: string[];
  usage: AdminAskUsage;
  improvements: AdminAskImprovement[];
}

export interface AdminAskUpdateResponse {
  ok: true;
  settings: AdminAskSettings;
  state: { assistant: AdminAskState; voice: AdminAskState };
  /** المفاتيح التي تغيّرت فعلاً. */
  changes: string[];
}

export interface AdminAskImprovementHandledResponse {
  ok: true;
  handledAt: number | null;
}

/** الحقول التي يجوز للمدير تغييرها (بلا وقت التعديل ولا معدّله). */
export type AdminAskSettingsPatch = Omit<AdminAskSettings, "updatedAt" | "updatedBy">;

/** قراءة الصفحة كلها من نقطة واحدة. */
export async function fetchAdminAskOverview(signal?: AbortSignal): Promise<AdminAskOverview> {
  return apiFetch<AdminAskOverview>("/api/admin/ask", { signal });
}

/** حفظ الإعدادات: ترسل الحقول المتغيرة فقط، مع سبب إلزامي (3 أحرف على الأقل). */
export async function updateAdminAskSettings(
  settings: Partial<AdminAskSettingsPatch>,
  reason: string,
): Promise<AdminAskUpdateResponse> {
  return apiFetch<AdminAskUpdateResponse>("/api/admin/ask", {
    method: "PUT",
    body: JSON.stringify({ settings, reason }),
  });
}

/** تعليم سؤال تحسين «تمت المعالجة» أو التراجع عنه. */
export async function setAdminAskImprovementHandled(
  id: string,
  handled: boolean,
): Promise<AdminAskImprovementHandledResponse> {
  return apiFetch<AdminAskImprovementHandledResponse>(
    `/api/admin/ask/improvements/${encodeURIComponent(id)}/handled`,
    { method: "POST", body: JSON.stringify({ handled }) },
  );
}
