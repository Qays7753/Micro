/**
 * أ4 (أمر «اسأل مايكرو» 31/12/2026 — DOC-076): `GET /api/ask/names` — الأسماء
 * التي يحتاجها فهم الكلام على الهاتف، من بيانات المشروع الذي يملكه النداء
 * فقط. الأشخاص من سطور الذمم وأسماء العملاء وأسماء الأطراف في العمليات،
 * بعد توحيد الاسم (المسافات والهمزات) — اسمان مختلفان لا يُدمجان، ويُعرض
 * آخر صورة مكتوبة. من له دين قائم (لنا أو علينا) أولاً، ثم الأحدث
 * استعمالاً، حتى 300. قراءة فقط: من اللقطة والعمليات المقروءة لكل نداء.
 */
import type { AskNamesResponse } from "../../../../../../src/domain/ask/index.js";
import type { AskCall } from "./askCall.js";
import { nameKey, personOfOperation } from "./askUnits.js";

const MAX_PEOPLE = 300;

interface PersonEntry {
  key: string;
  /** آخر صورة مكتوبة للاسم. */
  label: string;
  owesMe: boolean;
  iOwe: boolean;
  /** آخر يوم استُعمل فيه الاسم (سطر أو طلب أو عملية). */
  lastUsedOn: string;
}

/** الأسماء كما يحتاجها الهاتف — من اللقطة والعمليات. */
export function askNamesOf(call: AskCall): AskNamesResponse {
  const d = call.d;
  const people = new Map<string, PersonEntry>();
  const touch = (
    name: string | null | undefined,
    on: string,
    mark?: { owesMe?: boolean; iOwe?: boolean },
  ) => {
    const key = nameKey(name);
    if (key === null) return;
    const label = String(name);
    const known = people.get(key);
    if (known === undefined) {
      people.set(key, {
        key,
        label,
        owesMe: mark?.owesMe === true,
        iOwe: mark?.iOwe === true,
        lastUsedOn: on,
      });
      return;
    }
    if (on >= known.lastUsedOn) {
      known.lastUsedOn = on;
      known.label = label;
    }
    if (mark?.owesMe === true) known.owesMe = true;
    if (mark?.iOwe === true) known.iOwe = true;
  };

  /* سطور الذمم: الاسم القائم عليه دين لنا أو علينا. */
  for (const line of call.figuresFor(null).balanceLines) {
    touch(line.counterpartyName, line.originOn, {
      owesMe: line.direction === "to_me" && line.outstandingFils > 0,
      iOwe: line.direction === "by_me" && line.outstandingFils > 0,
    });
  }
  /* العملاء من الطلبات غير الملغاة. */
  for (const sale of d.s.sales) {
    if (sale.cancelled_on !== null) continue;
    touch(sale.customer_name, sale.registered_on);
  }
  /* أطراف العمليات (مورد مصروف، صاحب سطر…) — الأحدث تسجيلاً. */
  for (const op of d.operations) {
    const person = personOfOperation(d, op);
    if (person !== null) touch(person, op.effective_on);
  }

  const sorted = [...people.values()]
    .sort(
      (a, b) =>
        Number(b.owesMe || b.iOwe) - Number(a.owesMe || a.iOwe) ||
        b.lastUsedOn.localeCompare(a.lastUsedOn) ||
        a.label.localeCompare(b.label),
    )
    .slice(0, MAX_PEOPLE);

  const active = d.products.filter(p => !p.archived);
  const components = new Map<string, string>();
  for (const p of active) {
    for (const c of p.components) {
      const key = nameKey(c.savedName ?? c.name);
      if (key !== null && !components.has(key)) components.set(key, c.savedName ?? c.name);
    }
  }
  const firstOperationOn =
    d.operations.reduce<string | null>(
      (min, op) => (min === null || op.effective_on < min ? op.effective_on : min),
      null,
    ) ?? null;

  return {
    people: sorted.map(p => ({ name: p.label, owesMe: p.owesMe, iOwe: p.iOwe })),
    products: active.map(p => ({ id: p.id, name: p.name })),
    components: [...components.values()],
    schedules: d.paymentDates.schedules
      .filter(s => s.stopped_on === null)
      .map(s => ({ id: String(s.id), name: s.name })),
    boxes: d.s.boxes.flatMap(b => (b.kind === "cash" || b.kind === "account" ? [b.kind] : [])),
    firstOperationOn,
  };
}
