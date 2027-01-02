/**
 * مركز التحكم (أمر 2/1/2027 — الوكيل 2): الصفحة الواحدة التي يفتح منها
 * المالك أقسام مايكرو ويغلقها، ويغيّر الحدود المهمة، ويرجع أي تغيير.
 *
 * كل ما في الصفحة يُرسم من رد الخادم (القائمة الواحدة في
 * worker/application/controlCenter/registry.ts): المجموعات، وكل إعداد بطاقة
 * (ControlSettingCard: الاسم والشرح والقيمة الحالية وآخر تغييراته وزرا
 * الاسترجاع). «إعادة القيمة السابقة» و«إعادة القيمة الأصلية» حفظان بالقيمة
 * السابقة أو الافتراضية عبر الطريق نفسه، فيمرّان بالتأكيد والتسجيل نفسيهما.
 *
 * الحفظ يفتح ورقة «غيّر {الاسم}؟» (ControlSettingSheet) فيها القيمة قبل
 * وبعد والسبب الإلزامي والتأكيد الثاني حين يطلبه الإعداد. الطلب يحمل القيمة
 * التي رآها المدير؛ فإن غيّرها أحدٌ في أثناء ذلك يرفضها الخادم، فتعرض الصفحة
 * القيمة الجديدة ولا تحفظ شيئاً.
 *
 * مختبرو التوصيل يبقون في صفحة الإعدادات (رابط منها وإليها)، وإعدادات
 * المساعد الذكي تبقى في صفحتها (رابط). الشكل من مكوّنات مايكرو الحالية.
 */
import { useCallback, useEffect, useState } from "react";
import { useLocation } from "wouter";
import { useNetworkSession } from "@/app/useNetworkSession";
import { ApiError } from "@/application/network";
import { t } from "@/application/market/strings";
import { Button, Notice } from "@/components/primitives";
import {
  changedValueOf,
  confirmationRequiredOf,
  fetchControlCenter,
  saveControlSetting,
  type ControlSettingView,
} from "@/application/admin";
import { AnnouncementPreview } from "@/components/controlCenter/AnnouncementPreview";
import { ControlSettingCard } from "@/components/controlCenter/ControlSettingCard";
import { ControlSettingSheet } from "@/components/controlCenter/ControlSettingSheet";
import { draftOf, type Draft } from "@/components/controlCenter/controlSettingDraft";

