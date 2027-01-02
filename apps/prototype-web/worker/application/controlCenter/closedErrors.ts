/**
 * مركز التحكم (أمر 2/1/2027 — البند 3ب): خطأ «التوصيل مغلق» برسالة المالك
 * — موضع واحد تستدعيه كل نقاط رفض التوصيل (٧ نقاط) فلا يتفرق النص.
 * في ملف مستقل حتى تبقى إعدادات التوصيل (delivery/settings.ts) بلا استيراد
 * من مركز التحكم (لا دورة استيراد).
 */
import type { Db } from "../../db/db.ts";
import { HttpError } from "../../http.ts";
import { readControlSwitches } from "./switches.ts";

export async function deliveryClosedError(db: Db, now: number): Promise<HttpError> {
  const switches = await readControlSwitches(db, now);
  return new HttpError(503, "delivery_v2_disabled", {
    reason: "feature_flag_closed",
    message: switches.delivery.message,
  });
}
