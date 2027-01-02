/**
 * Wave 4.2 — P-4.2-3 (قرار المالك T2/F-04): القسم الموحد «البيانات والنسخ الاحتياطي».
 * دمج الطبقتين القائمتين «بيانات ونسخ احتياطي محلي» و«بيانات البداية والاستعادة»
 * في قسم واحد مسمى بترتيب «الأقل تدميرًا أولًا» (WF-025):
 * الحقيقة → القفل → التصدير → الاستعادة الآمنة → الإدخال الافتتاحي الموجه →
 * تذكير النسخ → التشخيص → دقة المال → التصفير أخيرًا.
 * الصفحة تبقى الموزّع (تملك الحالة والمعالجات وبوابة الرمز) وتمرّر كل شيء خصائصِ أدناه.
 * لا خدمة ولا نص ولا مسار تغير — إعادة تنظيم سطح فقط؛ حراس PIN والمعاينة
 * ونسخة ما قبل الاستعادة (EXE-014) كما هم حرفيًا.
 *
 * تصحيح ت4 (أمر التصحيحات 31/12/2026 على «البحث داخل الصفحات» DOC-071 —
 * تصحيح لما دخل مع دمج أمر «دفعة السيرفر» — PR 498): حين لا يوجد مشروع على السيرفر يصبح المسح
 * محصوراً في هذا الهاتف، فلا اسم مشروع يتحقق منه الخادم — التأكيد في هذه
 * الحالة وحدها عبارة ثابتة (PHONE_WIPE_CONFIRM_PHRASE) لا يعمل الزر قبل
 * كتابتها حرفياً. ومع مشروع خادمي يبقى التأكيد باسم المشروع كما هو.
 */
import { type Dispatch, type SetStateAction } from "react";
import { type ChangeEvent } from "react";
import {
  Activity,
  BellRing,
  CircleDollarSign,
  CloudDownload,
  Download,
  FileCheck2,
  RotateCcw,
  Shield,
  Upload,
} from "lucide-react";
import { type RefObject } from "react";
import { businessDateFromTimestamp, formatLocalDate } from "@/presentation/formatters";
import type { BrowserPersistenceReading } from "@/application/preferences";
import type { BoundRestoreIntent, TransferSummary } from "@/application/transfers";
import { DateTimeValue, IntegerValue } from "@/components/presentation/DisplayValue";

import { Button, FeedbackNote, type FeedbackKind } from "@/components/primitives";
import { SettingsProjectRestoreSection } from "@/components/settings/SettingsProjectRestoreSection";
import type { ProjectRestoreController } from "@/components/settings/useProjectRestore";
import { t } from "@/application/profile/strings";
import { SETTINGS_DOWNLOAD_PROJECT_COPY_ANCHOR } from "@/lib/settingsAnchors";
/**
 * تصحيح ت4: عبارة التأكيد الثابتة لمسح الهاتف حين لا يوجد مشروع على
 * الخادم — لا يقبل الزر غيرها في هذه الحالة وحدها.
 */
export const PHONE_WIPE_CONFIRM_PHRASE = "امسح بيانات الهاتف";

