/**
 * بداية «اسأل مايكرو» و«كل الأسئلة» — عرض فقط (أمر الشاشة 31/12/2026 —
 * DOC-079/WS-277، ح3). القسم 8 من النصوص: عنوان، وسطر مهم واحد على الأكثر
 * يُضغط، وثلاثة أمثلة؛ والمشروع الفارغ يرى نصّه المعتمد وزرّه بدل السطر.
 * والنصوص تصل جاهزة من بيت التطبيق (حُرّك حرفها هناك مقابل 1-TEXTS.md).
 * المكوّنات تأخذ الحالة props وترجع الأحداث فقط — بلا شبكة ولا حساب.
 */
import { Button } from "@/components/primitives";
import { SearchField } from "@/components/manage/SearchField";
import {
  ALL_QUESTIONS,
  EXAMPLE_ADVICE,
  EXAMPLE_FIGURE,
  EXAMPLE_RECORD,
  START_TITLE,
  type AskViewState,
  type StartView,
} from "@/application/ask";
import { maskAmounts } from "./askMask";

const EXAMPLES: ReadonlyArray<readonly ["figure" | "record" | "advice", string]> = [
  ["figure", EXAMPLE_FIGURE],
  ["record", EXAMPLE_RECORD],
  ["advice", EXAMPLE_ADVICE],
];

/* تسمية حقل البحث ونص «لا نتيجة»: كلماد عرفت بهما صفحات مايكرو (بحث / e.empty_search)؛
 * لا نص لهما في 1-TEXTS.md — سؤال للمالك. */
const SEARCH_LABEL = "بحث";
const EMPTY_SEARCH = "لا توجد نتائج";

export interface AskStartEvents {
  example(key: "figure" | "record" | "advice"): void;
  important(): void;
  startAction(): void;
  toggleAllQuestions(): void;
  searchChange(value: string): void;
  askQuestion(questionId: number): void;
}

/** البداية قبل أول رسالة: العنوان، ثم السطر المهم أو نص المشروع الفارغ، ثم الأمثلة. */
export function AskStartSection({
  start,
  amountsHidden,
  on,
}: {
  start: StartView;
  amountsHidden: boolean;
  on: AskStartEvents;
}) {
  return (
    <section className="micro-ask-start" data-testid="ask-start" aria-label={START_TITLE}>
      <h2 className="micro-ask-start__title">{START_TITLE}</h2>
      {start.kind === "empty" ? (
        <p className="micro-ask-start__empty" data-testid="ask-start-empty">
          {start.text}{" "}
          <Button action="secondary" data-testid="ask-start-action" onClick={on.startAction}>
            {start.button}
          </Button>
        </p>
      ) : start.important ? (
        <button
          type="button"
          className="micro-ask-important"
          data-testid="ask-important"
          onClick={on.important}
        >
          {maskAmounts(start.important.text, amountsHidden)}
        </button>
      ) : null}
      <div className="micro-ask-examples" data-testid="ask-examples">
        {EXAMPLES.map(([key, text]) => (
          <button
            type="button"
            className="micro-ask-example"
            data-testid="ask-example"
            key={key}
            onClick={() => on.example(key)}
          >
            {text}
          </button>
        ))}
      </div>
    </section>
  );
}

/** «كل الأسئلة»: الأسئلة بأقسامها، وبحث في العنوان يضيّقها. */
export function AskAllQuestions({ state, on }: { state: AskViewState; on: AskStartEvents }) {
  const count = state.questions.reduce((sum, group) => sum + group.items.length, 0);
  return (
    <section className="micro-ask-catalog" data-testid="ask-all-questions" aria-label={ALL_QUESTIONS}>
      <SearchField
        value={state.search}
        onChange={on.searchChange}
        label={SEARCH_LABEL}
        testId="ask-search"
        resultCount={count}
      />
      {count === 0 ? (
        <p className="micro-ask-catalog__empty" data-testid="ask-search-empty">
          {EMPTY_SEARCH}
        </p>
      ) : null}
      {state.questions.map(group => (
        <div key={group.group} role="group" aria-label={group.title} className="micro-ask-catalog__group">
          <h3 className="micro-ask-catalog__title">{group.title}</h3>
          <ul className="micro-ask-catalog__list">
            {group.items.map(question => (
              <li key={question.id}>
                <button
                  type="button"
                  className="micro-ask-catalog__question"
                  data-testid="ask-question"
                  onClick={() => on.askQuestion(question.id)}
                >
                  {question.title}
                </button>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}
