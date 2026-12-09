/**
 * إعدادات الإدارة — قائمة مختبِري ديليفري v2 (المهمة 5، 10/12/2026).
 *
 * شاشة إدارية واحدة لتحرير إعداد `delivery_v2_testers`: قائمة إيميلات حساب
 * Google التي ترى ميزة ديليفري v2 قبل فتح المفتاح العام. المفتاح العام
 * `delivery_v2` يبقى false — هذه قائمة سماح خاصة بالمختبِرين فقط، والمقارنة
 * غير حساسة لحالة الأحرف على الخادم.
 *
 * كل مسار الإعدادات محمي خادميًا (admin فقط)؛ غير المشرف يرى الرفض الصادق.
 */
import { useCallback, useEffect, useState } from "react";
import { fetchAdminSetting, updateAdminSetting } from "@/application/admin";
import { useNetworkSession } from "@/app/useNetworkSession";
import { Button, Notice } from "@/components/primitives";

const SETTING_KEY = "delivery_v2_testers";

function parseEmails(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const line of text.split(/[\n,;]+/)) {
    const email = line.trim().toLowerCase();
    if (email.length === 0 || seen.has(email)) continue;
    seen.add(email);
    out.push(email);
  }
  return out;
}

export default function AdminSettingsPage() {
  const { session, loading: sessionLoading, failed: sessionFailed } = useNetworkSession();
  const [text, setText] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const value = await fetchAdminSetting(SETTING_KEY);
      setText(Array.isArray(value) ? value.filter((v): v is string => typeof v === "string").join("\n") : "");
    } catch {
      setError("تعذر تحميل قائمة المختبِرين الآن — أعد المحاولة.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (sessionLoading || !session.authenticated || session.isAdmin !== true) return;
    void load();
  }, [sessionLoading, session.authenticated, load]);

  async function save(): Promise<void> {
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      const value = await updateAdminSetting(SETTING_KEY, parseEmails(text));
      setText(Array.isArray(value) ? value.filter((v): v is string => typeof v === "string").join("\n") : "");
      setSaved(true);
    } catch {
      setError("تعذر حفظ القائمة — تأكد من أن كل سطر إيميل صالح ثم أعد المحاولة.");
    } finally {
      setSaving(false);
    }
  }

  if (sessionLoading) {
    return (
      <div className="micro-route-loading" role="status">
        جارٍ التحقق من صلاحية الإشراف…
      </div>
    );
  }

  if (sessionFailed) {
    return (
      <div className="micro-page-pad" data-testid="admin-settings-session-failed">
        <h1>إعدادات الإدارة</h1>
        <Notice tone="error">
          تعذر التحقق من جلستك الآن — انقطاع الشبكة لا يعني أنك غير مصرح. تحقق من اتصالك ثم أعد المحاولة.
        </Notice>
      </div>
    );
  }

  if (!session.authenticated || session.isAdmin !== true) {
    return (
      <div className="micro-page-pad" data-testid="admin-settings-refused">
        <h1>إعدادات الإدارة</h1>
        <Notice tone="error">هذه الشاشة لحساب الإدارة وحده.</Notice>
      </div>
    );
  }

  return (
    <section className="micro-page" data-testid="admin-settings-page">
      <div className="micro-page-heading">
        <span className="micro-overline">لوحة المشرف</span>
        <h1>إعدادات الإدارة</h1>
        <p>قائمة سماح خاصة بالمختبِرين — المفتاح العام لديليفري v2 يبقى مغلقًا.</p>
      </div>

      <section className="micro-admin-section" aria-labelledby="admin-testers-title">
        <h2 id="admin-testers-title">مختبِرو ديليفري v2</h2>
        <p className="micro-admin-note">
          كل سطر إيميل حساب Google واحد. تُقارن القائمة على الخادم بلا حساسية لحالة الأحرف؛ الحساب المسجل
          بإيميل في القائمة يرى الميزة، وغيره لا يراها حتى يُفتح المفتاح العام.
        </p>
        {loading ? (
          <div className="micro-route-loading" role="status">
            جارٍ تحميل القائمة…
          </div>
        ) : (
          <>
            <label className="micro-field">
              <span className="micro-field-label">الإيميلات (سطر لكل إيميل)</span>
              <textarea
                data-testid="admin-testers-input"
                value={text}
                onChange={event => setText(event.target.value)}
                rows={8}
                spellCheck={false}
              />
            </label>
            <Button onClick={() => void save()} loading={saving} data-testid="admin-testers-save">
              حفظ القائمة
            </Button>
            {saved ? (
              <Notice tone="info" data-testid="admin-testers-saved">
                حُفظت القائمة — المفتاح العام لم يتغير.
              </Notice>
            ) : null}
            {error ? <Notice tone="error">{error}</Notice> : null}
          </>
        )}
      </section>
    </section>
  );
}
