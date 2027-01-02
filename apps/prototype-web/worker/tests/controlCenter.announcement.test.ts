/**
 * مركز التحكم (أمر 2/1/2027) — البند 4: رسالة للمستخدمين على الخادم.
 * نص حتى 200 حرف، وبداية ونهاية اختياريتان (ملي ثانية منذ الحقبة). تصل
 * نشطة فقط داخل نافذتها في رد الجلسة (`switches.announcement`)، وإلا null.
 * القبول: قبل البداية، وخلالها، وبعد النهاية، وبعد تعديل النص.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiGet, signInAs, startWorker, type WorkerInstance } from "./harness.ts";

const ADMIN_EMAIL = "cc-announce-admin@example.test";
let worker: WorkerInstance;
let adminCookie: string;
let userCookie: string;

async function putAdmin(path: string, body: Record<string, unknown>): Promise<Response> {
  return worker.fetch(path, {
    method: "PUT",
    headers: {
      "content-type": "application/json",
      origin: worker.origin,
      "x-micro-api": "1",
      cookie: adminCookie,
    },
    body: JSON.stringify(body),
  });
}

async function announcementOf(): Promise<unknown> {
  const response = await apiGet(worker, userCookie, "/api/auth/session");
  const body = (await response.json()) as { switches: { announcement: unknown } };
  return body.switches.announcement;
}

const DAY = 24 * 60 * 60 * 1000;

beforeAll(async () => {
  worker = await startWorker({ bindings: { BOOTSTRAP_OWNER_EMAIL: ADMIN_EMAIL } });
  adminCookie = (
    await signInAs(worker, { sub: "cc-announce-admin", email: ADMIN_EMAIL, name: "مدير الرسائل" })
  ).cookieHeader;
  userCookie = (
    await signInAs(worker, {
      sub: "cc-announce-user",
      email: "cc-announce-user@example.test",
      name: "مستخدم",
    })
  ).cookieHeader;
});

afterAll(async () => {
  await worker.close();
});

describe("مركز التحكم — البند 4: رسالة للمستخدمين", () => {
  it("بلا نص: لا رسالة في رد الجلسة (الافتراضي)", async () => {
    expect(await announcementOf()).toBeNull();
  });

  it("نص بلا نافذة: يظهر نشطاً لكل من يسأل الجلسة، بنصه كما كُتب", async () => {
    const saved = await putAdmin("/api/admin/settings/announcement.text", {
      value: "  صيانة يوم الجمعة من 9 إلى 11.  ",
      expected: "",
      reason: "إبلاغ المستخدمين بصيانة قادمة",
    });
    expect(saved.status).toBe(200);
    expect(await announcementOf()).toEqual({
      text: "صيانة يوم الجمعة من 9 إلى 11.",
      startAt: null,
      endAt: null,
    });
    /* الزائر يراها أيضاً. */
    const guest = (await (await apiGet(worker, null, "/api/auth/session")).json()) as {
      switches: { announcement: unknown };
    };
    expect(guest.switches.announcement).not.toBeNull();
  });

  it("قبل البداية: لا تظهر؛ خلال النافذة: تظهر؛ بعد النهاية: لا تظهر", async () => {
    const now = Date.now();
    const saved = await putAdmin("/api/admin/settings/announcement.window", {
      value: { startAt: now + DAY, endAt: now + 2 * DAY },
      expected: { startAt: null, endAt: null },
      reason: "جدولة الرسالة",
    });
    expect(saved.status).toBe(200);
    expect(await announcementOf()).toBeNull();

    const during = await putAdmin("/api/admin/settings/announcement.window", {
      value: { startAt: now - DAY, endAt: now + DAY },
      expected: { startAt: now + DAY, endAt: now + 2 * DAY },
      reason: "فتح النافذة الآن",
    });
    expect(during.status).toBe(200);
    expect(await announcementOf()).toMatchObject({ text: "صيانة يوم الجمعة من 9 إلى 11." });

    const after = await putAdmin("/api/admin/settings/announcement.window", {
      value: { startAt: now - 2 * DAY, endAt: now - DAY },
      expected: { startAt: now - DAY, endAt: now + DAY },
      reason: "إغلاق النافذة",
    });
    expect(after.status).toBe(200);
    expect(await announcementOf()).toBeNull();

    /* بداية فقط: تظهر بعد أن تمرّ، ولا نهاية فتبقى. */
    await putAdmin("/api/admin/settings/announcement.window", {
      value: { startAt: now - 1000, endAt: null },
      expected: { startAt: now - 2 * DAY, endAt: now - DAY },
      reason: "بداية فقط",
    });
    expect(await announcementOf()).not.toBeNull();
    await putAdmin("/api/admin/settings/announcement.window", {
      value: { startAt: null, endAt: null },
      expected: { startAt: now - 1000, endAt: null },
      reason: "إزالة النافذة",
    });
  });

  it("الحدود: أكثر من 200 حرف مرفوضة، ونافذة نهايتها قبل بدايتها مرفوضة، ونص ليس نصاً مرفوض", async () => {
    const tooLong = await putAdmin("/api/admin/settings/announcement.text", {
      value: "أ".repeat(201),
      expected: "صيانة يوم الجمعة من 9 إلى 11.",
      reason: "نص طويل",
    });
    expect(tooLong.status).toBe(400);
    const exactlyMax = await putAdmin("/api/admin/settings/announcement.text", {
      value: "أ".repeat(200),
      expected: "صيانة يوم الجمعة من 9 إلى 11.",
      reason: "الحد الأقصى تماماً",
    });
    expect(exactlyMax.status).toBe(200);
    const badWindow = await putAdmin("/api/admin/settings/announcement.window", {
      value: { startAt: 2_000_000_000_000, endAt: 1_000_000_000_000 },
      expected: { startAt: null, endAt: null },
      reason: "نافذة معكوسة",
    });
    expect(badWindow.status).toBe(400);
    const notText = await putAdmin("/api/admin/settings/announcement.text", {
      value: 42,
      expected: "أ".repeat(200),
      reason: "ليس نصاً",
    });
    expect(notText.status).toBe(400);
  });

  it("بعد تعديل النص: الرد يحمل النص الجديد لا القديم", async () => {
    await putAdmin("/api/admin/settings/announcement.text", {
      value: "الرسالة الجديدة بعد التعديل.",
      expected: "أ".repeat(200),
      reason: "تعديل الرسالة",
    });
    expect(await announcementOf()).toMatchObject({ text: "الرسالة الجديدة بعد التعديل." });
    /* حذف النص يوقف الرسالة. */
    await putAdmin("/api/admin/settings/announcement.text", {
      value: "",
      expected: "الرسالة الجديدة بعد التعديل.",
      reason: "حذف الرسالة",
    });
    expect(await announcementOf()).toBeNull();
  });
});
