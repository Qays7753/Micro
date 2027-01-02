/**
 * كلمات العملة وقيمتها بالفلس — المواصفة §4.
 * الدينار = 1000 فلس، والقرش = 10 فلس، والشلن = 50، والبريزة = 100.
 */
import { stripClitic } from "./normalize.js";

export interface Currency {
  /** العدد المضمون في الكلمة: «دينارين» تحمل 2، و«دنانير» لا تحمل عدداً. */
  count: number;
  /** قيمة الوحدة الواحدة بالفلس. */
  fils: number;
}

const CURRENCIES: Record<string, Currency> = {
  دينار: { count: 1, fils: 1000 },
  دنانير: { count: 0, fils: 1000 },
  دينارين: { count: 2, fils: 1000 },
  ديناران: { count: 2, fils: 1000 },
  ليره: { count: 1, fils: 1000 },
  ليرات: { count: 0, fils: 1000 },
  ليرتين: { count: 2, fils: 1000 },
  ليرتان: { count: 2, fils: 1000 },
  نيره: { count: 1, fils: 1000 },
  نيرات: { count: 0, fils: 1000 },
  نيرتين: { count: 2, fils: 1000 },
  نيرتان: { count: 2, fils: 1000 },
  قرش: { count: 1, fils: 10 },
  قروش: { count: 0, fils: 10 },
  فلس: { count: 1, fils: 1 },
  شلن: { count: 1, fils: 50 },
  شلنين: { count: 2, fils: 50 },
  شلنان: { count: 2, fils: 50 },
  قرشين: { count: 2, fils: 10 },
  قرشان: { count: 2, fils: 10 },
  بريزه: { count: 1, fils: 100 },
  بريزتين: { count: 2, fils: 100 },
  بريزتان: { count: 2, fils: 100 },
};

/** كلمة عملة كما كتبت أو بعد نزع البادئة: «بدينار»، «بقرش». */
export function currencyOf(word: string): Currency | null {
  return CURRENCIES[word] ?? CURRENCIES[stripClitic(word)] ?? null;
}

/** المبلغ وسعر الوحدة يحملان فلساً؛ وغيرهما قيمة بوحدة أخرى. */
export function isMoney(kind: string): boolean {
  return kind === "amount" || kind === "unit_price";
}

/** الدينار ومرادفاته. */
export function isDinar(word: string | undefined): boolean {
  return word !== undefined && currencyOf(word)?.fils === 1000;
}

/** قرش أو فلس أو شلن أو بريزة: جزء من الدينار. */
export function isSubUnit(word: string | undefined): boolean {
  const currency = word === undefined ? null : currencyOf(word);
  return currency !== null && currency.fils < 1000;
}
