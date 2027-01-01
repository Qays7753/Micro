/**
 * أمر «استرجاع المشروع» (1/1/2027): سطر «استرجاع نسخة من بيانات مشروعك»
 * ومعاينة الملف وتأكيده وتقدّمه ونتيجته — في موضع زر التنزيل نفسه داخل قسم
 * «البيانات والنسخ الاحتياطي»، وبالمكونات الموجودة فقط: صف الإعداد نفسه
 * (StorageRow)، وبطاقة المعاينة نفسها (micro-import-preview)، والأزرار
 * والملاحظات من primitives. الصفحة تبقى الموزّع (الحالة من useProjectRestore
 * في Settings.tsx) وتمرّر المتحكم خصائصاً.
 *
 * الترتيب: أقل تدميراً أولاً — لا شيء يُكتب قبل زر «استرجاع» في المعاينة،
 * والمعاينة تعرض ما في الملف بأرقامه وما سيحدث عند التأكيد.
 */
import { CloudUpload, FileCheck2 } from "lucide-react";
import type { RefObject } from "react";
import { DateTimeValue, IntegerValue, MoneyValue } from "@/components/presentation/DisplayValue";
import { Button, FeedbackNote } from "@/components/primitives";
import type { ProjectRestoreController, ProjectRestoreFlow } from "./useProjectRestore";
import { RESTORE_INTERRUPTED_MESSAGE, RESTORE_UNCERTAIN_MESSAGE } from "./useProjectRestore";

export const RESTORE_ROW_TITLE = "استرجاع نسخة من بيانات مشروعك";
export const RESTORE_ROW_TEXT =
  "إن مسحت بيانات مشروعك أو بدأت من جديد، اختر ملف النسخة التي نزّلتها ليعود مشروعك كما كان.";
export const RESTORE_ROW_ACTION = "اختر ملف النسخة";
export const RESTORE_PREVIEWING_MESSAGE = "جارٍ فحص الملف… لم تتغير بياناتك.";
export const RESTORE_REVIEW_OVERLINE = "ملف النسخة جاهز للمراجعة";
export const RESTORE_REVIEW_TITLE = "لم تتغير بياناتك بعد";
export const RESTORE_NOT_EMPTY_MESSAGE =
  "مشروعك الحالي فيه بيانات، لذلك لا يمكن الاسترجاع الآن. احفظ نسخة منها وامسح بيانات المشروع أولاً، ثم أعد المحاولة.";
export const RESTORE_CONFIRM_WARNING =
  "عند التأكيد، تُكتب بيانات هذا الملف في مشروعك الفارغ، ويعود كل رصيد ودين وطلب كما كان في تاريخ الملف.";
export const RESTORE_CONFIRM_LABEL = "استرجاع";
export const RESTORE_RESTORING_MESSAGE = "جارٍ الاسترجاع… لا تغلق التطبيق حتى تكتمل العملية.";
export const RESTORE_DONE_TITLE = "اكتمل الاسترجاع";
export const RESTORE_DONE_MESSAGE = "عاد مشروعك كما كان في نسخة الملف. راجع أرصدتك في الشاشة الرئيسية.";
export const RESTORE_RETRY_LABEL = "أعد المحاولة";

const BOX_LABELS: Record<string, string> = { cash: "النقدي", account: "الحساب" };

function boxLabel(kind: string): string {
  return BOX_LABELS[kind] ?? kind;
}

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
          {note !== null ? <FeedbackNote kind="error" word={note} /> : null}
        </div>
        <Button
          action="secondary"
          disabled={disabled}
          onClick={() => inputRef.current?.click()}
          aria-label={RESTORE_ROW_ACTION}
        >
          <CloudUpload aria-hidden="true" />
          {RESTORE_ROW_ACTION}
        </Button>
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
  return <RestoreCard flow={flow} controller={controller} />;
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
  return (
    <section className="micro-import-preview" aria-live="polite" data-testid="project-restore-preview">
      <span className="micro-overline">
        <FileCheck2 aria-hidden="true" /> {RESTORE_REVIEW_OVERLINE}
      </span>
      <h2>{RESTORE_REVIEW_TITLE}</h2>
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
      <p>يتحقق Micro من سلامة الملف، ولا يمكنه التحقق من مصدره. لا تستعِد إلا ملفاً حفظته بنفسك.</p>
      {preview.canRestore ? (
        <>
          <p className="micro-field-error">{RESTORE_CONFIRM_WARNING}</p>
          <div className="micro-form-actions">
            <Button action="secondary" onClick={controller.cancel}>
              إلغاء
            </Button>
            <Button action="commit" onClick={() => void controller.confirm()}>
              {RESTORE_CONFIRM_LABEL}
            </Button>
          </div>
        </>
      ) : (
        <>
          <p className="micro-field-error">{RESTORE_NOT_EMPTY_MESSAGE}</p>
          <div className="micro-form-actions">
            <Button action="secondary" onClick={controller.cancel}>
              رجوع
            </Button>
          </div>
        </>
      )}
    </section>
  );
}
