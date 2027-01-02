/**
 * أمر «استرجاع المشروع» (1/1/2027): سطر «استرجاع نسخة من بيانات مشروعك»
 * ومعاينة الملف وتأكيده وتقدّمه ونتيجته — في موضع زر التنزيل نفسه داخل قسم
 * «النسخ الاحتياطي والاستعادة»، وبالمكونات الموجودة فقط: صف الإعداد نفسه
 * (StorageRow)، وبطاقة المعاينة نفسها (micro-import-preview)، والأزرار
 * والملاحظات من primitives. الصفحة تبقى الموزّع (الحالة من useProjectRestore
 * في Settings.tsx) وتمرّر المتحكم خصائص.
 *
 * ف37 (أمر «أقسام خارج نماذج المال» 2/1/2027): المعاينة أولاً دائماً. إن كان
 * في المشروع بيانات فالبطاقة تشرح الترتيب المسمّى (نسخة من البيانات الحالية،
 * ثم مسح، ثم استرجاع) وتقول «المسح نهائي» قبل الزر، وتطلب اسم المشروع
 * للتأكيد كما في «امسح بيانات المشروع». أثناء الترتيب تُعرض الخطوات الثلاث
 * باسمها وحالتها. وإن فشل الاسترجاع بعد المسح تُقال الحقيقة مع طريق العودة
 * بالنسخة التي أُخذت قبل المسح.
 *
 * الترتيب: أقل تدميراً أولاً — لا شيء يُكتب قبل زر التأكيد في المعاينة،
 * والمعاينة تعرض ما في الملف بأرقامه وما سيحدث عند التأكيد.
 */
import { CheckCircle2, CloudUpload, FileCheck2 } from "lucide-react";
import { useState, type RefObject } from "react";
import { DateTimeValue, IntegerValue, MoneyValue } from "@/components/presentation/DisplayValue";
import { Button, FeedbackNote } from "@/components/primitives";
import { t } from "@/application/profile/strings";
import {
  type ProjectRestoreController,
  type ProjectRestoreFlow,
  REPLACE_STEPS,
  RESTORE_INTERRUPTED_MESSAGE,
  RESTORE_UNCERTAIN_MESSAGE,
  type ReplaceStep,
} from "./useProjectRestore";

const RESTORE_ROW_TITLE = t("pf.restore.row_title");
const RESTORE_ROW_TEXT = t("pf.restore.row_text");
const RESTORE_ROW_ACTION = t("pf.restore.row_action");
const RESTORE_PREVIEWING_MESSAGE = t("pf.restore.previewing");
const RESTORE_REVIEW_OVERLINE = t("pf.restore.review_overline");
const RESTORE_NOT_EMPTY_MESSAGE = t("pf.restore.not_empty");
const RESTORE_CONFIRM_WARNING = t("pf.restore.confirm_warning");
const RESTORE_CONFIRM_LABEL = "استرجاع";
const RESTORE_RESTORING_MESSAGE = t("pf.restore.restoring");
const RESTORE_DONE_TITLE = t("pf.restore.done_title");
const RESTORE_DONE_MESSAGE = t("pf.restore.done_message");
const RESTORE_RETRY_LABEL = t("pf.restore.retry");
const WIPE_NAME_LABEL = "اكتب اسم المشروع للتأكيد";
const NOTHING_WIPED_TITLE = "لم يُمسح شيء";
const STEP_LABELS: Record<ReplaceStep, string> = {
  copy: t("pf.restore.step_copy"),
  wipe: t("pf.restore.step_wipe"),
  restore: t("pf.restore.step_restore"),
};
const STEP_DONE = t("pf.restore.step_done");

const BOX_LABELS: Record<string, string> = {
  cash: t("pf.restore.box_cash"),
  account: t("pf.restore.box_account"),
};

function boxLabel(kind: string): string {
  return BOX_LABELS[kind] ?? kind;
}

type Preview = Extract<ProjectRestoreFlow, { phase: "preview" }>["preview"];

