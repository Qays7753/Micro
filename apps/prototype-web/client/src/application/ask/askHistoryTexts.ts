/**
 * نصوص محادثات «اسأل مايكرو» وحالة قائمتها (أمر الشاشة 31/12/2026 —
 * DOC-079/WS-277، ح7): «احذف كل المحادثات» و«حدّث الجواب» من الأمر حرفياً؛
 * والبقية بأبسط صيغة (ليست نصوصاً معتمدة — أسئلة للمالك). ملف ورقي بلا
 * استيراد من بيت «اسأل»، فتبقى الحالة بلا دورة أنواع مع المخزن.
 */

/** حالة قائمة المحادثات في الشاشة. */
export interface AskHistoryState {
  /** القائمة مفتوحة. */
  open: boolean;
  items: AskHistoryItem[];
  /** «احذف كل المحادثات» بانتظار التأكيد. */
  confirming: boolean;
}

/** محادثة واحدة في القائمة كما تُعرض؛ النصوص بصيغتها المحفوظة (المبالغ تُحجب في العرض). */
export interface AskHistoryItem {
  id: string;
  question: string;
  answer: string;
  /** وقت السؤال بتوقيت عمّان «DD/MM/YYYY HH:MM». */
  time: string;
}

export const HISTORY_IDLE: AskHistoryState = { open: false, items: [], confirming: false };

/** زر تحديث جواب محادثة قديمة (نص الأمر حرفياً). */
export const REFRESH_ANSWER = "حدّث الجواب";

export const HISTORY = {
  /** زر القائمة وعنوانها. */
  title: "المحادثات",
  /** أمر الشاشة ح7 حرفياً. */
  deleteAll: "احذف كل المحادثات",
  empty: "لا توجد محادثات بعد.",
  open: "افتح",
  delete: "احذف",
  confirm: "تأكيد",
  cancel: "إلغاء",
  /** زر تحديث جواب محادثة قديمة (نص الأمر حرفياً). */
  refresh: REFRESH_ANSWER,
} as const;