export type SettingsDataProtectionSectionProps = {
  /* حالة القسم الموحد (مفتوح افتراضيًا؛ الإشعار يفتحه). */
  dataSectionOpen: boolean;
  onToggleDataSection: (open: boolean) => void;
  persistence: BrowserPersistenceReading | null;
  lastExport: string | null;
  backupReminder: boolean | null;
  setBackupReminder: Dispatch<SetStateAction<boolean | null>>;
  currentSummary: TransferSummary | null;
  resetFlow:
    | { phase: "idle" }
    | { phase: "exporting" }
    | { phase: "confirm" }
    | { phase: "phonePending" }
    | { phase: "done" };
  setResetFlow: Dispatch<
    SetStateAction<
      | { phase: "idle" }
      | { phase: "exporting" }
      | { phase: "confirm" }
      | { phase: "phonePending" }
      | { phase: "done" }
    >
  >;
  /* س1 (أمر دفعة السيرفر): إعادة تنظيف الهاتف وحده بعد نجاح مسح الخادم. */
  retryPhoneCleanup: () => Promise<void>;
  resetNameConfirmation: string;
  setResetNameConfirmation: Dispatch<SetStateAction<string>>;
  /* تصحيح ت4: لا مشروع على السيرفر — المسح محصور في هذا الهاتف والتأكيد
   * عبارة ثابتة بدل اسم المشروع (الذي يتحقق منه الخادم في الحالة الأخرى). */
  phoneOnlyReset: boolean;
  diagnosticCopyResult: { kind: FeedbackKind; message: string } | null;
  /* S02-A/SH-03: النسخة السابقة الدائمة من قاعدة الحماية — تصمد بعد إعادة
   * التحميل (لا حالة واجهة)، ولها استرجاع كامل بنفس خدمة الاستعادة
   * ومعاينتها وتأكيدها (عقد ٠٤٤ B4.4). */
  rollbackStatus: { createdAt: string } | null;
  downloadRestoreBackup: () => void;
  startRollbackRestore: () => Promise<void>;
  preview: BoundRestoreIntent | null;
  setPreview: Dispatch<SetStateAction<BoundRestoreIntent | null>>;
  isWorking: boolean;
  notice: { kind: FeedbackKind; text: string; section: "storage" | "mode" } | null;
  copyDiagnosticReport: () => Promise<void>;
  exportLocal: () => Promise<void>;
  /* M-32 (أمر حماية البيانات 26/12/2026): زر مستقل لتنزيل نسخة بيانات
   * المشروع من الخادم — يُعرض فقط لمن له مشروع مانج خادمي. */
  hasServerManageProject: boolean;
  downloadManageServerCopy: () => void;
  startResetFlow: () => Promise<void>;
  chooseImport: (event: ChangeEvent<HTMLInputElement>) => Promise<void>;
  confirmReset: () => Promise<void>;
  setStorageNotice: (kind: FeedbackKind, text: string) => void;
  notifyDataChanged: () => void;
  onToggleBackupReminder: () => void;
  inputRef: RefObject<HTMLInputElement | null>;
  confirmImport: () => Promise<void>;
  /* أمر «استرجاع المشروع» (1/1/2027): متحكم الاسترجاع وحقل اختيار ملفه. */
  projectRestore: ProjectRestoreController;
  restoreInputRef: RefObject<HTMLInputElement | null>;
};

