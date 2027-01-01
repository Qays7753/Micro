/**
 * إعدادات الإدارة — قائمة مختبِري ديليفري v2 (المهمة 5، 10/12/2026).
 *
 * شاشة إدارية واحدة لتحرير إعداد `delivery_v2_testers`: قائمة إيميلات حساب
 * Google التي ترى ميزة ديليفري v2 قبل فتح المفتاح العام. المفتاح العام
 * `delivery_v2` يبقى false — هذه قائمة سماح خاصة بالمختبِرين فقط، والمقارنة
 * غير حساسة لحالة الأحرف على الخادم.
 *
 * أ.8 + أ.14.4 (لوحة الإدارة — الخطوة 3): سطر ثابت فوق الإعدادات «إدارة
 * الأقسام تعمل دائماً مهما كانت هذه المفاتيح»، والحفظ يطلب سبباً في ورقة
 * «غيّر {الاسم}؟» فيها القيمة قبل وبعد والسبب وزر «غيّر الإعداد» — والسبب
 * إلزامي على الخادم أيضاً بعد التقليم (3 أحرف على الأقل).
 *
 * كل مسار الإعدادات محمي خادميًا (admin فقط)؛ غير المشرف يرى الرفض الصادق.
 */
import { useCallback, useEffect, useState } from "react";
import { useLocation } from "wouter";
import { fetchAdminSetting, updateAdminSetting } from "@/application/admin";
import { ApiError } from "@/application/network";
import { t } from "@/application/market/strings";
import { useNetworkSession } from "@/app/useNetworkSession";
import { Button, Notice } from "@/components/primitives";
import AdminBackupCard from "@/pages/admin/AdminBackupCard";

const SETTING_KEY = "delivery_v2_testers";

/** اسم الإعداد المعروض في ورقة التغيير (أ.8: «غيّر {الاسم}؟»). */
const SETTING_NAME = "مختبرو التوصيل الجديد";

/** أقل طول للسبب بعد التقليم — القيمة الأكثر استعمالاً في شاشات الإدارة
 * وخادم الخطوة 2 (المواصفة أ.5 تذكر 10؛ موثّق الفرق في تقرير الخطوة 3). */
const REASON_MIN = 3;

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
  const [, navigate] = useLocation();
  const [text, setText] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  /* أ.8: ورقة السبب — تُفتح بالحفظ، وفيها القيمة قبل وبعد والسبب الإلزامي. */
  const [sheetOpen, setSheetOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [beforeText, setBeforeText] = useState("");
  const [afterText, setAfterText] = useState("");
  const [beforeValue, setBeforeValue] = useState<unknown>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const value = await fetchAdminSetting(SETTING_KEY);
      setBeforeValue(value);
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

  /* أ.8: الحفظ يفتح ورقة السبب — لا حفظ بلا سبب. */
  function openChangeSheet(): void {
    setError(null);
    setSaved(false);
    setReason("");
    setBeforeText(
      Array.isArray(beforeValue)
        ? beforeValue.filter((v): v is string => typeof v === "string").join("\n")
        : "",
    );
    setAfterText(parseEmails(text).join("\n"));
    setSheetOpen(true);
  }

  function closeChangeSheet(): void {
    setSheetOpen(false);
  }

  async function save(): Promise<void> {
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      const value = await updateAdminSetting(
        SETTING_KEY,
        parseEmails(text),
        reason.trim(),
        beforeValue ?? null,
      );
      setText(Array.isArray(value) ? value.filter((v): v is string => typeof v === "string").join("\n") : "");
      setBeforeValue(value);
      setBeforeText(
        Array.isArray(value) ? value.filter((v): v is string => typeof v === "string").join("\n") : "",
      );
      setSaved(true);
      setSheetOpen(false);
    } catch (cause) {
      /* ص11 (أمر 29/12/2026): انقطاع الشبكة لا يتهم بيانات المستخدم —
       * «أنت غير متصل. لم يُحفظ شيء.»؛ وخطأ السيرفر وخطأ البيانات يبقيان
       * رسالتهما كما هما (كلاهما يصل ApiError بعد ردّ الخادم). */
      setError(
        cause instanceof ApiError
          ? "تعذر حفظ القائمة — تأكد من أن كل سطر إيميل صالح وأن السبب 3 أحرف على الأقل ثم أعد المحاولة."
          : t("mk.adm.offline"),
      );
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
        <p>الحسابات المسموح لها بتجربة التوصيل الجديد قبل إطلاقه للجميع.</p>
      </div>
      {/* مركز التحكم (أمر 2/1/2027 — البند 1): رابط إلى المركز من هنا. */}
      <p>
        <Button
          action="secondary"
          data-testid="admin-settings-link-control"
          onClick={() => navigate("/admin/control")}
        >
          مركز التحكم
        </Button>
      </p>

      {/* أمر النسخ الليلي المشفّر 1/1/2027 (WS-279 — بند 5): بطاقة آخر نسخة جيدة. */}
      <AdminBackupCard />

      {/* أ.8: السطر الثابت فوق الإعدادات. */}
      <p className="admin-settings-steady-line" data-testid="admin-settings-steady-line">
        إدارة الأقسام تعمل دائماً، مهما كانت هذه المفاتيح.
      </p>

      <section className="micro-admin-section" aria-labelledby="admin-testers-title">
        <h2 id="admin-testers-title">مختبرو التوصيل الجديد</h2>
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
            <Button onClick={openChangeSheet} data-testid="admin-testers-save">
              حفظ القائمة
            </Button>
            {saved ? (
              <Notice tone="info" data-testid="admin-testers-saved">
                حُفظت القائمة. لم يتغير إعداد الإطلاق العام.
              </Notice>
            ) : null}
            {error ? <Notice tone="error">{error}</Notice> : null}
          </>
        )}
      </section>

      {sheetOpen ? (
        <section
          className="admin-settings-sheet"
          aria-label={`تغيير ${SETTING_NAME}`}
          data-testid="admin-settings-sheet"
        >
          <h2>غيّر {SETTING_NAME}؟</h2>
          <p className="admin-settings-value-pair" data-testid="admin-settings-before-after">
            <bdi dir="ltr">قبل: {beforeText === "" ? "—" : beforeText.replace(/\n/g, "، ")}</bdi>
            <bdi dir="ltr">بعد: {afterText === "" ? "—" : afterText.replace(/\n/g, "، ")}</bdi>
          </p>
          <label className="micro-field">
            <span className="micro-field-label">السبب</span>
            <textarea
              data-testid="admin-settings-reason"
              value={reason}
              onChange={event => setReason(event.target.value)}
              rows={3}
            />
          </label>
          <div className="admin-settings-sheet-actions">
            <Button
              action="create"
              loading={saving}
              disabled={reason.trim().length < REASON_MIN}
              onClick={() => void save()}
              data-testid="admin-settings-confirm"
            >
              غيّر الإعداد
            </Button>
            <Button action="secondary" onClick={closeChangeSheet} data-testid="admin-settings-cancel">
              تراجع
            </Button>
          </div>
        </section>
      ) : null}
    </section>
  );
}
