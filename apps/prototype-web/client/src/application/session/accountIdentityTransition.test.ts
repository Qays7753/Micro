/** @vitest-environment jsdom */
/**
 * المرحلة 1 (خ3 — أمر المالك 25/12/2026): اختبارات انتقال الحساب عند الدخول
 * بعد انتهاء جلسة كتابة — الحالتان في القبول:
 *  (1) دخل بحساب آخر فيُمسح ما قبله أولاً (على قواعد خ2: نسخ بيانات الحساب
 *      المحفوظة على الخادم وحدها) — والانتهاء وحده قبلها لا يمسح شيئاً
 *      (ما كُتب يبقى)؛
 *  (2) دخل بالحساب نفسه فيكمل ولا يُحفظ شيء تلقائياً.
 * ومعهما: الخروج الناجح ينسى العلامة (لا بريد بعد الخروج)، وأول دخول على
 * هاتف بلا علامة لا يمسح على جهل.
 */
import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { countUnsentDeliverySteps } from "@/application/session/accountSignoutClearance";
import {
  forgetLastSignedInAccount,
  observeSessionForAccountTransition,
} from "@/application/session/accountIdentityTransition";
import { setOfflineOutboxStorage } from "@/application/delivery/deliveryExecutionV2Service";
import type { OfflineOutboxStorage } from "@/storage/delivery/offlineOutboxStorage";
import { IndexedDbLocalStore } from "@/storage/local/IndexedDbLocalStore";
import {
  costEstimateStore,
  ownerProfileStore,
  preferencesStore,
  profileStore,
} from "@/storage/local/indexedDbStores";

const MARKER_KEY = "micro.session.last-identity.v1";
const ACCOUNT_A = "writer-a@example.test";
const ACCOUNT_B = "reader-b@example.test";

/** طابور في الذاكرة — يُحقن في خدمة التنفيذ (نمط اختبار خ2 نفسه). */
function inMemoryOutbox(initial: { id: string }[] = []): OfflineOutboxStorage {
  let entries: { id: string }[] = [...initial];
  return {
    read: () => entries as never,
    write: (next: never[]) => {
      entries = [...(next as { id: string }[])];
    },
  };
}

