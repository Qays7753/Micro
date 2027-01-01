/** @vitest-environment jsdom */
/*
 * ح4 (أمر «شاشة اسأل مايكرو» 31/12/2026 — DOC-079/WS-277): بطاقة التسجيل.
 *
 * القبول من الأمر: كل جملة تسجيل تفتح بطاقة بما سيُحفظ كاملاً، وسؤال واحد في
 * كل مرة لما ينقص بنصوص القسم 3، ثم فحص ما قبل الحفظ، ثم [تأكيد] و[عدّل]
 * و[إلغاء]. ولا كتابة مالية إلا من ضغط «تأكيد»: ضغطتان أو انقطاع ثم إعادة
 * محاولة = عملية واحدة؛ و«نعم» مكتوبة لا تحفظ؛ والإلغاء لا يحفظ. وبعد الحفظ
 * «تم الحفظ» مع «تراجع» بالآلية الموجودة. والفهم غير الواثق أو فيه كلمات لم
 * تُقرأ لا يُفعَّل «تأكيد» قبل «نعم» على «هل تسجّل هذه العملية؟».
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { ThemeProvider } from "@/contexts/ThemeContext";
import { MoneyVisibilityProvider } from "@/contexts/MoneyVisibilityContext";
import AskMicro from "@/pages/AskMicro";
import { clearSaveNotice, readSaveNotice } from "@/application/manage";
import type {
  AskDraftCheck,
  AskFigureAnswer,
  AskFigureRequest,
  AskNamesResponse,
} from "@micro-domain/ask/index.js";

const navigate = vi.fn();
const locationState = { location: "/ask" as string, search: "" as string };
vi.mock("wouter", () => ({
  useLocation: () => [locationState.location, navigate],
  useSearch: () => locationState.search,
  Link: () => null,
}));

const sessionState = {
  loading: false,
  failed: false,
  session: { authenticated: true },
  refresh: vi.fn().mockResolvedValue(undefined),
  signIn: vi.fn(),
  signOutAndRefresh: vi.fn(),
};
vi.mock("@/app/useNetworkSession", () => ({ useNetworkSession: () => sessionState }));
vi.mock("@/application/time", () => ({ todayInAmman: () => "2027-01-15" }));

const hiddenNow = { value: false };
const servicesStub = {
  preferences: {
    load: async () => ({ ok: true, preference: { theme: "light" } }),
    save: async () => ({ ok: true }),
    readAmountsHidden: async () => ({ ok: true, hidden: hiddenNow.value }),
    saveAmountsHidden: async (hidden: boolean) => {
      hiddenNow.value = hidden;
      return { ok: true };
    },
  },
  askHistory: { loadHistory: async () => [], recordExchange: async () => null },
};
vi.mock("@/app/PrototypeServicesContext", () => ({ usePrototypeServices: () => servicesStub }));

const NAMES: AskNamesResponse = {
  people: [
    { name: "رنا", owesMe: true, iOwe: false },
    { name: "سارة", owesMe: false, iOwe: true },
  ],
  products: [
    { id: "p1", name: "كيك شوكولاتة" },
    { id: "p2", name: "كيك فانيليا" },
  ],
  components: ["طحين"],
  schedules: [{ id: "s1", name: "اشتراك إنترنت" }],
  boxes: ["cash", "account"],
  firstOperationOn: "2026-11-01",
};

const NO_CHECK: AskDraftCheck = {
  duplicateOf: null,
  boxAfterFils: null,
  outstandingFils: null,
  personKnown: null,
  dueSchedule: null,
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

interface WriteCall {
  path: string;
  body: Record<string, unknown>;
}

const fetchMock = vi.fn();
let figuresCalls: AskFigureRequest[][] = [];
let checkCalls: Array<{ operations: unknown[] }> = [];
let writes: WriteCall[] = [];
/** ما يعيده فحص ما قبل الحفظ لكل عملية؛ null = كل شيء سليم. */
let checkOverride: ((index: number) => Partial<AskDraftCheck> | null) | null = null;
/** خطأ يُرمى عند أول كتابة مالية (انقطاع). */
let writeFailure: Error | null = null;
/** موعد الدفع المفتوح الذي يعيده اقتراح المصروف (البند 5)، أو لا شيء. */
let occurrenceNow: Record<string, unknown> | null = null;

