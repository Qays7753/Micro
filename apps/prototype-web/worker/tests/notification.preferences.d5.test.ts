/**
 * د5 (أمر phase3-general — 27/12/2026 — DOC-054): تفضيلات الإشعارات لكل
 * نوع. يثبّت: الأنواع الأربعة تُخزَّن (بلا صف = كل شيء مفعّل)؛ إطفاء السوق
 * يمنع إرسال attemptWebPush للنوع (skipped_preference بلا قراءة اشتراكات)
 * وإعادة التشغيل تعيده؛ طلب إطفاء «التوصيل» من حساب سائق يُرفض خادمياً
 * برسالة؛ إشعار التجربة (G-05) لا يمنعه تفضيل (بلا تصنيف)؛ وحذف الحساب
 * يمسح التفضيلات (معاملة الحذف الواحدة).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiGet, apiPost, rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";
import { attemptWebPush } from "../webPush.ts";

let worker: WorkerInstance;

beforeAll(async () => {
  worker = await startWorker();
});

afterAll(async () => {
  await worker.close();
});

interface PreferencesView {
  preferences: { category: string; pushEnabled: boolean }[];
}

/** د5: زوج مفاتيح VAPID عشوائي في الذاكرة (نمط webPush.vapid نفسه) —
 * الفحص المباشر لـattemptWebPush يحتاج بيئة صالحة، وإلا رجع
 * skipped_not_configured قبل فحص التفضيل أصلاً. */
async function ephemeralVapidEnv(): Promise<{
  PUSH_VAPID_PUBLIC_KEY: string;
  PUSH_VAPID_PRIVATE_KEY: string;
  PUSH_VAPID_SUBJECT: string;
}> {
  const pair = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
    "sign",
    "verify",
  ])) as CryptoKeyPair;
  const jwk = (await crypto.subtle.exportKey("jwk", pair.privateKey)) as JsonWebKey;
  const x = Buffer.from(jwk.x ?? "", "base64url");
  const y = Buffer.from(jwk.y ?? "", "base64url");
  const d = Buffer.from(jwk.d ?? "", "base64url");
  return {
    PUSH_VAPID_PUBLIC_KEY: Buffer.from(new Uint8Array([4, ...x, ...y])).toString("base64url"),
    PUSH_VAPID_PRIVATE_KEY: Buffer.from(new Uint8Array(d)).toString("base64url"),
    PUSH_VAPID_SUBJECT: "https://micro-prototype.pages.dev",
  };
}

async function identityIdOf(email: string): Promise<string> {
  const db = await rawDb(worker);
  const row = await db
    .prepare("SELECT id FROM network_identity WHERE email = ?")
    .bind(email)
    .first<{ id: string }>();
  return String(row?.id ?? "");
}

