/**
 * أمر ما قبل الإطلاق 5.2 (SYS-31/02/39) — اختبار معالج عامل الدفعات
 * (client/public/sw-push.js): يُقيَّم الملف كما هو على كائن self وهمي ثم
 * تُطلق الأحداث عليه — push يعرض الإشعار بنص الحمولة الصحيح (وبلا حمولة
 * النص العام «لديك جديد في Micro» يفتح /notifications — ش5 مركز
 * الإشعارات الواحد)، و
 * notificationclick يفتح/يركز النافذة على الرابط. لا كاش ولا بيانات
 * مالية في الملف — يثبت الاختبار أنه لا يلمس واجهات التخزين أصلًا.
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

type PushEvent = {
  data: { json: () => unknown } | null;
  waitUntil: (p: Promise<unknown>) => void;
};

interface FakeSelf {
  listeners: Map<string, (event: unknown) => void>;
  shown: Array<{ title: string; options: { body?: string; tag?: string; data: { url: string } } }>;
  opened: string[];
  focused: boolean;
  usedStorage: string[];
}

function loadHandler(): FakeSelf {
  const source = fs.readFileSync(path.join(import.meta.dirname, "..", "..", "public", "sw-push.js"), "utf8");
  const fake: FakeSelf = {
    listeners: new Map(),
    shown: [],
    opened: [],
    focused: false,
    usedStorage: [],
  };
  const fakeSelf = {
    addEventListener: (type: string, fn: (event: unknown) => void) => {
      fake.listeners.set(type, fn);
    },
    registration: {
      showNotification: (title: string, options: FakeSelf["shown"][number]["options"]) => {
        fake.shown.push({ title, options });
        return Promise.resolve();
      },
    },
    clients: {
      matchAll: () =>
        Promise.resolve([
          {
            url: "https://micro.test/notifications",
            focus: () => {
              fake.focused = true;
              return Promise.resolve();
            },
          },
        ]),
      openWindow: (url: string) => {
        fake.opened.push(url);
        return Promise.resolve();
      },
    },
    caches: new Proxy(
      {},
      {
        get: (_t, prop) => {
          fake.usedStorage.push(`caches.${String(prop)}`);
          return () => undefined;
        },
      },
    ),
    localStorage: new Proxy(
      {},
      {
        get: (_t, prop) => {
          fake.usedStorage.push(`localStorage.${String(prop)}`);
          return () => undefined;
        },
      },
    ),
  };
  new Function("self", source)(fakeSelf);
  return fake;
}

function firePush(fake: FakeSelf, data: PushEvent["data"]): Promise<unknown>[] {
  const pending: Promise<unknown>[] = [];
  const event: PushEvent = { data, waitUntil: p => pending.push(p) };
  fake.listeners.get("push")!(event);
  return pending;
}

function fireClick(fake: FakeSelf, url: string | undefined): Promise<unknown>[] {
  const pending: Promise<unknown>[] = [];
  fake.listeners.get("notificationclick")!({
    notification: { close: () => undefined, data: url === undefined ? null : { url } },
    waitUntil: (p: Promise<unknown>) => pending.push(p),
  });
  return pending;
}

describe("أمر ما قبل الإطلاق 5.2 — معالج عامل الدفعات sw-push.js", () => {
  it("push بحمولة: العنوان والجسم والوسم والرابط من الحمولة", async () => {
    const fake = loadHandler();
    const pending = firePush(fake, {
      json: () => ({ title: "تنبيه جديد", body: "لديك تحديث", url: "/market", tag: "micro" }),
    });
    await Promise.all(pending);
    expect(fake.shown).toHaveLength(1);
    expect(fake.shown[0]!.title).toBe("تنبيه جديد");
    expect(fake.shown[0]!.options.body).toBe("لديك تحديث");
    expect(fake.shown[0]!.options.tag).toBe("micro");
    expect(fake.shown[0]!.options.data.url).toBe("/market");
  });

  it("push بلا حمولة: النص العام «لديك جديد في Micro» و/‏notifications", async () => {
    const fake = loadHandler();
    await Promise.all(firePush(fake, null));
    expect(fake.shown).toHaveLength(1);
    expect(fake.shown[0]!.title).toBe("لديك جديد في Micro");
    /* ش5 (أمر مركز إشعارات واحد 29/12/2026): الرابط الاحتياطي صار
     * المركز الواحد /notifications بدل /v2/notifications القديم. */
    expect(fake.shown[0]!.options.data.url).toBe("/notifications");
  });

  it("push بحمولة غير صالحة (JSON يرمي) أو رابط غير نسبي: النص العام والرابط العام", async () => {
    const fake = loadHandler();
    await Promise.all(
      firePush(fake, {
        json: () => {
          throw new Error("bad");
        },
      }),
    );
    expect(fake.shown[0]!.title).toBe("لديك جديد في Micro");

    const fake2 = loadHandler();
    await Promise.all(
      firePush(fake2, {
        json: () => ({ title: "عنوان", body: "جسم", url: "https://evil.test/x", tag: "t" }),
      }),
    );
    expect(fake2.shown[0]!.title).toBe("عنوان");
    /* ش5: الرابط غير النسبي يردّ إلى الرابط العام للمركز الواحد. */
    expect(fake2.shown[0]!.options.data.url).toBe("/notifications");
  });

  it("notificationclick: نافذة قائمة على الرابط تُركَّز ولا تُفتح جديدة", async () => {
    const fake = loadHandler();
    const pending = fireClick(fake, "/notifications");
    await Promise.all(pending);
    expect(fake.focused).toBe(true);
    expect(fake.opened).toHaveLength(0);
  });

  it("notificationclick بلا نافذة مطابقة: يفتح نافذة على الرابط", async () => {
    const fake = loadHandler();
    /* نافذة الوهمية الوحيدة على /notifications — نطلب رابطًا آخر فلا تطابق. */
    const pending = fireClick(fake, "/market");
    await Promise.all(pending);
    expect(fake.opened).toEqual(["/market"]);
    expect(fake.focused).toBe(false);
  });

  it("لا كاش ولا تخزين في الملف (لا بيانات مالية ولا حالة محلية)", () => {
    const fake = loadHandler();
    expect(fake.usedStorage).toEqual([]);
  });
});
