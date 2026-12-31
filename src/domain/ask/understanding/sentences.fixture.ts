/**
 * بطاقة أسماء المشروع للاختبار: أشخاص، ومنتجات، ومكوّنات، ومواعيد دفع.
 * صيغ الأسماء بالعامية كما يكتبها الصاحب (أبو محمد، ام أحمد) وفيها الاسمان المتشابهان.
 */
import type { AskNamesResponse } from "../contract.js";

export const NAMES: AskNamesResponse = {
  people: [
    { name: "رنا", owesMe: true, iOwe: false },
    { name: "أبو محمد", owesMe: true, iOwe: false },
    { name: "سامر", owesMe: true, iOwe: false },
    { name: "سلمى", owesMe: true, iOwe: false },
    { name: "أم أحمد", owesMe: false, iOwe: false },
    { name: "رنا العبادي", owesMe: false, iOwe: false },
    { name: "رنا الحسن", owesMe: false, iOwe: false },
    { name: "أبو علي", owesMe: false, iOwe: true },
  ],
  products: [
    { id: "p-cake", name: "كيكة" },
    { id: "p-baklava", name: "علبة البقلاوة" },
    { id: "p-knafe", name: "الكنافة" },
  ],
  components: ["الطحين", "الزبدة"],
  schedules: [{ id: "s-rent", name: "الايجار" }],
  boxes: ["cash", "account"],
  firstOperationOn: "2026-03-01",
};

/** اليوم في الاختبار: الجمعة 15/1/2027. */
export const TODAY = "2027-01-15";