export function SettingsDataProtectionSection({
  dataSectionOpen,
  onToggleDataSection,
  persistence,
  lastExport,
  backupReminder,
  setBackupReminder,
  currentSummary,
  resetFlow,
  setResetFlow,
  retryPhoneCleanup,
  resetNameConfirmation,
  setResetNameConfirmation,
  phoneOnlyReset,
  diagnosticCopyResult,
  rollbackStatus,
  downloadRestoreBackup,
  startRollbackRestore,
  preview,
  setPreview,
  isWorking,
  notice,
  copyDiagnosticReport,
  exportLocal,
  hasServerManageProject,
  downloadManageServerCopy,
  startResetFlow,
  chooseImport,
  confirmReset,
  setStorageNotice,
  notifyDataChanged,
  onToggleBackupReminder,
  inputRef,
  confirmImport,
  projectRestore,
  restoreInputRef,
}: SettingsDataProtectionSectionProps) {
  return (
    <details
      className="micro-decision-layer"
      open={dataSectionOpen || undefined}
      onToggle={event => onToggleDataSection((event.target as HTMLDetailsElement).open)}
    >
      <summary className="micro-decision-layer-summary">
        <span>
          <b>البيانات والنسخ الاحتياطي</b>
          <small>احفظ نسخة من بياناتك أو استعدها.</small>
        </span>
        <strong>افتح البيانات</strong>
      </summary>
      <section className="micro-settings-list" aria-labelledby="data-protection-title">
        <div className="micro-section-heading">
          <div>
            <span className="micro-overline">حماية البيانات</span>
            <h2 id="data-protection-title">النسخ الاحتياطي والاستعادة</h2>
          </div>
          <Shield aria-hidden="true" />
        </div>
        {/* ١ — الحقيقة أولًا (قراءة خالصة). */}
        <article className="micro-setting-row">
          <span className="micro-setting-icon">
            <Shield aria-hidden="true" />
          </span>
          <div>
            <h2>البيانات المحفوظة على هذا الجهاز</h2>
            <p>يخص هذا القسم حسابات الأدوات والإعدادات المحفوظة على جهازك، ولا تُنسخ احتياطياً تلقائياً.</p>
          </div>
        </article>
        {persistence !== null ? (
          <article className="micro-setting-row">
            <span className="micro-setting-icon">
              <Shield aria-hidden="true" />
            </span>
            <div>
              <h2>{persistence.title}</h2>
              <p>{persistence.text}</p>
            </div>
          </article>
        ) : null}
        {/* S02-B (SH-04 — UNIT-042): بطاقة إعداد القفل حُذفت مع مكوّنها بقرار
         * المالك المعتمد — لا إعداد رمز ولا مدة خمول ولا بديل مصادقة. */}
        {/* ٣ — الفعل الأساسي للقسم: تصدير ينشئ ملفًا ولا يمس السجل. */}
        <StorageRow
          icon={Download}
          title={lastExport ? "حفظ نسخة جديدة" : "حفظ نسخة احتياطية"}
          text={
            lastExport
              ? `آخر نسخة احتياطية: ${
                  /* R2 (M-05/X3): تاريخ العرض من اللحظة المخزنة عبر عقد وقت الأعمال.
                   * S02-B (عقد ٠٤٤ B2/U044-P03): صدق النتيجة — تجهيز الملف وطلب حفظه،
                   * لا ادعاء حفظ خارجي مؤكد من المتصفح. */
                  formatLocalDate(businessDateFromTimestamp(lastExport)) ?? lastExport.slice(0, 10)
                } . تأكد من حفظها خارج هذا الجهاز.`
              : "ينشئ ملفاً يحتوي على البيانات المحفوظة على هذا الجهاز."
          }
          actionLabel="حفظ نسخة"
          label="حفظ نسخة"
          disabled={isWorking}
          onClick={exportLocal}
        />
        {/* M-32 (أمر حماية البيانات 26/12/2026): زر مستقل «نزّل نسخة من
         * بيانات مشروعك» — تصدير الخادم الموجود بلا مسح وبلا خطوة بعده؛
         * يظهر فقط لمن له مشروع مانج على الخادم، والجملة تحته صادقة:
         * للاحتفاظ فقط لا استعادة داخل Micro في هذا الإصدار. أمر «استرجاع المشروع»
         * (1/1/2027): الجملة تحته صادقة — النسخة تُسترجع من هذا القسم. */}
        <div id={SETTINGS_DOWNLOAD_PROJECT_COPY_ANCHOR} data-download-project-copy="">
          {hasServerManageProject ? (
            <StorageRow
              icon={CloudDownload}
              title="نزّل نسخة من بيانات مشروعك"
              text="احفظها في مكان آمن خارج هذا الجهاز؛ يمكنك استرجاعها من هذا القسم."
              actionLabel="نزّل نسخة"
              label="نزّل نسخة من بيانات مشروعك"
              disabled={isWorking}
              onClick={downloadManageServerCopy}
            />
          ) : null}
          {/* أمر «استرجاع المشروع» (1/1/2027): سطر الاسترجاع ومعاينته — في موضع
              التنزيل نفسه، ويظهر لكل مالك (من لا مشروع له يحتاجه أولاً). */}
          <SettingsProjectRestoreSection controller={projectRestore} inputRef={restoreInputRef} />
          {/* ش4 (أمر المالك 31/12/2026 — DOC-074): تنبيه «من يفقد حساب Google
           * يفقد بياناته» — نص عادي من كتالوج pf.* تحت الزر مباشرة، بلا نافذة
           * ولا إشعار وبلا وعد باستعادة. المرساة تبقى موجودة بلا زر (من لا
           * مشروع مانج له على الخادم) حتى يصل رابط صفحة الحساب إلى المكان. */}
          <p className="micro-muted-copy">{t("pf.google_account_warning")}</p>
        </div>
        {/* S18 (DOC-027 / SDF-068 — عقد ٠٤٤ B1-5): مساعدة مسماة قابلة للتركيز
            «عن النسخ الاحتياطي» — native details/summary (اسم ظاهر + تركيز
            بلوحة المفاتيح)؛ الأثر المهم (الاستبدال وحماية الموجود) يبقى ظاهرًا
            في موضعه خارج المساعدة ولا يختبئ خلفها. */}
        <details className="micro-decision-layer">
          <summary className="micro-decision-layer-summary">
            <span>
              <b>عن النسخ الاحتياطي</b>
              <small>محتوى الملف وخصوصيته وطريقة حفظه.</small>
            </span>
            <strong>افتح المساعدة</strong>
          </summary>
          <section className="micro-settings-list">
            <article className="micro-setting-row">
              <span className="micro-setting-icon">
                <Shield aria-hidden="true" />
              </span>
              <div>
                <h2>أنت المسؤول عن حفظ الملف</h2>
                <p>
                  ينشئ «حفظ نسخة احتياطية» ملفاً يُنزَّل إلى جهازك. احفظه في مكان آمن خارج الجهاز. ولنقل هذه
                  البيانات إلى جهاز آخر، استعد الملف عليه.
                </p>
                <p>
                  يحتوي الملف على بياناتك، فلا تشاركه. قبل الاستعادة تُعرض محتوياته لتؤكدها، وتُحفظ نسخة من
                  بياناتك الحالية.
                </p>
              </div>
            </article>
          </section>
        </details>
        {/* ٤ — الاستعادة الآمنة (يستبدل كل شيء — عمق معاينته أدناه مباشرة). */}
        <StorageRow
          icon={Upload}
          title="استعادة نسخة كاملة"
          text="نقرأ الملف ونتحقق منه أولًا، ثم نعرض ملخصًا قبل استبدال أي بيانات."
          actionLabel="استعادة نسخة"
          label="استعادة نسخة"
          disabled={isWorking}
          onClick={() => inputRef.current?.click()}
        />
        <input
          ref={inputRef}
          className="micro-visually-hidden"
          type="file"
          accept="application/json,.json"
          onChange={chooseImport}
        />
        {preview ? (
          <section className="micro-import-preview" aria-live="polite">
            <span className="micro-overline">
              <FileCheck2 aria-hidden="true" /> ملف جاهز للمراجعة
            </span>
            <h2>لم تتغير بياناتك بعد</h2>
            <p>
              تاريخ الملف: <DateTimeValue value={preview.summary.exportedAt} /> ويحتوي على:
            </p>
            <ul>
              <li>{preview.summary.profile ? "ملف المشروع" : "لا يحتوي على ملف مشروع"}</li>
              <li>{preview.summary.ownerProfile ? "البيانات الشخصية" : "لا يحتوي على بيانات شخصية"}</li>
              <li>{preview.summary.preferences ? "تفضيلات المظهر وطريقة العمل" : "لا يحتوي على تفضيلات"}</li>
              <li>
                <IntegerValue value={preview.summary.costEstimates} className="micro-inline-number" /> حساب
                تكلفة محفوظ
              </li>
              <li>
                <IntegerValue value={preview.summary.commandReceipts} className="micro-inline-number" /> سجل
                عمليات
              </li>
            </ul>
            <p className="micro-field-error">
              عند التأكيد، ستحل بيانات هذا الملف محل البيانات الحالية على الجهاز.
            </p>
            {/* MNG-LOCAL-04 (إصلاح النتيجة المفتوحة 2026-11-23 — WS-254/DOC-044):
             * التسمية الصادقة لقدر بصمة SHA-256 المضمّنة عند لحظة قرار الثقة
             * نفسها (معاينة الاستيراد)، لا في إشعار التصدير وحده — التحقق يكشف
             * التلف العرضي فقط ولا يثبت مصدر الملف أو أصالته أمام طرف آخر:
             * لا توقيعًا رقميًّا ولا مفتاحًا مستقلًا في هذا الإصدار. */}
            <p>يتحقق Micro من سلامة الملف، ولا يمكنه التحقق من مصدره. لا تستعِد إلا ملفاً حفظته بنفسك.</p>
            {/* ٥.٧: معاينة الاستعادة تعرض ما سيُستبدل — أرقامك الحالية مقابل محتوى الملف. */}
            {currentSummary ? (
              <p>
                {/* M6.1 (المرحلة ٦): العائلات الخمس الباقية هي محتوى الاستبدال —
                    لا محافظ ولا طلبات ولا أحداث في المخزن المحلي بعد جرد الحذف. */}
                <b>ما سيُستبدل من بياناتك الحالية:</b> {currentSummary.profile ? "ملف نشاط" : "بلا ملف نشاط"}{" "}
                · {currentSummary.ownerProfile ? "هوية مالك" : "بلا هوية مالك"} ·{" "}
                {currentSummary.preferences ? "تفضيلات محفوظة" : "بلا تفضيلات"} ·{" "}
                {currentSummary.costEstimates} حساب تكلفة · {currentSummary.commandReceipts} سجل عمليات.
              </p>
            ) : null}
            {/* EXE-014 (DATA-001 / AUD-NEW-09): الاستثناءات المقصودة تُفصح في
                المعاينة بوضوح — تبقى خارج الاستبدال ولا تتحول لبيانات مالية
                مستعادة دون قرار. */}
            <p className="micro-local-truth">لا يشمل الاستبدال رمز القفل ولا المسودات غير المرسلة.</p>
            <p className="micro-local-truth">
              قبل الاستبدال، تُحفظ نسخة من بياناتك الحالية، ويمكنك تنزيلها من هنا بعد الاستعادة.
            </p>
            <div className="micro-form-actions">
              <Button
                action="secondary"

                disabled={isWorking}
                onClick={() => setPreview(null)}
              >
                إلغاء
              </Button>
              <Button
                action="commit"

                disabled={isWorking}
                onClick={confirmImport}
              >
                {isWorking ? "جارٍ الاستيراد…" : "استبدال البيانات المحلية"}
              </Button>
            </div>
          </section>
        ) : null}
        {/* S02-A/SH-03 (عقد ٠٤٤ B4/B6): نسخة ما قبل الاستبدال الدائمة — من
         * قاعدة الحماية لا من ذاكرة الصفحة، فتبقى بعد الإغلاق وإعادة التحميل
         * حتى تنجح عملية استبدال تالية وتجهّز لقطتها البديلة؛ ولها استرجاع
         * كامل: معاينة وأثر وتأكيد وحماية للحالي الذي سيُستبدل أيضًا. */}
        {rollbackStatus ? (
          <article className="micro-setting-row" data-testid="restore-backup-row">
            <div>
              <strong>نسخة بياناتك السابقة محفوظة</strong>
              <small>
                نسخة من بياناتك قبل آخر استعادة، بتاريخ <DateTimeValue value={rollbackStatus.createdAt} /> .
                يمكنك تنزيلها أو استعادتها.
              </small>
            </div>
            <div className="micro-setting-row-actions">
              <Button action="secondary" onClick={downloadRestoreBackup}>
                <Download aria-hidden="true" /> تنزيل
              </Button>
              <Button action="secondary" disabled={isWorking} onClick={() => void startRollbackRestore()}>
                <RotateCcw aria-hidden="true" /> استعادة
              </Button>
            </div>
          </article>
        ) : null}
        {/* M6.1 (المرحلة ٦): بطاقة الإدخال الافتتاحي الموجه وحكم فحص السلامة بعد
            الاستبدال أُزيلا مع مانج المالية القديمة (جرد الحذف) — المظروف المحلي
            انكمش إلى العائلات الخمس الباقية. */}
        {/* ٦ — تذكير النسخة الدوري (تفضيل هادئ). */}
        <article className="micro-setting-row">
          <span className="micro-setting-icon">
            <BellRing aria-hidden="true" />
          </span>
          <div>
            <h2>تذكير النسخة الاحتياطية</h2>
            {backupReminder === null ? (
              <p>يُقرأ التفضيل…</p>
            ) : (
              <>
                <p>
                  {backupReminder
                    ? "مفعّل. يظهر تذكير في الشاشة الرئيسية بعد 7 أيام من آخر نسخة."
                    : "متوقف. يمكنك معرفة تاريخ آخر نسخة من الإعدادات."}
                </p>
                <button
                  className="micro-text-action"
                  type="button"
                  disabled={isWorking}
                  onClick={onToggleBackupReminder}
                >
                  {backupReminder ? "إيقاف التذكير" : "تفعيل التذكير"}
                </button>
              </>
            )}
          </div>
        </article>
        {/* ٧ — تشخيص محلي خصوصي (نسخ يدوي فقط لا إرسال أبدًا). */}
        <article className="micro-setting-row">
          <span className="micro-setting-icon">
            <Activity aria-hidden="true" />
          </span>
          <div>
            <h2>تقرير الأعطال</h2>
            <p>سجل بالأعطال على هذا الجهاز، لا يتضمن أسماءً أو مبالغ، ولا يُرسل تلقائياً.</p>
            <Button
              action="secondary"

              onClick={() => void copyDiagnosticReport()}
            >
              <FileCheck2 aria-hidden="true" /> نسخ التقرير
            </Button>
            {diagnosticCopyResult ? (
              <FeedbackNote kind={diagnosticCopyResult.kind} word={diagnosticCopyResult.message} />
            ) : null}
          </div>
        </article>
        {/* ٨ — دقة المال معلنة (قراءة). */}
        <article className="micro-setting-row">
          <span className="micro-setting-icon">
            <CircleDollarSign aria-hidden="true" />
          </span>
          <div>
            <h2>دقة المبالغ</h2>
            <p>
              تُسجَّل المبالغ في Micro وتُعرض بمنزلتين عشريتين، وبثلاث منازل حين يقتضي المبلغ ذلك (0.650 دينار
              مثلاً). ويُقرَّب ما زاد إلى أقرب قرش.
            </p>
          </div>
        </article>
        {/* ٩ — الأشد تدميرًا أخيرًا: بوابة «ابدأ من جديد» — تصدير مُتحقق ثم تأكيد
            مزدوج؛ الفشل يوقف كل شيء. */}
        {resetFlow.phase === "idle" || resetFlow.phase === "done" ? (
          <StorageRow
            icon={RotateCcw}
            title="امسح بيانات المشروع"
            text="يمسح بيانات المشروع من هذا الجهاز ومن الخادم بعد حفظ نسخة منها. يبقى المشروع واسمه، ولا يشمل المسح السوق ولا التوصيل. يمكنك استرجاع بيانات المشروع من نسخة الخادم التي نُزّلت إلى جهازك."
            actionLabel="ابدأ"
            label="بدء مسح بيانات المشروع"
            disabled={isWorking}
            onClick={() => void startResetFlow()}
          />
        ) : null}
        {resetFlow.phase === "exporting" ? (
          <p className="micro-save-note" role="status">
            جارٍ إنشاء نسخة احتياطية من بيانات الجهاز والخادم… لم يُمسح شيء بعد.
          </p>
        ) : null}
        {resetFlow.phase === "confirm" ? (
          <section className="micro-import-preview" aria-live="polite">
            <span className="micro-overline">
              <RotateCcw aria-hidden="true" /> تأكيد المسح
            </span>
            <h2>النسخة الاحتياطية جاهزة</h2>
            {phoneOnlyReset ? (
              /* تصحيح ت4: لا مشروع على السيرفر — المسح محصور في هذا الهاتف،
               * فالتأكيد عبارة ثابتة لا يعمل الزر قبل كتابتها حرفياً. */
              <p>
                نُزّل الملف إلى جهازك (micro-local-
                {businessDateFromTimestamp(lastExport) ?? ""}.json). لا يوجد مشروع لك على الخادم، والمسح يشمل
                هذا الهاتف وحده. لتأكيد المسح اكتب العبارة «{PHONE_WIPE_CONFIRM_PHRASE}» في الحقل أدناه —
                ليُتاح زر المسح.
              </p>
            ) : (
              <p>
                نُزّل الملف إلى جهازك (micro-local-
                {businessDateFromTimestamp(lastExport) ?? ""}.json). لتأكيد مسح بيانات المشروع اكتب اسم مشروعك
                في الحقل أدناه.
              </p>
            )}
            <label className="micro-field">
              <span>
                {phoneOnlyReset ? `اكتب «${PHONE_WIPE_CONFIRM_PHRASE}» للتأكيد` : "اكتب اسم المشروع للتأكيد"}
              </span>
              <input
                value={resetNameConfirmation}
                onChange={event => setResetNameConfirmation(event.target.value)}
                placeholder={phoneOnlyReset ? PHONE_WIPE_CONFIRM_PHRASE : "اسم المشروع"}
              />
            </label>
            {phoneOnlyReset ? (
              <p className="micro-field-error">
                ستُمسح جميع بيانات Micro من هذا الهاتف: ملف المشروع وبياناتك الشخصية والتفضيلات وحسابات
                التكلفة والمسودات. الملف الذي نُزّل إلى جهازك هو نسختك الوحيدة.
              </p>
            ) : (
              <p className="micro-field-error">
                ستُمسح بيانات المشروع من الخادم ومن هذا الجهاز: الطلبات والحركات المالية والصناديق والمخزون
                والتقديرات والمسودات. يبقى المشروع واسمه، ولا يشمل المسح السوق ولا التوصيل. يمكنك استرجاع
                بيانات المشروع من نسخة الخادم التي نُزّلت إلى جهازك، والملفان اللذان نُزّلا إليه هما نسختك
                الوحيدة.
              </p>
            )}
            <div className="micro-form-actions">
              <Button
                action="secondary"

                disabled={isWorking}
                onClick={() => setResetFlow({ phase: "idle" })}
              >
                رجوع دون مسح
              </Button>
              <Button
                action="destructive"

                disabled={
                  isWorking ||
                  (phoneOnlyReset
                    ? resetNameConfirmation.trim() !== PHONE_WIPE_CONFIRM_PHRASE
                    : resetNameConfirmation.trim().length === 0)
                }
                onClick={() => void confirmReset()}
              >
                {isWorking ? "جارٍ المسح…" : "امسح بيانات المشروع"}
              </Button>
            </div>
          </section>
        ) : null}
        {resetFlow.phase === "phonePending" ? (
          <section className="micro-import-preview" aria-live="polite">
            <span className="micro-overline">
              <RotateCcw aria-hidden="true" /> لم يكتمل المسح من الهاتف
            </span>
            <h2>مُسحت بيانات المشروع من الخادم، ولم يكتمل المسح من هذا الهاتف.</h2>
            <p>مُسحت البيانات من الخادم. أعد المحاولة لإكمال المسح من هذا الهاتف.</p>
            <div className="micro-form-actions">
              <Button action="secondary" disabled={isWorking} onClick={() => void retryPhoneCleanup()}>
                إكمال المسح من الهاتف
              </Button>
            </div>
          </section>
        ) : null}
        {notice?.section === "storage" ? <FeedbackNote kind={notice.kind} word={notice.text} /> : null}
      </section>
    </details>
  );
}

function StorageRow({
  icon: Icon,
  title,
  text,
  actionLabel,
  label,
  disabled,
  onClick,
}: {
  icon: typeof Download;
  title: string;
  text: string;
  actionLabel: string;
  label: string;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <article className="micro-setting-row">
      <span className="micro-setting-icon">
        <Icon aria-hidden="true" />
      </span>
      <div>
        <h2>{title}</h2>
        <p>{text}</p>
      </div>
      <Button
        action="secondary"

        disabled={disabled}
        onClick={onClick}
        aria-label={label}
      >
        <Icon aria-hidden="true" />
        {actionLabel}
      </Button>
    </article>
  );
}
