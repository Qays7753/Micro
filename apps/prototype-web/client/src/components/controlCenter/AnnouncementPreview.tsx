/**
 * معاينة رسالة المستخدمين (مركز التحكم — البند 4): كيف تظهر الآن بالنص
 * والوقت المكتوبَين في البطاقة، قبل الحفظ.
 */
import { Notice } from "@/components/primitives";
import type { ControlSettingView } from "@/application/admin";
import { ammanWallTimeToEpochMs } from "@/presentation/formatters";
import type { Draft } from "./controlSettingDraft";

export function AnnouncementPreview({
  drafts,
  settings,
}: {
  drafts: Record<string, Draft>;
  settings: ControlSettingView[];
}) {
  const textSetting = settings.find(setting => setting.key === "announcement.text");
  const windowSetting = settings.find(setting => setting.key === "announcement.window");
  const text =
    textSetting === undefined
      ? ""
      : String((drafts[textSetting.key] as { value: string } | undefined)?.value ?? "").trim();
  const windowDraft =
    windowSetting === undefined
      ? undefined
      : (drafts[windowSetting.key] as { start: string; end: string } | undefined);
  const startMs =
    windowDraft === undefined || windowDraft.start.trim() === ""
      ? null
      : ammanWallTimeToEpochMs(windowDraft.start);
  const endMs =
    windowDraft === undefined || windowDraft.end.trim() === ""
      ? null
      : ammanWallTimeToEpochMs(windowDraft.end);
  const now = Date.now();
  let status = "تظهر الآن أعلى التطبيق.";
  if (text === "") status = "لا تظهر: النص فارغ.";
  else if (startMs !== null && startMs > now) status = "لا تظهر الآن: قبل وقت البداية.";
  else if (endMs !== null && endMs <= now) status = "لا تظهر الآن: انتهى وقتها.";
  return (
    <section
      className="admin-settings-sheet"
      aria-label="معاينة رسالة المستخدمين"
      data-testid="admin-control-preview"
    >
      <h2>معاينة الرسالة</h2>
      <Notice tone="info" data-testid="admin-control-preview-text">
        {text === "" ? "لا يوجد نص بعد." : text}
      </Notice>
      <p className="micro-admin-note" data-testid="admin-control-preview-status">
        {status}
      </p>
    </section>
  );
}