/** صف الاسترجاع مع زر اختيار الملف — يظهر في كل حالة ما عدا البطاقات. */
function RestoreRow({
  controller,
  inputRef,
  disabled,
  note,
}: {
  controller: ProjectRestoreController;
  inputRef: RefObject<HTMLInputElement | null>;
  disabled: boolean;
  note: string | null;
}) {
  return (
    <>
      <article className="micro-setting-row" data-testid="project-restore-row">
        <span className="micro-setting-icon">
          <CloudUpload aria-hidden="true" />
        </span>
        <div>
          <h2>{RESTORE_ROW_TITLE}</h2>
          <p>{RESTORE_ROW_TEXT}</p>
          {/* الزر تحت النص لا بجانبه (نمط صف «تقرير الأعطال» نفسه): بجانبه ضاق
           * عمود النص إلى 46 بكسل عند عرض 360، فصار كلمة في كل سطر. */}
          <Button
            action="secondary"
            disabled={disabled}
            onClick={() => inputRef.current?.click()}
            aria-label={RESTORE_ROW_ACTION}
          >
            <CloudUpload aria-hidden="true" />
            {RESTORE_ROW_ACTION}
          </Button>
          {note !== null ? <FeedbackNote kind="error" word={note} /> : null}
        </div>
      </article>
      <input
        ref={inputRef}
        className="micro-visually-hidden"
        type="file"
        accept="application/json,.json"
        data-testid="project-restore-file-input"
        onChange={event => void controller.chooseFile(event)}
      />
    </>
  );
}

export function SettingsProjectRestoreSection({
  controller,
  inputRef,
}: {
  controller: ProjectRestoreController;
  inputRef: RefObject<HTMLInputElement | null>;
}) {
  const { flow } = controller;
  if (
    flow.phase === "idle" ||
    flow.phase === "refused" ||
    flow.phase === "failed" ||
    flow.phase === "uncertain"
  ) {
    const note =
      flow.phase === "refused" || flow.phase === "failed"
        ? flow.message
        : flow.phase === "uncertain"
          ? RESTORE_UNCERTAIN_MESSAGE
          : null;
    return <RestoreRow controller={controller} inputRef={inputRef} disabled={false} note={note} />;
  }
  if (flow.phase === "previewing") {
    return (
      <>
        <RestoreRow controller={controller} inputRef={inputRef} disabled note={null} />
        <p className="micro-save-note" role="status" data-testid="project-restore-previewing">
          {RESTORE_PREVIEWING_MESSAGE}
        </p>
      </>
    );
  }
  if (
    flow.phase === "preview" ||
    flow.phase === "restoring" ||
    flow.phase === "interrupted" ||
    flow.phase === "done"
  ) {
    return <RestoreCard flow={flow} controller={controller} />;
  }
  return <SettingsProjectReplaceStatus flow={flow} controller={controller} />;
}

/** ما في الملف بأرقامه — أعلى كل بطاقة معاينة (المشروع الفارغ وغيره). */
function FileSummary({ preview }: { preview: Preview }) {
  return (
    <>
      <p>
        اسم المشروع: <b>{preview.projectName}</b>. تاريخ الملف:{" "}
        <DateTimeValue value={preview.exportedAt ?? ""} />
      </p>
      <ul>
        <li>
          <IntegerValue value={preview.counts.operations} className="micro-inline-number" /> عملية
        </li>
        <li>
          <IntegerValue value={preview.counts.orders} className="micro-inline-number" /> طلب
        </li>
        <li>
          <IntegerValue value={preview.counts.products} className="micro-inline-number" /> منتج
        </li>
        <li>
          <IntegerValue value={preview.counts.people} className="micro-inline-number" /> شخص
        </li>
      </ul>
      <p>
        <b>أرصدة الصناديق:</b>{" "}
        {preview.boxes.map((box, index) => (
          <span key={box.kind}>
            {index > 0 ? " · " : ""}
            {boxLabel(box.kind)} <MoneyValue minor={box.balanceFils} />
          </span>
        ))}
      </p>
    </>
  );
}

