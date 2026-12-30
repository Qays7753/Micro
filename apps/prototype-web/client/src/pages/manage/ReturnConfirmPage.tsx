/**
 * أمر «راجع فلوسك» 29/12/2026 (ر6): الرابط القديم /manage/return/confirm
 * صار تحويلاً لحظياً (replace) إلى شاشة المراجعة الواحدة /manage/review —
 * اختيار الصندوق للتسوية صار في بطاقة الدين نفسها؛ لا طلبات سيرفر من
 * هنا ولا حالة محلية.
 */
import { Redirect } from "wouter";

export default function ReturnConfirmPage() {
  return <Redirect to="/manage/review" replace />;
}