async function countStore(name: string): Promise<number> {
  const open = indexedDB.open("micro-prototype-local");
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  try {
    return await new Promise<number>((resolve, reject) => {
      const request = db.transaction(name).objectStore(name).count();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  } finally {
    db.close();
  }
}

let store: IndexedDbLocalStore;

async function seedAccountData(): Promise<void> {
  await store.saveProfile({
    id: "local-profile",
    activityName: "مشروع الأمانة للحلويات",
    currency: "JOD",
    activityType: "custom_craft",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  } as never);
  await store.saveOwnerProfile({
    id: "local-owner-profile",
    ownerId: "owner-1",
    displayName: "أحمد صاحب الحساب",
    email: ACCOUNT_A,
    provider: null,
    externalAccountId: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  } as never);
}

async function seedToolHistory(): Promise<void> {
  await store.saveCostEstimate({
    id: "ce-1",
    title: "تقدير أداة احسب التكلفة",
    currency: "JOD",
    materialItems: [],
    time: null,
    packagingMinor: 0,
    deliveryMinor: 0,
    wasteMinor: 0,
    safetyBufferMinor: 0,
    quantity: 1,
    plannedCostMinor: 1000,
    unitCostMinor: 1000,
    priceFloorMinor: 1200,
    knowledgeState: "estimated",
    note: null,
    createdAt: "2026-01-02T00:00:00.000Z",
    updatedAt: "2026-01-02T00:00:00.000Z",
  } as never);
  await store.savePreferences({
    id: "local-preferences",
    theme: "light",
    dailyScheduleCapacityMinutes: null,
    workMode: null,
    actualTimeTrackingEnabled: false,
    installBannerDismissedAt: null,
  } as never);
}

const signedIn = (email: string) => ({
  authenticated: true,
  identity: { email, displayName: "صاحب الحساب" },
});
const signedOut = { authenticated: false };

beforeEach(async () => {
  window.localStorage.clear();
  store = new IndexedDbLocalStore();
  await seedAccountData();
  await seedToolHistory();
  setOfflineOutboxStorage(inMemoryOutbox([{ id: "step-1" }]));
});

afterEach(() => {
  window.localStorage.clear();
});

describe("خ3 — انتقال الحساب عند الدخول بعد انتهاء الجلسة", () => {
  it("الدخول بحساب آخر: يُمسح ما قبله أولاً على قواعد خ2 — والانتهاء وحده قبله لا يمسح شيئاً (ما كُتب يبقى)", async () => {
    /* دخول أثناء الجلسة الأولى: لا سابق معروف فلا مسح، وتُكتب العلامة. */
    const firstEntry = await observeSessionForAccountTransition(signedIn(ACCOUNT_A));
    expect(firstEntry).toMatchObject({
      clearedPreviousAccount: false,
      previousAccount: null,
      currentAccount: ACCOUNT_A,
    });
    expect(window.localStorage.getItem(MARKER_KEY)).toBe(ACCOUNT_A);
    expect(await countStore(profileStore)).toBe(1);

    /* انتهاء الجلسة أثناء الكتابة: لا مسح إطلاقاً — البيانات تبقى كما كُتبت. */
    const ended = await observeSessionForAccountTransition(signedOut);
    expect(ended).toMatchObject({
      clearedPreviousAccount: false,
      previousAccount: ACCOUNT_A,
      currentAccount: null,
    });
    expect(await countStore(profileStore)).toBe(1);
    expect(await countStore(ownerProfileStore)).toBe(1);
    expect(countUnsentDeliverySteps()).toBe(1);
    expect(window.localStorage.getItem(MARKER_KEY)).toBe(ACCOUNT_A);

    /* دخول حساب آخر: يُمسح ما قبله أولاً — قبل عودة الجلسة إلى الواجهة. */
    const secondAccount = await observeSessionForAccountTransition(signedIn(ACCOUNT_B));
    expect(secondAccount).toMatchObject({
      clearedPreviousAccount: true,
      previousAccount: ACCOUNT_A,
      currentAccount: ACCOUNT_B,
    });
    /* الأسماء (نسخ بيانات الحساب المحفوظة على الخادم) مُسحت بأسمائها. */
    expect(await countStore(profileStore)).toBe(0);
    expect(await countStore(ownerProfileStore)).toBe(0);
    /* الطابور (خطوات السائق) فُرغ. */
    expect(countUnsentDeliverySteps()).toBe(0);
    /* محفوظات الأدوات بلا نسخة خادمية باقية كما كانت — وكذلك تفضيلات التطبيق. */
    expect(await countStore(costEstimateStore)).toBe(1);
    expect(await countStore(preferencesStore)).toBe(1);
    expect(window.localStorage.getItem(MARKER_KEY)).toBe(ACCOUNT_B);
  });

  it("الدخول بالحساب نفسه: يكمل ولا يُحفظ شيء تلقائياً — البيانات كما كانت بالضبط", async () => {
    await observeSessionForAccountTransition(signedIn(ACCOUNT_A));
    expect(countUnsentDeliverySteps()).toBe(1);

    /* انتهاء الجلسة ثم العودة بالحساب نفسه: لا مسح ولا كتابة جديدة. */
    await observeSessionForAccountTransition(signedOut);
    const back = await observeSessionForAccountTransition(signedIn(ACCOUNT_A));
    expect(back).toMatchObject({
      clearedPreviousAccount: false,
      previousAccount: ACCOUNT_A,
      currentAccount: ACCOUNT_A,
    });
    expect(await countStore(profileStore)).toBe(1);
    expect(await countStore(ownerProfileStore)).toBe(1);
    /* الطابور نفسه بذات الإدخال — لا يُحفظ شيء تلقائياً ولا يُفرغ. */
    expect(countUnsentDeliverySteps()).toBe(1);
    expect(await countStore(costEstimateStore)).toBe(1);
    expect(window.localStorage.getItem(MARKER_KEY)).toBe(ACCOUNT_A);
  });

  it("الخروج الناجح ينسى العلامة فلا يبقى بريد على الهاتف — والدخول بعده بحساب آخر لا يمسح على جهل", async () => {
    await observeSessionForAccountTransition(signedIn(ACCOUNT_A));
    expect(window.localStorage.getItem(MARKER_KEY)).toBe(ACCOUNT_A);
    forgetLastSignedInAccount();
    expect(window.localStorage.getItem(MARKER_KEY)).toBeNull();

    /* بعد الخروج الحقيقي يكون مسح خ2 قد أفرغ البيانات أصلاً؛ غياب العلامة
     * يعني «لا نعرف السابق» فلا قرار مسح على جهل (قاعدة خ2: غير الواضح لا يُمسح). */
    const next = await observeSessionForAccountTransition(signedIn(ACCOUNT_B));
    expect(next).toMatchObject({
      clearedPreviousAccount: false,
      previousAccount: null,
      currentAccount: ACCOUNT_B,
    });
    expect(window.localStorage.getItem(MARKER_KEY)).toBe(ACCOUNT_B);
  });

  it("أول دخول على هاتف بلا علامة: لا مسح (لا شيء معروف) وتُكتب العلامة", async () => {
    expect(window.localStorage.getItem(MARKER_KEY)).toBeNull();
    const first = await observeSessionForAccountTransition(signedIn(ACCOUNT_A));
    expect(first).toMatchObject({ clearedPreviousAccount: false, previousAccount: null });
    expect(await countStore(profileStore)).toBe(1);
    expect(window.localStorage.getItem(MARKER_KEY)).toBe(ACCOUNT_A);
  });
});
