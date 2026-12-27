/**
 * سوق-49 (أمر باقي السوق 27/12/2026): ترويسة ذاكرة واحدة لكل رد سوق.
 *
 * JSON_HEADERS_BASE في http.ts يضيف «cache-control: no-store» بحالة أحرف
 * صغيرة، فأي ترويسة إضافية بحالة أحرف مختلفة («Cache-Control») تُدمج معها
 * فيظهر للرد الواحد قيمتان معاً («no-store, public, max-age=60»). كل
 * ثوابت ذاكرة السوق هنا بحالة الأحرف نفسها (صغيرة) حتى تستبدل قيمة
 * الأساس ولا يبقى في الرد إلا ترويسة واحدة.
 *
 * القرار حسب وجود جلسة في الطلب، لا حسب نوع الفلتر: أي رد يعتمد على
 * الجلسة (الأقرب، والمحفوظ، وعرض المورد) يصير «private, no-store»
 * للمسجل — فلا تختلط ترتيبات مستخدمين مختلفين في ذاكرة مشتركة ولا تُقدَّم
 * نسخة قديمة لصاحب الإعلان بعد تعديله — والعام للزائر وحده.
 */

import { authenticate } from "./auth.ts";
import type { RouteContext } from "../router.ts";

/** رد يعتمد على الجلسة: خاص بالمستخدم وبلا أي تخزين. */
export const PRIVATE_NO_STORE_HEADERS: Record<string, string> = {
  "cache-control": "private, no-store",
};

/**
 * ترويسات الرد بحسب الجلسة: زائر → الترويسات العامة كما هي، ومسجل →
 * «private, no-store» واحدة. الاستدعاء واحد لكل رد (فحص الجلسة نفسه
 * المستعمل في بقية نقاط السوق).
 */
export async function sessionAwareCacheHeaders(
  ctx: RouteContext,
  publicHeaders: Record<string, string>,
): Promise<Record<string, string>> {
  const auth = await authenticate(ctx.env.DB, ctx.request);
  return auth === null ? publicHeaders : PRIVATE_NO_STORE_HEADERS;
}