beforeEach(() => {
  navigate.mockReset();
  fetchMock.mockReset();
  figuresCalls = [];
  checkCalls = [];
  writes = [];
  checkOverride = null;
  writeFailure = null;
  occurrenceNow = null;
  hiddenNow.value = false;
  vi.stubGlobal("fetch", fetchMock);
  locationState.location = "/ask";
  locationState.search = "";
  fetchMock.mockImplementation(async (path: string, init?: RequestInit) => {
    if (path === "/api/ask/names") return jsonResponse(NAMES);
    if (path === "/api/ask/figures") {
      const requests = (JSON.parse(String(init?.body)) as { requests: AskFigureRequest[] }).requests;
      figuresCalls.push(requests);
      return jsonResponse({
        today: "2027-01-15",
        answers: requests.map((): AskFigureAnswer => ({
          status: "ok",
          period: { kind: "day", from: "2027-01-15", to: "2027-01-15" },
          value: { unit: "fils", amount: 0 },
          rows: [],
          rowsTotal: 0,
          operations: [],
          operationsTotal: 0,
          facts: {},
          gaps: [],
        })),
      });
    }
    if (path === "/api/ask/draft-check") {
      const body = JSON.parse(String(init?.body)) as { operations: unknown[] };
      checkCalls.push(body);
      return jsonResponse({
        today: "2027-01-15",
        checks: body.operations.map((_, index) => ({ ...NO_CHECK, ...(checkOverride?.(index) ?? {}) })),
      });
    }
    if (path === "/api/manage-v2/expense-occurrence-suggestion") {
      return jsonResponse({ occurrence: occurrenceNow });
    }
    if (path.startsWith("/api/manage")) {
      if (writeFailure) {
        const error = writeFailure;
        writeFailure = null;
        throw error;
      }
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      writes.push({ path, body });
      return jsonResponse({
        outcome: "applied",
        result: {
          operationId: `op-${writes.length}`,
          ...(path.includes("sale") ? { data: { saleId: "sale-1" } } : {}),
        },
      });
    }
    return jsonResponse({ error: { code: "not_found", message: "غير موجود" } }, 404);
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  cleanup();
});

async function ready() {
  render(
    <ThemeProvider>
      <MoneyVisibilityProvider>
        <AskMicro />
      </MoneyVisibilityProvider>
    </ThemeProvider>,
  );
  await screen.findByTestId("ask-composer");
  await waitFor(() => expect(figuresCalls).toHaveLength(1));
}

async function send(text: string) {
  fireEvent.change(screen.getByRole("textbox"), { target: { value: text } });
  fireEvent.click(screen.getByRole("button", { name: "إرسال" }));
}

const card = () => screen.getByTestId("ask-card");
/** ينتظر بطاقة التسجيل، مجيباً سؤال الفهم إن سأل («من المستحق» أم «بيع جديد»؟). */
async function awaitCard() {
  await waitFor(() => {
    if (screen.queryByTestId("ask-card")) return;
    const ask = screen.queryByTestId("ask-ask");
    if (!ask) throw new Error("no card yet");
    const pick =
      within(ask).queryByRole("button", { name: "من المستحق" }) ?? within(ask).getAllByRole("button")[0]!;
    fireEvent.click(pick);
  });
  return screen.getByTestId("ask-card");
}
const cardText = () => card().textContent ?? "";
const confirmButton = () => within(card()).getByRole("button", { name: "تأكيد" });

/** في المراجعة: «نعم» على «هل تسجّل هذه العملية؟» إن سُئلت، ثم ينتظر تفعيل [تأكيد]. */
async function confirmEnabled(): Promise<HTMLElement> {
  const confirm = await reviewable();
  const review = screen.queryByTestId("ask-card-review");
  if (review) fireEvent.click(within(review).getByRole("button", { name: "نعم" }));
  await waitFor(() => expect(confirm.hasAttribute("disabled")).toBe(false));
  return confirm;
}

/** ينتظر انتهاء أسئلة البطاقة: ظهور [تأكيد]. */
async function reviewable() {
  return await waitFor(() => {
    const button = within(card()).getByRole("button", { name: "تأكيد" });
    expect(button).toBeTruthy();
    return button;
  });
}

describe("ح4 — بطاقة التسجيل", () => {
  it("جملة كاملة: بطاقة بما سيُحفظ كاملاً، وفحص قبل الحفظ، ولا كتابة قبل «تأكيد»؛ ثم كتابة واحدة بمفتاح ثابت", async () => {
    await ready();
    await send("بعت كيك بـ10 كاش");
    await screen.findByTestId("ask-card");
    expect(within(card()).getByText("راجعها قبل الحفظ:")).toBeTruthy();
    /* الصفوف بأسماء الأمر: النوع والمبلغ والصندوق والتاريخ. */
    expect(cardText()).toContain("بيع");
    expect(cardText()).toContain("10.000");
    expect(cardText()).toContain("الكاش");
    await reviewable();
    expect(checkCalls).toHaveLength(1);
    expect(checkCalls[0]!.operations).toHaveLength(1);
    expect(writes).toHaveLength(0);

    fireEvent.click(confirmButton());
    await waitFor(() => expect(cardText()).toContain("تم الحفظ."));
    expect(writes).toHaveLength(1);
    expect(writes[0]!.path).toMatch(/sale/u);
    expect(String(writes[0]!.body.requestId)).toMatch(/^ask-/u);
    expect(writes[0]!.body).toMatchObject({
      finalPriceFils: 10000,
      tracked: false,
      collection: { amountFils: 10000, box: "cash" },
    });
  });

  it("جملة ناقصة: سؤال واحد في كل مرة بنصوص القسم 3، والجواب كتابةً أو أزراراً، ثم الحفظ بالقيم نفسها", async () => {
    await ready();
    await send("سجّل مصروفاً");
    await screen.findByTestId("ask-card");
    expect(within(card()).getByText("كم المبلغ؟")).toBeTruthy();
    /* «خليها» بالكلام تعديل: «10» قيمة السؤال. */
    await send("10");
    expect(within(card()).getByText("ما نوع المصروف؟")).toBeTruthy();
    expect(cardText()).toContain("10.000");
    fireEvent.click(within(card()).getByRole("button", { name: "كهرباء ومياه" }));
    expect(within(card()).getByText("من أين دفعت؟")).toBeTruthy();
    expect(
      within(screen.getByTestId("ask-card-buttons"))
        .getAllByRole("button")
        .map(button => button.textContent),
    ).toEqual(["الكاش", "الحساب", "من مالي الخاص", "لم أدفع بعد"]);
    fireEvent.click(within(card()).getByRole("button", { name: "من مالي الخاص" }));
    const confirm = await reviewable();
    expect(writes).toHaveLength(0);
    fireEvent.click(confirm);
    await waitFor(() => expect(cardText()).toContain("تم الحفظ."));
    expect(writes).toHaveLength(1);
    expect(writes[0]!.path).toBe("/api/manage-v2/expense");
    expect(writes[0]!.body).toMatchObject({
      amountFils: 10000,
      category: "utilities",
      payment: { type: "full" },
      source: "personal",
    });
  });

  it("ضغطتان على «تأكيد»: عملية واحدة", async () => {
    await ready();
    await send("بعت كيك بـ10 كاش");
    const confirm = await reviewable();
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    await waitFor(() => expect(cardText()).toContain("تم الحفظ."));
    expect(writes).toHaveLength(1);
  });

  it("انقطاع ثم «أعد المحاولة»: نص الانقطاع، ثم كتابة واحدة بالمفتاح نفسه", async () => {
    await ready();
    await send("حولت 20 من الكاش للحساب");
    const confirm = await reviewable();
    writeFailure = new TypeError("Failed to fetch");
    fireEvent.click(confirm);
    await waitFor(() => expect(cardText()).toContain("لا يوجد اتصال"));
    expect(writes).toHaveLength(0);
    expect(within(card()).getByRole("button", { name: "أعد المحاولة" })).toBeTruthy();
    fireEvent.click(within(card()).getByRole("button", { name: "أعد المحاولة" }));
    await waitFor(() => expect(cardText()).toContain("تم الحفظ."));
    expect(writes).toHaveLength(1);
    expect(writes[0]!.body).toMatchObject({ fromBox: "cash", toBox: "account", amountFils: 20000 });
  });

  it("«نعم» مكتوبة وبطاقة تنتظر: «اضغط «تأكيد» لحفظها.» ولا كتابة", async () => {
    await ready();
    await send("حولت 20 من الكاش للحساب");
    await reviewable();
    await send("نعم");
    await screen.findByText("اضغط «تأكيد» لحفظها.");
    expect(writes).toHaveLength(0);
  });

  it("«إلغاء»: تُزال البطاقة ولا كتابة", async () => {
    await ready();
    await send("سجّل مصروفاً");
    await screen.findByTestId("ask-card");
    fireEvent.click(within(card()).getByRole("button", { name: "إلغاء" }));
    expect(screen.queryByTestId("ask-card")).toBeNull();
    expect(writes).toHaveLength(0);
  });

  it("كمية ومبلغ: «للمجموع أم لكل وحدة؟» تُسأل مرة واحدة، ولا تعيدها البطاقة", async () => {
    await ready();
    await send("بعت 2 كيك شوكولاتة بـ10");
    fireEvent.click(await screen.findByRole("button", { name: "للمجموع" }));
    await screen.findByTestId("ask-card");
    fireEvent.click(within(card()).getByRole("button", { name: "الكاش" }));
    expect(within(card()).queryByRole("button", { name: "لكل وحدة" })).toBeNull();
    fireEvent.click(await confirmEnabled());
    await waitFor(() => expect(writes).toHaveLength(1));
  });

  it("كلمات لم تُقرأ: تُعرض مع «تأكّد منه»، و«هل تسجّل هذه العملية؟» قبل تفعيل «تأكيد»", async () => {
    await ready();
    await send("صرفت 100 كهرباء من الحساب وباقي دين");
    await screen.findByTestId("ask-card");
    await within(card()).findByText("هل تسجّل هذه العملية؟");
    expect(cardText()).toContain("دين");
    const confirm = within(card()).getByRole("button", { name: "تأكيد" });
    expect(confirm.hasAttribute("disabled")).toBe(true);
    fireEvent.click(within(card()).getByRole("button", { name: "نعم" }));
    await waitFor(() => expect(confirm.hasAttribute("disabled")).toBe(false));
    expect(writes).toHaveLength(0);
  });

  it("عمليتان في بطاقة واحدة: «هذه عمليتان. راجعها قبل الحفظ:»، وأسئلة الأولى ثم الثانية، وتأكيد واحد يكتب الاثنتين", async () => {
    await ready();
    await send("بعت كيك وحصّلت من رنا 5");
    await awaitCard();
    await within(card()).findByText("هذه عمليتان. راجعها قبل الحفظ:");
    /* الأولى (البيع) ناقصها المبلغ ثم الصندوق؛ الثانية (التحصيل) الصندوق. */
    await within(card()).findByText("كم المبلغ؟");
    await send("10");
    fireEvent.click(await within(card()).findByRole("button", { name: "الكاش" }));
    fireEvent.click(await within(card()).findByRole("button", { name: "الحساب" }));
    const confirm = await confirmEnabled();
    fireEvent.click(confirm);
    await waitFor(() => expect(cardText()).toContain("تم الحفظ."));
    expect(writes.map(write => write.path)).toEqual([
      "/api/manage-v2/sale-deliver",
      "/api/manage-v2/collect",
    ]);
    expect(writes[1]!.body).toMatchObject({ amountFils: 5000, box: "account", counterpartyName: "رنا" });
  });

  it("تكرار من الفحص: «سجّلت عملية مثلها اليوم الساعة …» و[سجّل عملية ثانية] قبل «تأكيد»", async () => {
    checkOverride = () => ({
      duplicateOf: { operationId: "op-old", recordedAt: "2027-01-15T07:30:00.000Z" },
    });
    await ready();
    await send("بعت كيك بـ10 كاش");
    await within(card()).findByText(/سجّلت عملية مثلها اليوم الساعة 10:30 ص/u);
    const confirm = within(card()).getByRole("button", { name: "تأكيد" });
    expect(confirm.hasAttribute("disabled")).toBe(true);
    fireEvent.click(within(card()).getByRole("button", { name: "سجّل عملية ثانية" }));
    await waitFor(() => expect(confirm.hasAttribute("disabled")).toBe(false));
    fireEvent.click(confirm);
    await waitFor(() => expect(writes).toHaveLength(1));
  });

  it("حفظ جزء: «حُفظت عملية واحدة، وبقيت عملية واحدة.» و[أعد المحاولة] تُكمل بلا تكرار", async () => {
    await ready();
    await send("بعت كيك وحصّلت من رنا 5");
    await awaitCard();
    await within(card()).findByText("كم المبلغ؟");
    await send("10");
    fireEvent.click(await within(card()).findByRole("button", { name: "الكاش" }));
    fireEvent.click(await within(card()).findByRole("button", { name: "الحساب" }));
    const confirm = await confirmEnabled();
    /* أول كتابة تنجح والثانية تنقطع. */
    let count = 0;
    const impl = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation(async (path: string, init?: RequestInit) => {
      if (path.startsWith("/api/manage") && (count += 1) === 2) throw new TypeError("Failed to fetch");
      return impl(path, init);
    });
    fireEvent.click(confirm);
    await within(card()).findByText("حُفظت عملية واحدة، وبقيت عملية واحدة.");
    expect(writes).toHaveLength(1);
    fireEvent.click(within(card()).getByRole("button", { name: "أعد المحاولة" }));
    await waitFor(() => expect(cardText()).toContain("تم الحفظ."));
    /* البقية وحدها عمليات جديدة: طلب الأولى أُعيد بمفتاحه نفسه (فيعيده الخادم نتيجة
     * محفوظة بلا تكرار)، والثانية كُتبت. عمليات فريدة = 2. */
    expect(new Set(writes.map(write => write.body.requestId)).size).toBe(2);
    expect(writes.at(-1)!.path).toBe("/api/manage-v2/collect");
    expect(writes[0]!.body.requestId).toBe(writes[1]!.body.requestId);
  });

  it("تعديل من البطاقة: [عدّل] يغيّر المبلغ ثم يُحفظ بالقيمة المعدّلة", async () => {
    await ready();
    await send("بعت كيك بـ10 كاش");
    await reviewable();
    fireEvent.click(within(card()).getByRole("button", { name: "عدّل" }));
    const amount = within(card()).getByLabelText("المبلغ");
    fireEvent.change(amount, { target: { value: "12" } });
    const confirm = await reviewable();
    expect(cardText()).toContain("12.000");
    fireEvent.click(confirm);
    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0]!.body).toMatchObject({ finalPriceFils: 12000, collection: { amountFils: 12000 } });
  });

  it("المبالغ المخفية: مبالغ البطاقة محجوبة", async () => {
    hiddenNow.value = true;
    await ready();
    await send("بعت كيك بـ10 كاش");
    await screen.findByTestId("ask-card");
    expect(cardText()).toContain("•••");
    expect(cardText()).not.toContain("10.000");
  });

  it("حالة خاصة: «امسح آخر عملية» يوجّه إلى صفحة العملية بلا كتابة", async () => {
    await ready();
    await send("امسح آخر عملية");
    const line = await screen.findByTestId("ask-line");
    expect(line.textContent).toContain("هذا يتم من صفحة العملية، حتى ترى أثره قبل التأكيد.");
    fireEvent.click(within(line).getByRole("button", { name: "افتح الصفحة" }));
    expect(navigate).toHaveBeenCalledWith("/manage/activity");
    expect(writes).toHaveLength(0);
  });

  it("اقتراح موعد دفع مفتوح لنوع المصروف: خيار غير محدد، والربط باختيار الصاحب وحده", async () => {
    occurrenceNow = { scheduleId: "s1", name: "اشتراك إنترنت", dueOn: "2027-01-20", amountText: "15.000" };
    await ready();
    await send("صرفت 20 كهرباء كاش");
    await screen.findByTestId("ask-card");
    const suggestion = await screen.findByTestId("ask-card-occurrence");
    expect(suggestion.textContent).toContain("اشتراك إنترنت");
    expect(suggestion.textContent).toContain("2027-01-20");
    /* قبل الاختيار: «تأكيد» يعمل (رفض الاقتراح لا يمنع الحفظ)، ولا كتابة وحده. */
    const confirm = await confirmEnabled();
    expect(confirm.hasAttribute("disabled")).toBe(false);
    expect(writes).toHaveLength(0);
    fireEvent.click(within(suggestion).getByRole("button", { name: "اربطه بالموعد" }));
    expect(screen.queryByTestId("ask-card-occurrence")).toBeNull();
    fireEvent.click(confirmButton());
    await waitFor(() => expect(cardText()).toContain("تم الحفظ."));
    expect(writes).toHaveLength(1);
    expect(writes[0]!.body.paymentOccurrence).toEqual({ scheduleId: "s1", dueOn: "2027-01-20" });
  });

  it("اقتراح موعد دفع: «متابعة دون ربط» تحفظ المصروف بلا ربط", async () => {
    occurrenceNow = { scheduleId: "s1", name: "اشتراك إنترنت", dueOn: "2027-01-20", amountText: "15.000" };
    await ready();
    await send("صرفت 20 كهرباء كاش");
    const suggestion = await screen.findByTestId("ask-card-occurrence");
    const confirm = await confirmEnabled();
    fireEvent.click(within(suggestion).getByRole("button", { name: "متابعة دون ربط" }));
    fireEvent.click(confirmButton());
    await waitFor(() => expect(cardText()).toContain("تم الحفظ."));
    expect(writes).toHaveLength(1);
    expect("paymentOccurrence" in writes[0]!.body).toBe(false);
    expect(confirm.hasAttribute("disabled")).toBe(false);
  });

  it("بطاقة ببيع ومصروف: «تراجع» يحمل المصروف مع البيع في معاملة واحدة، ويقول ما أعاده", async () => {
    clearSaveNotice();
    await ready();
    await send("بعت كيكة لرنا ب 5 كاش و صرفت 10 كهرباء كاش");
    await screen.findByTestId("ask-card");
    const confirm = await confirmEnabled();
    fireEvent.click(confirm);
    await waitFor(() => expect(cardText()).toContain("تم الحفظ."));
    expect(writes.map(write => write.path)).toEqual([
      expect.stringMatching(/sale/u),
      expect.stringMatching(/expense/u),
    ]);
    /* «تراجع» واحد يعيد البيع والمصروف معاً: المصروف عملية مفردة من الحفظ نفسه
     * فيُرسل مع البيع (ويُعكسان في معاملة واحدة في الخادم — اختبار قاعدة البيانات)،
     * والرسالة بعد التراجع تسمّي الاثنين. */
    const notice = readSaveNotice();
    expect(notice?.undo).toMatchObject({
      type: "sale",
      saleId: "sale-1",
      operationIds: ["op-2"],
      undoneText: "تم التراجع عن البيع والمصروف",
    });
    expect((notice?.undo as { requestIds: string[] }).requestIds).toHaveLength(2);
    clearSaveNotice();
  });

  it("تاريخ قادم: «لا يمكن تسجيل عملية بتاريخ قادم…» بلا بطاقة ولا كتابة", async () => {
    await ready();
    await send("بعت كيك بـ100 غداً");
    const line = await screen.findByTestId("ask-line");
    expect(line.textContent).toContain("لا يمكن تسجيل عملية بتاريخ قادم. هل تضيفها كموعد دفع؟");
    expect(screen.queryByTestId("ask-card")).toBeNull();
    expect(writes).toHaveLength(0);
  });
});
