/**
 * أمر ما قبل الإطلاق 3.6 — SYS-73: الدليل بلا N+1 — ملفات المرشحين
 * ومركباتهم وخطوطهم تُحمّل بدفعات IN محددة لا استعلامًا لكل سائق (عدد
 * الاستعلامات ثابت مهما كبر عدد السائقين)، وسقف نتيجة بعد الفلترة
 * (delivery.directory_result_cap) يحدّ ما يُعاد دون ترقيم قبل الفلترة.
 */
import { beforeAll, afterAll, describe, expect, it } from "vitest";
import { rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";
import { putSetting, type Db } from "../db/db.ts";

let worker: WorkerInstance;
let db: Db;
const NOW = Date.now();

async function seedDriver(n: number): Promise<string> {
  const email = `pl3d-d${n}@example.test`;
  const session = await signInAs(worker, { sub: `pl3d-d${n}`, email });
  void session;
  const identityRow = await db
    .prepare("SELECT id FROM network_identity WHERE email = ?")
    .bind(email)
    .first<{ id: string }>();
  const driverId = `drv_pl3d_${n}`;
  await db
    .prepare(
      "INSERT INTO driver_profile (id, identity_id, work_copy_json, status, accepting_new, created_at, " +
        "updated_at, driver_no, home_governorate, home_area, serving_governorates_json, v2_last_submitted_json) " +
        "VALUES (?, ?, '{}', 'approved', 1, ?, ?, ?, 'عمان', 'ماركا', ?, ?)",
    )
    .bind(
      driverId,
      identityRow!.id,
      NOW,
      NOW,
      2000 + n,
      JSON.stringify(["عمان", "الزرقاء"]),
      JSON.stringify({ s1: { displayName: `سائق رقم ${n}`, phone: `96279000001${n}` } }),
    )
    .run();
  await db
    .prepare(
      "INSERT INTO driver_route (id, driver_profile_id, from_governorate, to_governorates_json, days_json, " +
        "pickup_time, paused_week, created_at, updated_at) VALUES (?, ?, 'عمان', ?, ?, '08:30', 0, ?, ?)",
    )
    .bind(`rt_pl3d_${n}`, driverId, JSON.stringify(["الزرقاء"]), JSON.stringify(["sat"]), NOW, NOW)
    .run();
  await db
    .prepare(
      "INSERT INTO driver_vehicle (id, driver_profile_id, info_json, vehicle_type, status, created_at, updated_at) " +
        "VALUES (?, ?, '{}', 'sedan', 'approved', ?, ?)",
    )
    .bind(`veh_pl3d_${n}`, driverId, NOW, NOW)
    .run();
  return driverId;
}

/** عدّاد استعلامات حول Db: يثبت أن عدد الاستعلامات لا ينمو مع عدد السائقين. */
function countingDb(): { db: Db; count: () => number } {
  let queries = 0;
  const wrapped = {
    prepare: (query: string) => {
      queries += 1;
      return db.prepare(query);
    },
    batch: (statements: Parameters<typeof db.batch>[0]) => {
      queries += statements.length;
      return db.batch(statements);
    },
  } as unknown as Db;
  return { db: wrapped, count: () => queries };
}

beforeAll(async () => {
  worker = await startWorker();
  db = await rawDb(worker);
  await seedDriver(1);
  await seedDriver(2);
});

afterAll(async () => {
  await worker.close();
});

describe("أمر ما قبل الإطلاق 3.6 (SYS-73) — الدليل بلا N+1", () => {
  it("عدد الاستعلامات ثابت مهما كبر عدد السائقين (بلا فلتر وبفلتر المركبة)", async () => {
    const { listDirectory } = await import("../application/delivery/driverDirectory.ts");
    const twoDrivers = countingDb();
    const withTwo = await listDirectory(
      twoDrivers.db,
      {
        fromGovernorate: null,
        toGovernorate: null,
        day: null,
        vehicleType: null,
        favoritesOnly: false,
      },
      { projectId: null, selfDriverProfileId: null, excludeDriverProfileId: null },
    );
    expect(withTwo.total).toBe(2);

    /* +3 سائقين: عدد الاستعلامات كما هو — لا استعلام لكل سائق (كان N+1). */
    await seedDriver(3);
    await seedDriver(4);
    await seedDriver(5);
    const fiveDrivers = countingDb();
    const withFive = await listDirectory(
      fiveDrivers.db,
      {
        fromGovernorate: null,
        toGovernorate: null,
        day: null,
        vehicleType: null,
        favoritesOnly: false,
      },
      { projectId: null, selfDriverProfileId: null, excludeDriverProfileId: null },
    );
    expect(withFive.total).toBe(5);
    expect(fiveDrivers.count()).toBe(twoDrivers.count());

    /* بفلتر المركبة: دفعة المركبات واحدة ثابتة فوق القراءات (لا استعلام
     * لكل سائق — +1 مهما كان عدد السائقين). */
    const vehicleFiltered = countingDb();
    const withVehicle = await listDirectory(
      vehicleFiltered.db,
      {
        fromGovernorate: null,
        toGovernorate: null,
        day: null,
        vehicleType: "sedan",
        favoritesOnly: false,
      },
      { projectId: null, selfDriverProfileId: null, excludeDriverProfileId: null },
    );
    expect(withVehicle.total).toBe(5);
    expect(vehicleFiltered.count()).toBe(twoDrivers.count() + 1);

    /* الفلاتر كما كانت: خط عمان→الزرقاء يطابق، والوجهة غير المخدومة تُقصي. */
    const routed = await listDirectory(
      db,
      {
        fromGovernorate: "عمان",
        toGovernorate: "الزرقاء",
        day: "sat",
        vehicleType: null,
        favoritesOnly: false,
      },
      { projectId: null, selfDriverProfileId: null, excludeDriverProfileId: null },
    );
    expect(routed.total).toBe(5);
    expect(routed.levels[0]?.level).toBe("line_that_day");
    const none = await listDirectory(
      db,
      {
        fromGovernorate: "عمان",
        toGovernorate: "العقبة",
        day: null,
        vehicleType: null,
        favoritesOnly: false,
      },
      { projectId: null, selfDriverProfileId: null, excludeDriverProfileId: null },
    );
    expect(none.total).toBe(0);
  });

  it("سقف النتيجة بعد الفلترة: إعداد منخفض يقصّ ما يُعاد وtotal المطابق للمُعاد", async () => {
    const { listDirectory } = await import("../application/delivery/driverDirectory.ts");
    await putSetting(db, "delivery.directory_result_cap", 3, "test", 1);
    const capped = await listDirectory(
      db,
      {
        fromGovernorate: null,
        toGovernorate: null,
        day: null,
        vehicleType: null,
        favoritesOnly: false,
      },
      { projectId: null, selfDriverProfileId: null, excludeDriverProfileId: null },
    );
    expect(capped.total).toBe(3);
    expect(capped.levels.reduce((sum, level) => sum + level.drivers.length, 0)).toBe(3);
    /* إعادة الإعداد إلى الافتراضي تقصّ عنده 100 فقط. */
    await putSetting(db, "delivery.directory_result_cap", 100, "test", 1);
    const full = await listDirectory(
      db,
      {
        fromGovernorate: null,
        toGovernorate: null,
        day: null,
        vehicleType: null,
        favoritesOnly: false,
      },
      { projectId: null, selfDriverProfileId: null, excludeDriverProfileId: null },
    );
    expect(full.total).toBe(5);
  });
});
