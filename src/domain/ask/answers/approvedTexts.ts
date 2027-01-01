/**
 * النصوص المعتمدة حرفياً من docs/ask/spec-2026-12-31/1-TEXTS.md (الأقسام 1 إلى 5 و9 و10).
 *
 * مولَّد بـ`scripts/write_answer_texts.py`، ويُفحص في الاختبار ضد الملف مصدره حرفياً.
 * لا تُعدَّل النصوص هنا يدوياً: المصدر هو ملف النصوص المعتمد وحده.
 * «{اسم}» موضع يضعه مايكرو؛ والأزرار بين [ ] مفصولة عن النص في `buttons`.
 */

import type { ApprovedQuestion } from "./approvedTypes.js";
import { APPROVED_1 } from "./approvedQuestions1.js";
import { APPROVED_2 } from "./approvedQuestions2.js";
import { APPROVED_3 } from "./approvedQuestions3.js";
import { APPROVED_4 } from "./approvedQuestions4.js";
import { APPROVED_5 } from "./approvedQuestions5.js";

/** الأسئلة الـ92 بحالاتها، بالترتيب. */
export const APPROVED_QUESTIONS: readonly ApprovedQuestion[] = [
  ...APPROVED_1,
  ...APPROVED_2,
  ...APPROVED_3,
  ...APPROVED_4,
  ...APPROVED_5,
];
