/**
 * اختبار كتالوج pf.* (إصلاح ما قبل الإطلاق 4.6 — أمر المالك 23/12/2026):
 * يثبت البنية المطابقة لكتالوجات dl وmg وmk نفسها:
 *  - مجموعة مفاتيح keys.ts = مجموعة قيم ar.ts بالضبط (لا ناقص لا زائد).
 *  - كل قيمة غير فارغة والمفاتيح فريدة.
 *  - t(key) ترمي على المجهول (فشل مغلق — لا نص افتراضي ولا سقوط صامت).
 *  - الخريطة الحرفية المثبتة: كل مفتاح يقابل نصه المعروض للمستخدم كما
 *    هو في القسمين (جلسات الأجهزة والسجل الأمني) — أي تغيير واعٍ في
 *    النصوص يمر من هنا ومن اختبارات DOM للقسمين معًا.
 */
import { describe, expect, it } from "vitest";
import { PF_STRINGS_AR, PF_STRING_KEYS, t } from "./index";
import type { ProfileStringKey } from "./keys";

describe("كتالوج pf.* — البنية", () => {
  it("كل قيمة غير فارغة والمفاتيح فريدة", () => {
    const keys = [...PF_STRING_KEYS];
    expect(new Set(keys).size).toBe(keys.length);
    for (const key of keys) {
      expect(PF_STRINGS_AR[key].length).toBeGreaterThan(0);
    }
  });

  it("t() ترمي على المفتاح المجهول (فشل مغلق)", () => {
    expect(() => t("not.a.key" as ProfileStringKey)).toThrow(/Unknown profile string key/);
  });
});

describe("كتالوج pf.* — الخريطة المثبتة", () => {
  it("نصوص الجلسات والأمان كما تُعرض في القسمين", () => {
    expect(t("pf.sessions.title")).toBe("جلسات الأجهزة");
    expect(t("pf.sessions.revoke_current")).toBe("اخرج من هذا الجهاز");
    expect(t("pf.sessions.revoke_other")).toBe("إخراج هذا الجهاز");
    /* أمر دفعة السيرفر 30/12/2026 (س2): زر إخراج الأجهزة الأخرى. */
    expect(t("pf.sessions.signout_others")).toBe("أخرج الأجهزة الأخرى كلها");
    expect(t("pf.security.log_title")).toBe("سجل الأمان");
    expect(t("pf.security.kind.signin")).toBe("دخول");
    expect(t("pf.security.kind.signout")).toBe("خروج");
    expect(t("pf.security.kind.new_device")).toBe("جهاز جديد");
    expect(t("pf.security.kind.deleted")).toBe("حذف الحساب");
  });

  it("نص تنبيه حساب Google حرفيًا كما في أمر المالك (ش4 — 31/12/2026)، بلا وعد بالاستعادة", () => {
    expect(t("pf.google_account_warning")).toBe(
      "مايكرو مرتبط بحساب Google الذي دخلت به. إن فقدت هذا الحساب فلن تستطيع فتح بياناتك. نزّل نسخة من بيانات مشروعك من وقت إلى آخر، واحفظها خارج هذا الهاتف.",
    );
    expect(t("pf.google_account_download_link")).toBe("نزّل نسخة من بيانات مشروعك");
    expect(/يُرجع|استعادة|استعاد/.test(t("pf.google_account_warning"))).toBe(false);
  });
});
