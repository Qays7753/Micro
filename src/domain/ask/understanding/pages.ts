/**
 * أفعال لها صفحتها ولا تُسجَّل من المحادثة (أمر النسخة الثالثة 2/1/2027، ب7): تسليم طلب،
 * شطب دين، إلغاء وقع، ومرتجع بفعل. مايكرو يفتح الصفحة، ويحدد الشخص إن سُمّي، ولا ينشئ عملية.
 * الأفعال الخطرة التي لها نص معتمد (أمر الشاشة 31/12) تُفحص قبل هذا الباب فتبقى كما هي.
 */
import type { AskPage } from "../conversation.js";
import type { AskNamesResponse } from "../contract.js";
import { OPS } from "./lexicon.js";
import { anyIn, inGroup } from "./lexicon.js";
import { cleanedGroup } from "./lexiconWords.js";
import { findNames } from "./names.js";
import { numberWordValue } from "./numberWords.js";

/** «سلّمت طلب سلمى»، «سلمت الطلب»، «تم تسليم الطلبية». صيغ مطابقة بالضبط: «سلمى» اسم لا فعل. */
const DELIVERED = new Set(["سلمت", "سلم", "تسليم", "استلام", "سلمنا", "سلموا", "يسلم", "وسلمت", "وسلم", "وسلمنا", "فسلمت", "بسلم", "بسلمت"]);
/** «شطبت دين سلمى»، «شطبنا دين أبو علي»، «تنازل سامر عن الدين». */
const WROTE_OFF = cleanedGroup("شطب|تنازل|تنازلت");
/** «الطلبية انلغت»، «كنسلت الطلب»: صيغ الوقوع التي لا يلتقطها باب الخطر (الأمر «الغي»). */
const CANCELLED = cleanedGroup("انلغت|انلغي|كنسلت|كنسل|اتلغت|اتلغى|ملغي|ملغى");
/** «مرتجع»: اسم الإرجاع؛ و«رجّعت صينية»، «استرجعت الكيكة»: فعله. */
const RETURN_NOUN = cleanedGroup("مرتجع|مرتجعات");
const RETURN_VERB = cleanedGroup("رجعت|رجع|رجعو|رجعوا|استرجع|استرجعت");
/** حروف الجر: ما بعدها مكان أو شخص لا شيء مُرجَع. */
const PREPOSITION = cleanedGroup("عال|على|علي|الى|الي|من|ل|لل|الى|عن|مع|عند|عندك|عندي|لحال|لحالي|اليوم|مبارح");

export interface PageAct {
  page: AskPage;
  /** الشخص المسمّى في الجملة، أو null. */
  personName: string | null;
}

function hasNumber(words: readonly string[]): boolean {
  return words.some(word => /^\d/u.test(word) || numberWordValue(word) !== null);
}

function named(words: readonly string[], names: AskNamesResponse): string | null {
  return findNames(words, names.people.map(person => person.name))[0]?.name ?? null;
}

/** من لهم عليّ: ردّ المال لهم سداد لا مرتجع (كما في باب الخطر). */
function toSomeoneIOwe(words: readonly string[], names: AskNamesResponse): boolean {
  return names.people.some(person => person.iOwe && findNames(words, [person.name]).length > 0);
}

/** الصفحة التي يفتحها فعل الجملة، أو null إن لم يكن فيها فعل له صفحة. */
export function pageAct(words: readonly string[], names: AskNamesResponse): PageAct | null {
  if (words.length === 0) return null;
  const personName = named(words, names);
  // «سلمت سلمى 10»: تسليم مال لا طلب.
  const delivered =
    words.some(word => DELIVERED.has(word)) &&
    (anyIn(OPS.order, words) || personName !== null) &&
    !hasNumber(words);
  if (delivered) return { page: "deliver_order", personName };
  if (anyIn(WROTE_OFF, words)) return { page: "write_off", personName };
  if (anyIn(CANCELLED, words)) return { page: "cancel_order", personName };
  // «رجّعت زبونة صينية»، «رجعت كنافة»، «مرتجع من سلمى»: إرجاع بمنتج أو زبون أو اسم، لا ردّ مال لمن له عليّ
  // ولا «رجعت عالبيت»: الكلمة بعد الفعل ليست حرف جر.
  const thing =
    findNames(words, names.products.map(product => product.name)).length > 0 || anyIn(OPS.customer, words);
  const verbAt = words.findIndex(word => inGroup(RETURN_VERB, word));
  const objectAfterVerb = verbAt >= 0 && !inGroup(PREPOSITION, words[verbAt + 1] ?? "") && !hasNumber(words);
  const returned =
    !toSomeoneIOwe(words, names) &&
    ((anyIn(RETURN_VERB, words) && (thing || objectAfterVerb || personName !== null)) ||
      (anyIn(RETURN_NOUN, words) && (thing || personName !== null)));
  return returned ? { page: "return", personName } : null;
}
