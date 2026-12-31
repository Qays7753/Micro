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
          <small>تصدير واستيراد حساس؛ راجع الملف قبل استبدال بيانات الجهاز.</small>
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
            <h2>بياناتك على هذا الجهاز</h2>
            <p>لا توجد مزامنة سحابية أو تسجيل دخول أو نسخة احتياطية تلقائية هنا.</p>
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
          title={lastExport ? "حفظ نسخة مُتحقق" : "حفظ نسخة احتياطية"}
          text={
            lastExport
              ? `آخر ملف نسخة جرى تجهيزه: ${
                  /* R2 (M-05/X3): تاريخ العرض من اللحظة المخزنة عبر عقد وقت الأعمال.
                   * S02-B (عقد ٠٤٤ B2/U044-P03): صدق النتيجة — تجهيز الملف وطلب حفظه،
                   * لا ادعاء حفظ خارجي مؤكد من المتصفح. */
                  formatLocalDate(businessDateFromTimestamp(lastExport)) ?? lastExport.slice(0, 10)
                } — التحقق دورة كاملة قبل إعلان الجهوزية، وتأكيد حفظه خارج الجهاز منك أنت.`
              : "ينشئ ملف نسخة مُتحققًا منه لبياناتك الحالية على هذا الجهاز، دون أسرار أو مفاتيح."
          }
          actionLabel="حفظ نسخة"
          label="حفظ نسخة"
          disabled={isWorking}
          onClick={exportLocal}
        />
        {/* M-32 (أمر حماية البيانات 26/12/2026): زر مستقل «نزّل نسخة من
         * بيانات مشروعك» — تصدير الخادم الموجود بلا مسح وبلا خطوة بعده؛
         * يظهر فقط لمن له مشروع مانج على الخادم، والجملة تحته صادقة:
         * للاحتفاظ فقط لا استعادة داخل Micro في هذا الإصدار. */}
        {hasServerManageProject ? (
          <StorageRow
            icon={CloudDownload}
            title="نزّل نسخة من بيانات مشروعك"
            text="للاحتفاظ فقط. لا يمكن استعادتها داخل Micro حالياً."
            actionLabel="نزّل نسخة"
            label="نزّل نسخة من بيانات مشروعك"
            disabled={isWorking}
            onClick={downloadManageServerCopy}
          />
        ) : null}
        {/* S18 (DOC-027 / SDF-068 — عقد ٠٤٤ B1-5): مساعدة مسماة قابلة للتركيز
            «عن النسخ الاحتياطي» — native details/summary (اسم ظاهر + تركيز
            بلوحة المفاتيح)؛ الأثر المهم (الاستبدال وحماية الموجود) يبقى ظاهرًا
            في موضعه خارج المساعدة ولا يختبئ خلفها. */}
        <details className="micro-decision-layer">
          <summary className="micro-decision-layer-summary">
            <span>
              <b>عن النسخ الاحتياطي</b>
              <small>ما الملف، وكيف يختلف عن المزامنة، وخصوصيته.</small>
            </span>
            <strong>افتح المساعدة</strong>
          </summary>
          <section className="micro-settings-list">
            <article className="micro-setting-row">
              <span className="micro-setting-icon">
                <Shield aria-hidden="true" />
              </span>
              <div>
                <h2>الملف ملكك وبيده أنت</h2>
                <p>
                  «حفظ نسخة احتياطية» يجهّز ملفًا واحدًا يُنزَّل إلى جهازك؛ حفظه خارج التطبيق في مكان آمن
                  مسؤوليتك أنت — تجهيز الملف لا يعني حُفظه. لا توجد مزامنة سحابية ولا نسخ تلقائي على خادم؛
                  النقل بين الأجهزة يدوي بهذا الملف.
                </p>
                <p>
                  الملف يحتوي بيانات مشروعك؛ احتفظ به لنفسك. استبدال بيانات الجهاز بالاستعادة يمر دائمًا
                  بمعاينة أثرها وتأكيدها، وتُحفظ نسخة رجوع من بياناتك الحالية قبل أي استبدال.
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
            <h2>لم نغير بياناتك بعد</h2>
            <p>
              الملف صادر في <DateTimeValue value={preview.summary.exportedAt} /> ويحتوي على:
            </p>
            <ul>
              <li>{preview.summary.profile ? "ملف نشاط واحد" : "لا يحتوي ملف نشاط"}</li>
              <li>{preview.summary.ownerProfile ? "هوية مالك محلية" : "لا يحتوي هوية مالك"}</li>
              <li>
                {preview.summary.preferences ? "تفضيل مظهر وطريقة عمل محفوظ" : "لا يحتوي تفضيلًا محفوظًا"}
              </li>
              <li>
                <IntegerValue value={preview.summary.costEstimates} className="micro-inline-number" /> حساب
                تكلفة محفوظ
              </li>
              <li>
                <IntegerValue value={preview.summary.commandReceipts} className="micro-inline-number" /> إيصال
                أوامر (دليل استرداد)
              </li>
            </ul>
            <p className="micro-field-error">
              التأكيد سيستبدل البيانات المحلية الحالية بهذا الملف. لا توجد استعادة تلقائية بعد الضغط.
            </p>
            {/* MNG-LOCAL-04 (إصلاح النتيجة المفتوحة 2026-11-23 — WS-254/DOC-044):
             * التسمية الصادقة لقدر بصمة SHA-256 المضمّنة عند لحظة قرار الثقة
             * نفسها (معاينة الاستيراد)، لا في إشعار التصدير وحده — التحقق يكشف
             * التلف العرضي فقط ولا يثبت مصدر الملف أو أصالته أمام طرف آخر:
             * لا توقيعًا رقميًّا ولا مفتاحًا مستقلًا في هذا الإصدار. */}
            <p>
              التحقق من الملف (بصمة التكامل والعدادات) يكشف التلف العرضي عند النقل أو التخزين فقط، ولا يثبت
              مصدر الملف أو أصالته — لا توقيعًا رقميًّا في هذا الإصدار؛ لا تستعِد ملفًا إلا من مصدرك الموثوق.
            </p>
            {/* ٥.٧: معاينة الاستعادة تعرض ما سيُستبدل — أرقامك الحالية مقابل محتوى الملف. */}
            {currentSummary ? (
              <p>
                {/* M6.1 (المرحلة ٦): العائلات الخمس الباقية هي محتوى الاستبدال —
                    لا محافظ ولا طلبات ولا أحداث في المخزن المحلي بعد جرد الحذف. */}
                <b>ما سيُستبدل من بياناتك الحالية:</b> {currentSummary.profile ? "ملف نشاط" : "بلا ملف نشاط"}{" "}
                · {currentSummary.ownerProfile ? "هوية مالك" : "بلا هوية مالك"} ·{" "}
                {currentSummary.preferences ? "تفضيلات محفوظة" : "بلا تفضيلات"} ·{" "}
                {currentSummary.costEstimates} حساب تكلفة · {currentSummary.commandReceipts} إيصال أوامر.
              </p>
            ) : null}
            {/* EXE-014 (DATA-001 / AUD-NEW-09): الاستثناءات المقصودة تُفصح في
                المعاينة بوضوح — تبقى خارج الاستبدال ولا تتحول لبيانات مالية
                مستعادة دون قرار. */}
            <p className="micro-local-truth">
              يبقى خارج الاستبدال: رمز القفل المحلي وحماية هذا الجهاز، ومسودات النماذج غير المُسلّمة — تُحفظ
              كما هي وتُعرض عند فتح نماذجها.
            </p>
            <p className="micro-local-truth">
              قبل الاستبدال تُنشأ نسخة احتياطية مُتحقّقة من بياناتك الحالية وتظهر هنا للتنزيل فور نجاح
              الاستعادة — لا استبدال بلا طريق رجوع.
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
                لقطة ما قبل آخر استبدال — جُهزت <DateTimeValue value={rollbackStatus.createdAt} /> وصمدت
                لإعادة التحميل؛ نزّلها خارج الجهاز للاطمئنان، أو استرجعها بمراجعة وتأكيد كاملين.
              </small>
            </div>
            <div className="micro-setting-row-actions">
              <Button action="secondary" onClick={downloadRestoreBackup}>
                <Download aria-hidden="true" /> نزّلها
              </Button>
              <Button action="secondary" disabled={isWorking} onClick={() => void startRollbackRestore()}>
                <RotateCcw aria-hidden="true" /> استرجعها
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
                    ? "مفعّل — سطر هادئ في الشاشة الرئيسية بعد 7 أيام من آخر تصدير مُتحقق."
                    : "مطفأ — لن يظهر سطر التذكير؛ تصديرك وعمر نسختك يبقيان كما هما في الإعدادات."}
                </p>
                <button
                  className="micro-text-action"
                  type="button"
                  disabled={isWorking}
                  onClick={onToggleBackupReminder}
                >
                  {backupReminder ? "أطفئ التذكير" : "فعّل التذكير"}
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
            <h2>تقرير التشخيص المحلي</h2>
            <p>
              سجل حوادث محدود الحجم على هذا الجهاز فقط — معرّف حادثة وقالب مسار ورمز خطأ فقط؛ بلا أسماء أو
              مبالغ أو رموز قفل؛ ولا يُرسل شيءًا تلقائيًا أبدًا.
            </p>
            <Button
              action="secondary"

              onClick={() => void copyDiagnosticReport()}
            >
              <FileCheck2 aria-hidden="true" /> نسخ التقرير المحلي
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
            <h2>دقة المال: قرشان للدينار</h2>
            <p>
              كل مبلغ في Micro يُدخل ويُحسب ويُعرض بمنزلتين عشريتين (القرش) — سعر البيع والتكلفة والمصروف
              والتصدير سواء. الثمن بثلاث منزلات يُدخل بقيمة القرش المقرّبة عند الكتابة، بلا قيم نصف قرش ولا
              وحدتين مختلفتين.
            </p>
          </div>
        </article>
        {/* ٩ — الأشد تدميرًا أخيرًا: بوابة «ابدأ من جديد» — تصدير مُتحقق ثم تأكيد
            مزدوج؛ الفشل يوقف كل شيء. */}
        {resetFlow.phase === "idle" || resetFlow.phase === "done" ? (
          <StorageRow
            icon={RotateCcw}
            title="امسح بيانات المشروع"
            text="يمسح بيانات هذا المشروع على هذا الجهاز وعلى الخادم بعد نسخة احتياطية مُتحقق منها إلزاميًا. المشروع واسمه يبقيان، ولا يشمل المسح السوق ولا التوصيل، ولا يمكن استعادة البيانات داخل مايكرو بعدها."
            actionLabel="ابدأ"
            label="بدء مسار المشروع الجديد"
            disabled={isWorking}
            onClick={() => void startResetFlow()}
          />
        ) : null}
        {resetFlow.phase === "exporting" ? (
          <p className="micro-save-note" role="status">
            جارٍ إنشاء نسخة احتياطية مُتحقق منها والتحقق منها (بيانات الجهاز وبيانات مانج على الخادم)… لم يُمس
            أي شيء بعد.
          </p>
        ) : null}
        {resetFlow.phase === "confirm" ? (
          <section className="micro-import-preview" aria-live="polite">
            <span className="micro-overline">
              <RotateCcw aria-hidden="true" /> بوابة البدء من جديد
            </span>
            <h2>النسخة الاحتياطية جاهزة ومُتحقق منها</h2>
            {phoneOnlyReset ? (
              /* تصحيح ت4: لا مشروع على السيرفر — المسح محصور في هذا الهاتف،
               * فالتأكيد عبارة ثابتة لا يعمل الزر قبل كتابتها حرفياً. */
              <p>
                حُمّل الملف إلى جهازك (micro-local-
                {businessDateFromTimestamp(lastExport) ?? ""}.json). لا يوجد مشروع لك على الخادم، والمسح يشمل
                هذا الهاتف وحده. لتأكيد المسح اكتب العبارة «{PHONE_WIPE_CONFIRM_PHRASE}» في الحقل أدناه — لا
                يعمل الزر قبل كتابتها.
              </p>
            ) : (
              <p>
                حُمّل الملف إلى جهازك (micro-local-
                {businessDateFromTimestamp(lastExport) ?? ""}.json). لتأكيد مسح بيانات المشروع اكتب اسم مشروعك
                في الحقل أدناه — يتأكد الخادم من الاسم نفسه قبل أي مسح.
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
                سيُمسح كل شيء من هذا الهاتف: ملف النشاط وهوية المالك والتفضيلات وحسابات التكلفة ومسودات
                النماذج غير المُسلّمة. لا يوجد مشروع على الخادم فلا يُمس منه شيء، ولا يمكن استعادة البيانات
                داخل مايكرو بعدها. الملف المحمّل إلى جهازك نسختك الوحيدة.
              </p>
            ) : (
              <p className="micro-field-error">
                تُمسح بيانات هذا المشروع على الخادم وعلى هذا الجهاز: الطلبات والأحداث المالية والمحافظ
                والمخزون والتقديرات، مع مسودات النماذج غير المُسلّمة. المشروع واسمه يبقيان، ولا يشمل المسح
                السوق ولا التوصيل، ولا يمكن استعادة البيانات داخل مايكرو بعدها. الملفان المحمّلان (الجهاز
                والخادم) نسختك الوحيدة.
              </p>
            )}
            <div className="micro-form-actions">
              <Button
                action="secondary"

                disabled={isWorking}
                onClick={() => setResetFlow({ phase: "idle" })}
              >
                إلغاء — بياناتي تبقى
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
              <RotateCcw aria-hidden="true" /> بقي تنظيف هذا الهاتف
            </span>
            <h2>مُسحت بيانات المشروع، وبقي تنظيف هذا الهاتف.</h2>
            <p>بيانات المشروع على الخادم مُسحت. أعد المحاولة لتنظيف هذا الهاتف وحده — لا يُعاد مسح الخادم.</p>
            <div className="micro-form-actions">
              <Button action="secondary" disabled={isWorking} onClick={() => void retryPhoneCleanup()}>
                أعد محاولة تنظيف هذا الهاتف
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