/** ف37: الخطوات الثلاث المسمّاة — التامة بعلامة، والجارية بحالة، والباقية ساكنة. */
function ReplaceSteps({ current, done }: { current: ReplaceStep; done: readonly ReplaceStep[] }) {
  const currentIndex = REPLACE_STEPS.indexOf(current);
  return (
    <ol className="micro-restore-steps" data-testid="project-restore-steps">
      {REPLACE_STEPS.map((step, index) => {
        const state = done.includes(step) ? "done" : index === currentIndex ? "active" : "waiting";
        return (
          <li key={step} data-testid={`project-restore-step-${step}`} data-state={state}>
            <span className="micro-restore-steps__mark" aria-hidden="true">
              {state === "done" ? <CheckCircle2 /> : null}
            </span>
            <span>
              {STEP_LABELS[step]}
              {state === "done" ? ` — ${STEP_DONE}` : null}
            </span>
            {state === "active" ? (
              <span className="micro-save-note" role="status">
                {RESTORE_RESTORING_MESSAGE}
              </span>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}

/** ف37: المعاينة فوق مشروع فيه بيانات — الترتيب و«نهائي» ثم الاسم ثم الزر. */
function ReplaceConfirmCard({
  flow,
  controller,
}: {
  flow: Extract<ProjectRestoreFlow, { phase: "preview" }>;
  controller: ProjectRestoreController;
}) {
  const [confirmName, setConfirmName] = useState("");
  return (
    <section className="micro-import-preview" aria-live="polite" data-testid="project-replace-preview">
      <span className="micro-overline">
        <FileCheck2 aria-hidden="true" /> {RESTORE_REVIEW_OVERLINE}
      </span>
      <h2>لم تتغير بياناتك بعد</h2>
      <FileSummary preview={flow.preview} />
      <p>يتحقق Micro من سلامة الملف، ولا يمكنه التحقق من مصدره. لا تستعِد إلا ملفاً حفظته بنفسك.</p>
      <p>{RESTORE_NOT_EMPTY_MESSAGE}</p>
      <p className="micro-field-error" data-testid="project-restore-replace-final">
        {t("pf.restore.replace_final")}
      </p>
      <label className="micro-field">
        <span>{WIPE_NAME_LABEL}</span>
        <input
          value={confirmName}
          placeholder="اسم المشروع"
          autoComplete="off"
          data-testid="project-restore-replace-name"
          onChange={event => setConfirmName(event.target.value)}
        />
      </label>
      <div className="micro-form-actions">
        <Button action="secondary" onClick={controller.cancel}>
          رجوع
        </Button>
        <Button
          action="destructive"
          disabled={confirmName.trim().length === 0}
          data-testid="project-restore-replace-button"
          onClick={() => void controller.replace(confirmName.trim())}
        >
          {t("pf.restore.replace_button")}
        </Button>
      </div>
    </section>
  );
}

/** ف37: زرا ما بعد المسح — إعادة استرجاع الملف، أو العودة بالنسخة السابقة. */
function AfterWipeActions({ controller }: { controller: ProjectRestoreController }) {
  return (
    <div className="micro-form-actions">
      <Button
        action="secondary"
        onClick={() => void controller.restoreSavedCopy()}
        data-testid="project-restore-return-copy"
      >
        {t("pf.restore.wiped_return_button")}
      </Button>
      <Button
        action="commit"
        onClick={() => void controller.retryAfterWipe()}
        data-testid="project-restore-retry-file"
      >
        {t("pf.restore.wiped_retry_button")}
      </Button>
    </div>
  );
}

function SavedCopyFileName({ fileName }: { fileName: string }) {
  return (
    <p dir="ltr" className="micro-restore-file-name" data-testid="project-restore-saved-copy">
      {fileName}
    </p>
  );
}

function RestoreCard({
  flow,
  controller,
}: {
  flow: Extract<ProjectRestoreFlow, { phase: "preview" | "restoring" | "interrupted" | "done" }>;
  controller: ProjectRestoreController;
}) {
  const preview = flow.preview;
  if (flow.phase === "done") {
    return (
      <section className="micro-import-preview" aria-live="polite" data-testid="project-restore-done">
        <span className="micro-overline">
          <FileCheck2 aria-hidden="true" /> {RESTORE_DONE_TITLE}
        </span>
        <h2>{RESTORE_DONE_TITLE}</h2>
        <p>
          {RESTORE_DONE_MESSAGE} تاريخ الملف: <DateTimeValue value={preview.exportedAt ?? ""} />
        </p>
        <div className="micro-form-actions">
          <Button action="secondary" onClick={controller.dismiss}>
            تم
          </Button>
        </div>
      </section>
    );
  }
  if (flow.phase === "restoring" || flow.phase === "interrupted") {
    return (
      <section className="micro-import-preview" aria-live="polite" data-testid="project-restore-restoring">
        <span className="micro-overline">
          <CloudUpload aria-hidden="true" /> {preview.projectName}
        </span>
        {flow.phase === "restoring" ? (
          <p className="micro-save-note" role="status">
            {RESTORE_RESTORING_MESSAGE}
          </p>
        ) : (
          <>
            <FeedbackNote kind="error" word={RESTORE_INTERRUPTED_MESSAGE} />
            <div className="micro-form-actions">
              <Button action="secondary" onClick={controller.cancel}>
                إلغاء
              </Button>
              <Button action="commit" onClick={() => void controller.retry()}>
                {RESTORE_RETRY_LABEL}
              </Button>
            </div>
          </>
        )}
      </section>
    );
  }
  // المعاينة: ما في الملف بأرقامه، ثم ما يحدث عند التأكيد.
  if (!preview.canRestore) return <ReplaceConfirmCard flow={flow} controller={controller} />;
  return (
    <section className="micro-import-preview" aria-live="polite" data-testid="project-restore-preview">
      <span className="micro-overline">
        <FileCheck2 aria-hidden="true" /> {RESTORE_REVIEW_OVERLINE}
      </span>
      <h2>لم تتغير بياناتك بعد</h2>
      <FileSummary preview={preview} />
      <p>يتحقق Micro من سلامة الملف، ولا يمكنه التحقق من مصدره. لا تستعِد إلا ملفاً حفظته بنفسك.</p>
      <p className="micro-field-error">{RESTORE_CONFIRM_WARNING}</p>
      <div className="micro-form-actions">
        <Button action="secondary" onClick={controller.cancel}>
          إلغاء
        </Button>
        <Button action="commit" onClick={() => void controller.confirm()}>
          {RESTORE_CONFIRM_LABEL}
        </Button>
      </div>
    </section>
  );
}

/** ف37: بطاقات ما بعد المعاينة فوق بيانات — الجاري، والفشل قبل المسح، وما بعد المسح. */
export function SettingsProjectReplaceStatus({
  flow,
  controller,
}: {
  flow: ProjectRestoreFlow;
  controller: ProjectRestoreController;
}) {
  if (flow.phase === "replacing") {
    return (
      <section className="micro-import-preview" aria-live="polite" data-testid="project-restore-replacing">
        <span className="micro-overline">
          <CloudUpload aria-hidden="true" /> {flow.preview.projectName}
        </span>
        <ReplaceSteps current={flow.step} done={flow.done} />
      </section>
    );
  }
  if (flow.phase === "replaceFailed") {
    return (
      <section
        className="micro-import-preview"
        aria-live="polite"
        data-testid="project-restore-replace-failed"
      >
        <h2>{NOTHING_WIPED_TITLE}</h2>
        <FeedbackNote kind="error" word={flow.message} />
        <div className="micro-form-actions">
          <Button action="secondary" onClick={controller.cancel}>
            رجوع
          </Button>
          <Button
            action="commit"
            disabled={flow.confirmName.length === 0}
            onClick={() => void controller.replace(flow.confirmName)}
          >
            {RESTORE_RETRY_LABEL}
          </Button>
        </div>
      </section>
    );
  }
  if (flow.phase === "replaceInterrupted") {
    return (
      <section
        className="micro-import-preview"
        aria-live="polite"
        data-testid="project-restore-replace-interrupted"
      >
        <FeedbackNote kind="error" word={t("pf.restore.replace_interrupted")} />
        <SavedCopyFileName fileName={flow.copyFileName} />
        <AfterWipeActions controller={controller} />
      </section>
    );
  }
  if (flow.phase === "wipedRestoreFailed") {
    return (
      <section className="micro-import-preview" aria-live="polite" data-testid="project-restore-wiped-failed">
        <h2>{t("pf.restore.wiped_title")}</h2>
        <FeedbackNote kind="error" word={flow.message} />
        <p>{t("pf.restore.wiped_message")}</p>
        <SavedCopyFileName fileName={flow.copyFileName} />
        <AfterWipeActions controller={controller} />
      </section>
    );
  }
  return null;
}
