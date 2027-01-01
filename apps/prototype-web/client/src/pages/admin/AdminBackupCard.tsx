/**
 * أمر النسخ الليلي المشفّر 1/1/2027 (WS-279 — بند 5): بطاقة «النسخ الاحتياطي
 * المشفّر» في صفحة إعدادات الإدارة — تعرض آخر نسخة جيدة: الوقت والحجم وعدد
 * الصفوف وعدد الصور، وتحذيراً صريحاً إن لم توجد نسخة جيدة منذ 26 ساعة أو
 * كانت الميزة غير مُفعَّلة. قراءة واحدة من GET /api/admin/backup-status؛ لا
 * تكتب شيئاً ولا تعرض أي قيمة سرّية (كل ما يعود أرقام وأوقات).
 */
import { useEffect, useState } from "react";
import { fetchAdminBackupStatus, type AdminBackupStatus } from "@/application/admin";
import { useNetworkSession } from "@/app/useNetworkSession";
import { Notice } from "@/components/primitives";

const ammanDateTime = new Intl.DateTimeFormat("ar", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Amman",
});

/** حجم بالبايت إلى نص قصير (كيلوبايت أو ميغابايت برقم عشري واحد). */
export function formatBackupBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} بايت`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} كيلوبايت`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} ميغابايت`;
}

export default function AdminBackupCard() {
  const { session } = useNetworkSession();
  const isAdmin = Boolean(session?.isAdmin);
  const [status, setStatus] = useState<AdminBackupStatus | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!isAdmin) return;
    const controller = new AbortController();
    setFailed(false);
    fetchAdminBackupStatus(controller.signal)
      .then(setStatus)
      .catch(() => setFailed(true));
    return () => controller.abort();
  }, [isAdmin]);

  if (!isAdmin) return null;
  let body: string;
  if (failed) {
    body = "تعذّر قراءة حالة النسخ الاحتياطي. أعد المحاولة لاحقاً.";
  } else if (status === null) {
    body = "جارٍ قراءة حالة النسخ الاحتياطي…";
  } else if (!status.configured) {
    body =
      "النسخ الاحتياطي المشفّر غير مُفعَّل بعد: لم تُسجَّل أي نسخة جيدة حتى الآن. تُسجَّل الأولى عند أول تشغيل ناجح لأمر النسخ الليلي.";
  } else if (status.lastGood === null) {
    body = "لم تُسجَّل نسخة مشفّرة جيدة بعد.";
  } else {
    const good = status.lastGood;
    body =
      `آخر نسخة مشفّرة جيدة: ${ammanDateTime.format(new Date(good.finishedAt))} بتوقيت عمّان. ` +
      `الحجم ${formatBackupBytes(good.bytes)}. ${good.rows} صفًّا في ${good.parts} جزءًا. ${good.photos} صورة.` +
      (status.stale ? " تنبيه: لا نسخة جيدة منذ أكثر من 26 ساعة." : "");
  }
  return (
    <Notice tone={status?.stale || failed ? "error" : "neutral"}>
      <strong>النسخ الاحتياطي المشفّر.</strong> {body}
    </Notice>
  );
}