export default function AdminControlCenterPage() {
  const { session, loading: sessionLoading, failed: sessionFailed } = useNetworkSession();
  const [, navigate] = useLocation();
  const [view, setView] = useState<{
    groups: Array<{ id: string; name: string }>;
    settings: ControlSettingView[];
  } | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [changedNotice, setChangedNotice] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [sheet, setSheet] = useState<{ setting: ControlSettingView; value: unknown } | null>(null);
  const [saving, setSaving] = useState(false);

  const draftKey = (setting: ControlSettingView): string =>
    setting.field === null ? setting.key : `${setting.key}#${setting.field}`;

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const body = await fetchControlCenter();
      setView(body);
      setDrafts(Object.fromEntries(body.settings.map(setting => [draftKey(setting), draftOf(setting)])));
    } catch {
      setError("تعذر تحميل مركز التحكم الآن — أعد المحاولة.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (sessionLoading || !session.authenticated || session.isAdmin !== true) return;
    void load();
  }, [sessionLoading, session.authenticated, session.isAdmin, load]);

  function openSheet(setting: ControlSettingView, value: unknown): void {
    setError(null);
    setSavedNotice(null);
    setSheet({ setting, value });
  }

  async function persist(
    setting: ControlSettingView,
    value: unknown,
    expected: unknown,
    confirm: boolean | undefined,
    sheetReason: string,
  ): Promise<boolean> {
    setSaving(true);
    try {
      await saveControlSetting({
        key: setting.key,
        field: setting.field,
        value,
        expected,
        reason: sheetReason,
        ...(confirm === undefined ? {} : { confirm }),
      });
      setSheet(null);
      setSavedNotice(`حُفظ «${setting.name}».`);
      await load();
      return true;
    } catch (cause) {
      if (changedValueOf(cause) !== null) {
        /* سبق أحدٌ إلى الإعداد: تُعرض القيمة الجديدة ولا يُحفظ شيء. */
        setSheet(null);
        setChangedNotice(
          `غيّر مدير آخر «${setting.name}» بعد أن فتحته. القيمة الحالية معروضة الآن، راجعها ثم احفظ من جديد.`,
        );
        await load();
        return false;
      }
      if (confirmationRequiredOf(cause)) {
        setError("هذا التغيير يحتاج تأكيداً ثانياً قبل الحفظ.");
        return false;
      }
      setError(
        cause instanceof ApiError
          ? "تعذر حفظ الإعداد — تأكد من القيمة ومن أن السبب 3 أحرف على الأقل ثم أعد المحاولة."
          : t("mk.adm.offline"),
      );
      return false;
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
      <div className="micro-page-pad" data-testid="admin-control-session-failed">
        <h1>مركز التحكم</h1>
        <Notice tone="error">
          تعذر التحقق من جلستك الآن — انقطاع الشبكة لا يعني أنك غير مصرح. تحقق من اتصالك ثم أعد المحاولة.
        </Notice>
      </div>
    );
  }

  if (!session.authenticated || session.isAdmin !== true) {
    return (
      <div className="micro-page-pad" data-testid="admin-control-refused">
        <h1>مركز التحكم</h1>
        <Notice tone="error">هذه الشاشة لحساب الإدارة وحده.</Notice>
      </div>
    );
  }

  const sheetSetting = sheet?.setting ?? null;

  return (
    <section className="micro-page" data-testid="admin-control-page">
      <div className="micro-page-heading">
        <span className="micro-overline">لوحة المشرف</span>
        <h1>مركز التحكم</h1>
        <p>تفتح من هنا أقسام مايكرو وتغلقها، وتكتب رسالة لمستخدميها، وتغيّر حدودها، وتستطيع رجوع أي تغيير.</p>
      </div>

      <p className="admin-settings-steady-line" data-testid="admin-control-steady-line">
        إدارة الأقسام تعمل دائماً، مهما كانت هذه المفاتيح.
      </p>

      <div className="admin-settings-sheet-actions">
        <Button
          action="secondary"
          data-testid="admin-control-link-testers"
          onClick={() => navigate("/admin/settings")}
        >
          مختبرو التوصيل
        </Button>
        <Button
          action="secondary"
          data-testid="admin-control-link-ask"
          onClick={() => navigate("/admin/ask")}
        >
          إعدادات المساعد الذكي
        </Button>
      </div>

      {savedNotice !== null ? (
        <Notice tone="success" data-testid="admin-control-saved">
          {savedNotice}
        </Notice>
      ) : null}
      {changedNotice !== null ? (
        <Notice tone="info" data-testid="admin-control-changed">
          {changedNotice}
        </Notice>
      ) : null}
      {error !== null && sheet === null ? <Notice tone="error">{error}</Notice> : null}

      {loading && view === null ? (
        <div className="micro-route-loading" role="status">
          جارٍ تحميل مركز التحكم…
        </div>
      ) : view === null ? (
        <Button action="secondary" onClick={() => void load()}>
          أعد المحاولة
        </Button>
      ) : (
        view.groups.map(group => {
          const settings = view.settings.filter(setting => setting.group === group.id);
          if (settings.length === 0) return null;
          return (
            <section
              className="micro-admin-section"
              key={group.id}
              aria-labelledby={`admin-control-${group.id}`}
            >
              <h2 id={`admin-control-${group.id}`}>{group.name}</h2>
              {group.id === "announcement" ? (
                <AnnouncementPreview drafts={drafts} settings={settings} />
              ) : null}
              {settings.map(setting => {
                const id = draftKey(setting);
                return (
                  <ControlSettingCard
                    key={id}
                    setting={setting}
                    draft={drafts[id] ?? draftOf(setting)}
                    onDraftChange={draft => setDrafts(prev => ({ ...prev, [id]: draft }))}
                    onRequestChange={value => openSheet(setting, value)}
                  />
                );
              })}
            </section>
          );
        })
      )}

      {sheet !== null && sheetSetting !== null ? (
        <ControlSettingSheet
          key={draftKey(sheetSetting)}
          setting={sheetSetting}
          value={sheet.value}
          error={error}
          saving={saving}
          onSave={(reason, confirm) =>
            void persist(sheetSetting, sheet.value, sheetSetting.value, confirm, reason)
          }
          onClose={() => setSheet(null)}
        />
      ) : null}
    </section>
  );
}
