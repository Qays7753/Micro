/**
 * النصوص المعتمدة حرفياً من docs/ask/spec-2026-12-31/1-TEXTS.md (الأقسام 1 إلى 5 و9 و10).
 *
 * مولَّد بـ`scripts/write_answer_texts.py`، ويُفحص في الاختبار ضد الملف مصدره حرفياً.
 * لا تُعدَّل النصوص هنا يدوياً: المصدر هو ملف النصوص المعتمد وحده.
 * «{اسم}» موضع يضعه مايكرو؛ والأزرار بين [ ] مفصولة عن النص في `buttons`.
 */

export interface ApprovedState {
  state: string;
  text: string;
  buttons: string[];
}

export interface ApprovedQuestion {
  id: number;
  title: string;
  states: ApprovedState[];
}

export interface ApprovedLine {
  key: string;
  text: string;
  buttons: string[];
}

export interface ApprovedHowTo {
  key: string;
  steps: string[];
  button: string | null;
}
