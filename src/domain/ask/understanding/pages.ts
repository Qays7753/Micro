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
const DELIVERED = new Set([
  "سلمت",
  "سلم",
  "تسليم",
  "استلام",
  "سلمنا",
  "سلموا",
  "يسلم",
  "وسلمت",
  "وسلم",
  "وسلمنا",
  "فسلمت",
  "بسلم",
  "بسلمت",
]);
/** «شطبت دين سلمى»، «شطبنا دين أبو علي»، «تنازل سامر عن الدين». */
const WROTE_OFF = cleanedGroup("شطب|تنازل|تنازلت");
/** «الطلبية انلغت»، «كنسلت الطلب»: صيغ الوقوع التي لا يلتقطها باب الخطر (الأمر «الغي»). */
const CANCELLED = cleanedGroup("انلغت|انلغي|كنسلت|كنسل|اتلغت|اتلغى|ملغي|ملغى");
/** «مرتجع»: اسم الإرجاع؛ و«رجّعت صينية»، «استرجعت الكيكة»: فعله. */
const RETURN_NOUN = cleanedGroup("مرتجع|مرتجعات");
const RETURN_VERB = cleanedGroup("رجعت|رجع|رجعو|رجعوا|استرجع|استرجعت");
/** «رجعلي 15»، «رنا رجعتلي 20»: مال رُدّ إليّ فتحصيل، لا إرجاع شيء. */
const MONEY_BACK = cleanedGroup("رجعلي|رجعولي|رجعتلي|رجعتلنا|رجعولنا|رجعنالي|رجعتوالي");
/** الكلمة بعد فعل الإرجاع حرف جر أو ظرف («رجعت عالبيت»، «رجعت من المحل»): لا شيء مُرجَع. */
const AFTER_RETURN_IS_PLACE = /^(عال|على|علي|الى|الي|لل|من|عن|مع|عند|ل|لحال|اليوم|مبارح|بكرا|هلا|هسا)/u;

export interface PageAct {
  page: AskPage;
  /** الشخص المسمّى في الجملة، أو null. */
  personName: string | null;
}

function hasNumber(words: readonly string[]): boolean {
  return words.some(word => /^\d/u.test(word) || numberWordValue(word) !== null);
}

function named(words: readonly string[], names: AskNamesResponse): string | null {
  return (
    findNames(
      words,
      names.people.map(person => person.name),
    )[0]?.name ?? null
  );
}

/** من لهم عليّ: ردّ المال لهم سداد لا مرتجع (كما في باب الخطر). */
function toSomeoneIOwe(words: readonly string[], names: AskNamesResponse): boolean {
  return names.people.some(person => person.iOwe && findNames(words, [person.name]).length > 0);
}

/** «سلّمت طلب سلمى»، «سلمت الطلب»؛ و«سلمت سلمى 10» تسليم مال لا طلب. */
function deliveredAct(words: readonly string[], personName: string | null): PageAct | null {
  const delivered =
    words.some(word => DELIVERED.has(word)) &&
    (anyIn(OPS.order, words) || personName !== null) &&
    !hasNumber(words);
  return delivered ? { page: "deliver_order", personName } : null;
}

/** «رجّعت زبونة صينية»، «رجعت صينية»، «مرتجع من سلمى»: إرجاع بزون أو اسم، لا ردّ مال لمن له عليّ،
 *  ولا «رجعت عالبيت». منتج معروف أو مال رُدّ إليّ («رجعتلي 15») يبقى لطريقه المعتمد. */
/** الكلمة بعد فعل الإرجاع شيء مُرجَع لا حرف جر أو ظرف، وبلا رقم في الجملة. */
function objectAfterReturnVerb(words: readonly string[]): boolean {
  const verbAt = words.findIndex(word => inGroup(RETURN_VERB, word));
  return verbAt >= 0 && !AFTER_RETURN_IS_PLACE.test(words[verbAt + 1] ?? "") && !hasNumber(words);
}

function returnedAct(
  words: readonly string[],
  names: AskNamesResponse,
  personName: string | null,
): PageAct | null {
  if (anyIn(MONEY_BACK, words) || toSomeoneIOwe(words, names)) return null;
  const knownProduct =
    findNames(
      words,
      names.products.map(product => product.name),
    ).length > 0;
  if (knownProduct) return null;
  const customer = anyIn(OPS.customer, words);
  const returned =
    (anyIn(RETURN_VERB, words) && (customer || objectAfterReturnVerb(words))) ||
    (anyIn(RETURN_NOUN, words) && (customer || personName !== null));
  return returned ? { page: "return", personName } : null;
}

/** الصفحة التي يفتحها فعل الجملة، أو null إن لم يكن فيها فعل له صفحة. */
export function pageAct(words: readonly string[], names: AskNamesResponse): PageAct | null {
  if (words.length === 0) return null;
  const personName = named(words, names);
  return (
    deliveredAct(words, personName) ??
    (anyIn(WROTE_OFF, words) ? { page: "write_off", personName } : null) ??
    (anyIn(CANCELLED, words) ? { page: "cancel_order", personName } : null) ??
    returnedAct(words, names, personName)
  );
}
