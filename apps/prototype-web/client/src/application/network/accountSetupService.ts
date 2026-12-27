/**
 * M-12 + د3 + «الإعداد مرة واحدة» (أمر phase3-general — 27/12/2026):
 * خدمة إعدادات الحساب — الأدوار المحفوظة (تفضيل فقط) والبيانات الأساسية
 * (اسم المشروع واسم صاحبه ورقمه ومدينته ومنطقته) والخطوة المحفوظة.
 * الأقسام تعرضها جاهزة قابلة للتعديل (تعبئة أولية للنماذج القائمة) ولا
 * تفتح إعداداً جديداً لها.
 */
import { apiFetch } from "./apiClient";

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

export interface AccountSetup {
  roles: AccountSetupRoles;
  basics: AccountSetupBasics;
  setupStep: "roles" | "basics" | "done";
  updatedAt: number;
}

/** إعدادات الحساب المحفوظة — null = لم تُحفظ بعد (تُسأل عند أول استعمال). */
export async function fetchAccountSetup(): Promise<AccountSetup | null> {
  const body = await apiFetch<{ setup: AccountSetup | null }>("/api/account-setup");
  return body.setup;
}

/** حفظ جزئي — ما ورد وحده يُحدَّث والباقي كما هو. */
export async function saveAccountSetup(patch: {
  roles?: Partial<AccountSetupRoles>;
  basics?: Partial<AccountSetupBasics>;
  setupStep?: AccountSetup["setupStep"];
}): Promise<AccountSetup | null> {
  const body = await apiFetch<{ setup: AccountSetup | null }>("/api/account-setup", {
    method: "POST",
    body: JSON.stringify(patch),
  });
  return body.setup;
}
