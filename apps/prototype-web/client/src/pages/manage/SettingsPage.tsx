/**
 * ف36 (أمر «أقسام خارج نماذج المال» 2/1/2027): /manage/settings يقود إلى صفحة
 * الإعدادات الواحدة (/settings) — اسم المشروع يُعدَّل هناك مرة واحدة على
 * الخادم، ولا صفحة إعدادات ثانية في مانج. الرابط القديم يبقى يعمل.
 */
import { Redirect } from "wouter";

export default function ManageSettingsPage() {
  return <Redirect to="/settings" replace />;
}