describe("د5 — تفضيلات الإشعارات", () => {
  it("الأربعة تُخزَّن وبلا صف الكل مفعّل؛ الإطفاء يمنع الإرسال بلا قراءة اشتراكات وإعادة التشغيل تعيده", async () => {
    const owner = await signInAs(worker, { sub: "d5-a", email: "d5-a@example.test" });
    const identityId = await identityIdOf("d5-a@example.test");
    const vapidEnv = await ephemeralVapidEnv();

    /* بلا صف: الأربعة مفعّلة. */
    const initial = (await (
      await apiGet(worker, owner.cookieHeader, "/api/notification-preferences")
    ).json()) as PreferencesView;
    expect(initial.preferences).toHaveLength(4);
    expect(initial.preferences.every(p => p.pushEnabled)).toBe(true);

    /* إطفاء السوق. */
    const off = await apiPost(worker, owner.cookieHeader, "/api/notification-preferences", {
      category: "market",
      pushEnabled: false,
    });
    expect(off.status).toBe(200);
    const afterOff = (await (
      await apiGet(worker, owner.cookieHeader, "/api/notification-preferences")
    ).json()) as PreferencesView;
    expect(afterOff.preferences.find(p => p.category === "market")?.pushEnabled).toBe(false);
    expect(afterOff.preferences.find(p => p.category === "orders")?.pushEnabled).toBe(true);

    /* الفحص قبل قراءة الاشتراكات: النوع المطفأ يُتخطى فوراً (فحص
     * مباشر للدالة ببيئة VAPID صالحة). */
    const db = await rawDb(worker);
    const skipped = await attemptWebPush(db, vapidEnv, identityId, undefined, {}, "market");
    expect(skipped.attempted).toBe(false);
    expect(skipped.status).toBe("skipped_preference");
    /* النوع المفعّل يجتاز الفحص (لا اشتراكات هنا — أقرب خطأ صادق). */
    const allowed = await attemptWebPush(db, vapidEnv, identityId, undefined, {}, "orders");
    expect(allowed.status).not.toBe("skipped_preference");

    /* إعادة التفعيل تعيد الإرسال. */
    const on = await apiPost(worker, owner.cookieHeader, "/api/notification-preferences", {
      category: "market",
      pushEnabled: true,
    });
    expect(on.status).toBe(200);
    const resumed = await attemptWebPush(db, vapidEnv, identityId, undefined, {}, "market");
    expect(resumed.status).not.toBe("skipped_preference");

    /* إشعار التجربة (بلا تصنيف) لا يمنعه تفضيل مهما خُزّن. */
    const trial = await attemptWebPush(db, vapidEnv, identityId, undefined, {}, undefined);
    expect(trial.status).not.toBe("skipped_preference");
  });

  it("إطفاء «التوصيل» من حساب سائق يُرفض خادمياً برسالة، ومن غير سائق يعمل", async () => {
    const driver = await signInAs(worker, { sub: "d5-driver", email: "d5-driver@example.test" });
    const db = await rawDb(worker);
    const driverIdentityId = await identityIdOf("d5-driver@example.test");
    await db
      .prepare(
        "INSERT INTO driver_profile (id, identity_id, work_copy_json, status, driver_no, created_at, updated_at) " +
          "VALUES (?, ?, '{}', 'draft', NULL, 1, 1)",
      )
      .bind("drv_d5", driverIdentityId)
      .run();
    const refuse = await apiPost(worker, driver.cookieHeader, "/api/notification-preferences", {
      category: "delivery",
      pushEnabled: false,
    });
    expect(refuse.status).toBe(403);
    const refuseBody = (await refuse.json()) as { error: { message?: string } };
    expect(String(refuseBody.error.message)).toContain("إشعارات التوصيل أساسية لدور السائق");

    /* غير السائق: التخزين يعمل للأنواع الأربعة. */
    const plain = await signInAs(worker, { sub: "d5-plain", email: "d5-plain@example.test" });
    for (const category of ["orders", "finance", "delivery", "market"]) {
      const saved = await apiPost(worker, plain.cookieHeader, "/api/notification-preferences", {
        category,
        pushEnabled: false,
      });
      expect(saved.status).toBe(200);
    }
    const stored = await db
      .prepare("SELECT COUNT(*)::int AS n FROM notification_preference WHERE identity_id = ?")
      .bind(await identityIdOf("d5-plain@example.test"))
      .first<{ n: number }>();
    expect(Number(stored?.n ?? 0)).toBe(4);
  });

  it("حذف الحساب يمسح تفضيلات إشعاراته (معاملة الحذف الواحدة)", async () => {
    const owner = await signInAs(worker, { sub: "d5-del", email: "d5-del@example.test" });
    await apiPost(worker, owner.cookieHeader, "/api/notification-preferences", {
      category: "market",
      pushEnabled: false,
    });
    const deletion = await apiPost(worker, owner.cookieHeader, "/api/account/delete", {
      confirm: "حذف حسابي",
    });
    expect(deletion.status).toBe(200);
    const db = await rawDb(worker);
    const rows = await db
      .prepare("SELECT COUNT(*)::int AS n FROM notification_preference WHERE identity_id = ?")
      .bind(await identityIdOf("d5-del@example.test"))
      .first<{ n: number }>();
    expect(Number(rows?.n ?? 0)).toBe(0);
  });
});
