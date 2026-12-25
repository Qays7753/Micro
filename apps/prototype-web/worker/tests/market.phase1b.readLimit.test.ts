/**
 * سوق-2 (أمر المالك 25/12/2026 — المرحلة 1-ب) — الجانب الخادمي: حد قراءة
 * السوق للزائر كان يُحسب بعنوان IP حتى للمسجّل، وشبكات الهاتف تضع
 * مستخدمين كثيرين خلف عنوان واحد فيتشاركون الدلو نفسه ويُحظر معهم كل من
 * يشاركهم الشبكة. الإصلاح: للمسجّل دلو بـidentityBucketKey (هويته وحدها)
 * بالحد نفسه، وللزائر يبقى عنوان IP بحد 600 في الدقيقة من rate.limits.
 *
 * الاختبار يبذر حداً منخفضاً (2/دقيقة) ويثبت: المسجّل ينفد من دولته
 * وحده (الثالثة 429) والزائر خلف العنوان نفسه (المحاكاة عنوان واحد)
 * لم يُحظر، ومسجّل آخر لم يُحظر — والزائر ينفد بدوره من دولته الخاصة.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";

let worker: WorkerInstance;
let userACookie: string;
let userBCookie: string;

beforeAll(async () => {
  worker = await startWorker();
  userACookie = (await signInAs(worker, { sub: "p1b-rl-a", email: "p1b-rl-a@example.test" })).cookieHeader;
  userBCookie = (await signInAs(worker, { sub: "p1b-rl-b", email: "p1b-rl-b@example.test" })).cookieHeader;
  const db = await rawDb(worker);
  /* حد منخفض للضيف كي تنفد الدلاء خلال الاختبار نفسه؛ البقية واسعة. */
  await db
    .prepare("UPDATE network_settings SET value_json = ? WHERE key = 'rate.limits'")
    .bind(
      JSON.stringify({
        submissionsPerDay: 1000,
        imagesPerDay: 1000,
        reportsPerDay: 1000,
        guestReadsPerMinute: 2,
        marketWritesPerMinute: 100000,
        deliveryWritesPer10Min: 100000,
        authStartsPerMinute: 100000,
      }),
    )
    .run();
});

afterAll(async () => {
  await worker.close();
});

async function readListings(cookie: string | null): Promise<number> {
  const response = await worker.fetch("/api/market/v2/listings", {
    headers: cookie === null ? {} : { cookie },
  });
  return response.status;
}

describe("سوق-2: حد قراءة السوق — دلو هوية للمسجّل وعنوان IP للزائر", () => {
  it("المسجّل ينفد وحده، والزائر ومسجّل آخر خلف العنوان نفسه لم يُحظرا", async () => {
    /* المسجّل أ: دولته الخاصة — قراءتان ثم 429 */
    expect(await readListings(userACookie)).toBe(200);
    expect(await readListings(userACookie)).toBe(200);
    expect(await readListings(userACookie)).toBe(429);

    /* الزائر (بلا كوكي) خلف العنوان نفسه (المحاكاة عنوان واحد): دولته
     * عنوان الـIP — لم يعدّ قراءات المسجّل أ، فأول قراءة له 200 */
    expect(await readListings(null)).toBe(200);

    /* مسجّل آخر ب: دولته الخاصة كذلك — 200 رغم نفاد أ */
    expect(await readListings(userBCookie)).toBe(200);

    /* الزائر يكمل دولته: الثالثة تتجاوز الحد → 429 (عنوان IP وحده) */
    expect(await readListings(null)).toBe(200);
    expect(await readListings(null)).toBe(429);
  });
});
