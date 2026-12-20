/**
 * Market v2 «منطقتي» (سوق Micro — الموجة 2، أمر docs/market/orders/wave-2.md
 * الخطوة 2، قرار MK-13): موقع الحساب المسجل — مدينة ومنطقة اختيارياً —
 * على جدول mk_user_location القائم (صف واحد لكل حساب، يُسأل مرة واحدة).
 * الزائر لا يستدعي هذه الوحدة إطلاقاً — موقعه للزيارة في رابط الصفحة فقط.
 * يُخزَّن في الخادم ويُغيَّر من «غيّر» في ورقة «يوصّل إلى» (M-05)؛ و«الأقرب»
 * (§10.4) يرتب به. مدخل نقي بلا HTTP — الاستدعاء والتحقق في api/.
 */

import type { Db } from "../db/db.ts";
import type { BrowseMyLocation } from "./marketQuery.ts";

/** يقرأ موقع الحساب — null حين لم يُسأل بعد (لا صف في mk_user_location). */
export async function getMyLocation(db: Db, identityId: string): Promise<BrowseMyLocation | null> {
  const row = await db
    .prepare("SELECT city_id, area_id FROM mk_user_location WHERE identity_id = ?")
    .bind(identityId)
    .first<{ city_id: number | null; area_id: number | null }>();
  if (row === null || row.city_id === null) return null;
  return { cityId: Number(row.city_id), areaId: row.area_id === null ? null : Number(row.area_id) };
}

/** يتحقق أن المدينة موجودة وأن المنطقة (إن أتت) من مناطقها — خطأ حقول صريح. */
export class MarketLocationValidationError extends Error {
  constructor(readonly field: "cityId" | "areaId") {
    super(`invalid_${field}`);
  }
}

/** يكتب موقع الحساب (upsert على صف الحساب الواحد) بعد التحقق من التبعية. */
export async function putMyLocation(
  db: Db,
  identityId: string,
  cityId: number,
  areaId: number | null,
  now: number,
): Promise<BrowseMyLocation> {
  const city = await db.prepare("SELECT id FROM mk_city WHERE id = ?").bind(cityId).first();
  if (city === null) throw new MarketLocationValidationError("cityId");
  if (areaId !== null) {
    const area = await db
      .prepare("SELECT id, city_id FROM mk_area WHERE id = ?")
      .bind(areaId)
      .first<{ id: number; city_id: number }>();
    if (area === null) throw new MarketLocationValidationError("areaId");
    if (Number(area.city_id) !== cityId) throw new MarketLocationValidationError("areaId");
  }
  await db
    .prepare(
      "INSERT INTO mk_user_location (identity_id, city_id, area_id, updated_at) VALUES (?, ?, ?, ?) " +
        "ON CONFLICT (identity_id) DO UPDATE SET city_id = EXCLUDED.city_id, area_id = EXCLUDED.area_id, updated_at = EXCLUDED.updated_at",
    )
    .bind(identityId, cityId, areaId, now)
    .run();
  return { cityId, areaId };
}
