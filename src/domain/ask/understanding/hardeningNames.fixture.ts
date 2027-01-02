/**
 * أسماء مشروع للاختبار التقويي: فيها الاسمان المتشابهان «رنا»، ومورد اسمه «كهرباء»
 * (نوع مصروف واسمعاً)، واسم هو فعل («عطية»)، واسم هو صفة («سعيد»)، ومنتج من كلمتين.
 * اليوم: الجمعة 15/1/2027. الأسبوع يبدأ الأحد.
 */
import type { AskOperationDraft } from "../conversation.js";
import type { AskLastAnswer } from "./understand.js";
import type { AskNamesResponse } from "../contract.js";

export const NAMES: AskNamesResponse = {
  people: [
    { name: "رنا", owesMe: true, iOwe: false },
    { name: "رنا الحسن", owesMe: false, iOwe: false },
    { name: "أبو محمد", owesMe: true, iOwe: false },
    { name: "سامر", owesMe: true, iOwe: false },
    { name: "سلمى", owesMe: true, iOwe: false },
    { name: "أم أحمد", owesMe: false, iOwe: false },
    { name: "أبو علي", owesMe: false, iOwe: true },
    { name: "كهرباء", owesMe: false, iOwe: true },
    { name: "سعيد", owesMe: true, iOwe: false },
    { name: "عطية", owesMe: true, iOwe: false },
    { name: "مازن", owesMe: false, iOwe: false },
    { name: "خالد", owesMe: false, iOwe: false },
  ],
  products: [
    { id: "p-cake", name: "كيكة" },
    { id: "p-baklava", name: "علبة البقلاوة" },
    { id: "p-knafe", name: "الكنافة" },
    { id: "p-choc", name: "كيك شوكولاتة" },
  ],
  components: ["الطحين", "الزبدة"],
  schedules: [
    { id: "s-rent", name: "الايجار" },
    { id: "s-net", name: "اشتراك النت" },
  ],
  boxes: ["cash", "account"],
  firstOperationOn: "2026-02-01",
};

export const TODAY = "2027-01-15";

/** آخر جواب قبل المتابعة. */
export const LASTS: Record<string, AskLastAnswer> = {
  profit_dec: {
    questionIds: [11],
    period: { kind: "month", from: "2026-12-01", to: "2026-12-31" },
    filter: {},
    params: {},
    topic: null,
  },
  sales_month: {
    questionIds: [85],
    period: { kind: "month", from: "2027-01-01", to: "2027-01-31" },
    filter: {},
    params: {},
    topic: null,
  },
  rana: {
    questionIds: [42],
    period: null,
    filter: { personName: "رنا" },
    params: { personName: "رنا" },
    topic: null,
  },
  power: {
    questionIds: [33],
    period: { kind: "month", from: "2027-01-01", to: "2027-01-31" },
    filter: { category: "utilities" },
    params: {},
    topic: null,
  },
  balance: { questionIds: [1], period: null, filter: {}, params: {}, topic: null },
  owes: { questionIds: [39], period: null, filter: {}, params: {}, topic: null },
  expenses_acc: {
    questionIds: [29],
    period: { kind: "month", from: "2027-01-01", to: "2027-01-31" },
    filter: { box: "account" },
    params: {},
    topic: null,
  },
};

/** بطاقة مفتوحة قبل التعديل. */
export const OPENS: Record<string, AskOperationDraft> = {
  expense_no_amount: {
    type: "expense",
    amountFils: null,
    unitPriceFils: null,
    quantityMilli: null,
    paidFils: null,
    category: "utilities",
    personName: null,
    itemName: null,
    box: "cash",
    toBox: null,
    effectiveOn: "2027-01-15",
    timeMinutes: null,
    missing: ["amount"],
    guessed: [],
  },
  sale_rana_credit: {
    type: "sale",
    amountFils: 20000,
    unitPriceFils: null,
    quantityMilli: null,
    paidFils: 0,
    category: null,
    personName: "رنا",
    itemName: "كيكة",
    box: null,
    toBox: null,
    effectiveOn: "2027-01-15",
    timeMinutes: null,
    missing: [],
    guessed: [],
  },
};
