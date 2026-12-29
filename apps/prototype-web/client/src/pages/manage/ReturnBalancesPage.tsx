/**
 * أمر «راجع فلوسك» 29/12/2026 (ر6): الرابط القديم /manage/return/balances
 * صار تحويلاً لحظياً (replace) إلى شاشة المراجعة الواحدة /manage/review —
 * الشاشة نفسها تجمع ما كانت تجمعه صفحات العودة الثلاث (طلباتها
 * الفائتة وديونها وعدّها)؛ لا طلبات سيرفر من هنا ولا حالة محلية.
 */
import { Redirect } from "wouter";

export default function ReturnBalancesPage() {
  return <Redirect to="/manage/review" replace />;
}
