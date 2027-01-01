/** @vitest-environment jsdom */
/*
 * ح6 (أمر «شاشة اسأل مايكرو» 31/12/2026 — DOC-079/WS-277): الصوت.
 *
 * القبول من الأمر: زر الميكروفون يظهر فقط حين `voiceEnabled` والمتصفح يدعم
 * التسجيل؛ ضغطة تبدأ وضغطة تنهي، حتى 60 ثانية، مع الوقت و[إلغاء]؛ ثم
 * `POST /api/ask/transcribe`، والنص يدخل خانة الكتابة ليراجعه المستخدم
 * ويرسله بنفسه، والملف لا يُحفظ على الهاتف. اختبار DOM لكل حالة، وعلى
 * صيغتي `audio/webm` و`audio/mp4`. و`voiceEnabled = false`: لا زر، ولا طلب
 * إذن ميكروفون.
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { ThemeProvider } from "@/contexts/ThemeContext";
import { MoneyVisibilityProvider } from "@/contexts/MoneyVisibilityContext";
import AskMicro from "@/pages/AskMicro";
import type { AskAssistantStatus, AskNamesResponse, AskTranscribeResponse } from "@micro-domain/ask/index.js";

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

const recordExchange = vi.fn(async () => null);
const servicesStub = {
  preferences: {
    load: async () => ({ ok: true, preference: { theme: "light" } }),
    save: async () => ({ ok: true }),
    readAmountsHidden: async () => ({ ok: true, hidden: false }),
    saveAmountsHidden: async () => ({ ok: true }),
  },
  askHistory: { loadHistory: async () => [], recordExchange },
};
vi.mock("@/app/PrototypeServicesContext", () => ({ usePrototypeServices: () => servicesStub }));

const NAMES: AskNamesResponse = {
  people: [{ name: "رنا", owesMe: true, iOwe: false }],
  products: [{ id: "p1", name: "كيك شوكولاتة" }],
  components: ["طحين"],
  schedules: [{ id: "s1", name: "اشتراك إنترنت" }],
  boxes: ["cash", "account"],
  firstOperationOn: "2026-11-01",
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

const OFF: AskAssistantStatus = {
  enabled: false,
  voiceEnabled: false,
  consent: "granted",
  adviceUsed: 0,
  adviceLimit: 5,
};

/* ---------- متصفح وهمي: MediaRecorder وgetUserMedia تحت اختبار ---------- */
interface FakeTrack {
  stop: ReturnType<typeof vi.fn>;
}
class FakeMediaRecorder {
  static isTypeSupported = (type: string): boolean => supportedTypes.has(type);
  static last: FakeMediaRecorder | null = null;
  ondataavailable: ((event: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  onerror: (() => void) | null = null;
  mimeType: string;
  state = "inactive";
  constructor(
    public readonly stream: { getTracks: () => FakeTrack[] },
    options?: { mimeType?: string },
  ) {
    this.mimeType = options?.mimeType ?? "";
    FakeMediaRecorder.last = this;
  }
  start(): void {
    this.state = "recording";
    this.ondataavailable?.({ data: new Blob(["audio"], { type: this.mimeType }) });
  }
  stop(): void {
    this.state = "inactive";
    this.onstop?.();
  }
}
const supportedTypes = new Set<string>(["audio/webm", "audio/mp4"]);
const tracks: FakeTrack[] = [];
const getUserMedia = vi.fn(async (_constraints: MediaStreamConstraints) => {
  const track = { stop: vi.fn() };
  tracks.push(track);
  return { getTracks: () => [track] };
});

interface Call {
  path: string;
  body: unknown;
  headers: Headers;
  method: string;
}

const fetchMock = vi.fn();
let calls: Call[] = [];
let status: AskAssistantStatus;
let transcribeReply: AskTranscribeResponse;
let transcribeFail: Error | null = null;
const callsTo = (path: string) => calls.filter(call => call.path === path);

beforeEach(() => {
  /* المؤقتات وهمية تمشي مع الوقت الحقيقي (فلا يعلق انتظار React)، ويمكن تقديمها. */
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true });
  navigate.mockReset();
  recordExchange.mockClear();
  getUserMedia.mockClear();
  fetchMock.mockReset();
  calls = [];
  tracks.length = 0;
  FakeMediaRecorder.last = null;
  supportedTypes.clear();
  supportedTypes.add("audio/webm");
  supportedTypes.add("audio/mp4");
  status = { ...OFF, voiceEnabled: true };
  transcribeReply = { status: "ok", text: "كم صافي الربح هذا الشهر؟", seconds: 3 };
  transcribeFail = null;
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("MediaRecorder", FakeMediaRecorder);
  vi.stubGlobal("navigator", { ...globalThis.navigator, mediaDevices: { getUserMedia } });
  locationState.location = "/ask";
  locationState.search = "";
  fetchMock.mockImplementation(async (path: string, init?: RequestInit) => {
    const raw = init?.body;
    const body: unknown = typeof raw === "string" ? (JSON.parse(raw) as unknown) : raw;
    calls.push({
      path,
      method: init?.method ?? "GET",
      body,
      headers: new Headers(init?.headers),
    });
    if (path === "/api/ask/names") return jsonResponse(NAMES);
    if (path === "/api/ask/assistant") return jsonResponse(status);
    if (path === "/api/ask/figures")
      return jsonResponse({
        today: "2027-01-15",
        answers: (body as { requests: unknown[] }).requests.map(() => ({
          status: "ok",
          period: { kind: "month", from: "2027-01-01", to: "2027-01-31" },
          value: { unit: "fils", amount: 0 },
          rows: [],
          rowsTotal: 0,
          operations: [],
          operationsTotal: 0,
          facts: {},
          gaps: [],
        })),
      });
    if (path === "/api/ask/consent") {
      status = { ...status, consent: "granted" };
      return jsonResponse({ ok: true, consent: "granted" }, 201);
    }
    if (path === "/api/ask/transcribe") {
      if (transcribeFail) throw transcribeFail;
      return jsonResponse(transcribeReply);
    }
    return jsonResponse({ error: { code: "not_found", message: "غير موجود" } }, 404);
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  cleanup();
});

const composer = () => screen.getByRole("textbox") as HTMLTextAreaElement;
const mic = () => screen.queryByRole("button", { name: "الميكروفون" });

async function ready() {
  render(
    <ThemeProvider>
      <MoneyVisibilityProvider>
        <AskMicro />
      </MoneyVisibilityProvider>
    </ThemeProvider>,
  );
  await screen.findByTestId("ask-composer");
  await waitFor(() => expect(callsTo("/api/ask/assistant")).toHaveLength(1));
}

async function tick(seconds: number) {
  for (let at = 0; at < seconds; at += 1) await act(async () => vi.advanceTimersByTime(1000));
}

async function startRecording() {
  fireEvent.click(mic()!);
  await waitFor(() => expect(screen.getByTestId("ask-voice").textContent).toContain("أستمع…"));
  expect(FakeMediaRecorder.last?.state).toBe("recording");
}

describe("ح6 — الصوت", () => {
  it("`voiceEnabled = false`: لا زر ميكروفون، ولا طلب إذن ميكروفون", async () => {
    status = OFF;
    await ready();
    expect(mic()).toBeNull();
    expect(getUserMedia).not.toHaveBeenCalled();
  });

  it("المتصفح لا يدعم التسجيل: لا زر ولا طلب إذن", async () => {
    vi.stubGlobal("MediaRecorder", undefined);
    await ready();
    expect(mic()).toBeNull();
    expect(getUserMedia).not.toHaveBeenCalled();
  });

  it("ضغطة تبدأ: طلب إذن واحد، و«أستمع… {وقت}» يتقدم مع الوقت و[إلغاء]؛ وضغطة تنهي فتُحوَّل إلى نص يدخل الخانة مع «راجع النص قبل الإرسال.» بلا إرسال", async () => {
    await ready();
    await startRecording();
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    expect(getUserMedia.mock.calls[0]![0]).toEqual({ audio: true });
    expect(screen.getByTestId("ask-voice").textContent).toContain("أستمع… 00:00");
    await tick(2);
    expect(screen.getByTestId("ask-voice").textContent).toContain("أستمع… 00:02");
    expect(within(screen.getByTestId("ask-voice")).getByRole("button", { name: "إلغاء" })).toBeTruthy();
    expect(callsTo("/api/ask/transcribe")).toHaveLength(0);

    fireEvent.click(mic()!);
    await screen.findByText("راجع النص قبل الإرسال.");
    /* الصوت الخام بنوعه إلى المسار المعتمد فقط، والنص في الخانة لا يُرسل بنفسه. */
    const [call] = callsTo("/api/ask/transcribe");
    expect(call!.method).toBe("POST");
    expect(call!.body).toBeInstanceOf(Blob);
    expect((call!.body as Blob).type).toBe("audio/webm");
    expect(call!.headers.get("content-type")).toBe("audio/webm");
    expect(composer().value).toBe("كم صافي الربح هذا الشهر؟");
    expect(callsTo("/api/ask/figures")).toHaveLength(1);
    expect(screen.queryAllByTestId("ask-turn-user")).toHaveLength(0);
    expect(tracks[0]!.stop).toHaveBeenCalled();
    /* الملف لا يُحفظ على الهاتف: لا سجل محادثات ولا تخزين متصفح. */
    expect(recordExchange).not.toHaveBeenCalled();
    expect(globalThis.localStorage.length).toBe(0);

    fireEvent.click(screen.getByRole("button", { name: "إرسال" }));
    await screen.findByTestId("ask-answer");
    expect(callsTo("/api/ask/figures")).toHaveLength(2);
  });

  it("صيغة audio/mp4 حين لا يدعم المتصفح webm: الملف المرفوع بنوعها", async () => {
    supportedTypes.delete("audio/webm");
    await ready();
    await startRecording();
    fireEvent.click(mic()!);
    await screen.findByText("راجع النص قبل الإرسال.");
    expect((callsTo("/api/ask/transcribe")[0]!.body as Blob).type).toBe("audio/mp4");
  });

  it("ستون ثانية تنهي التسجيل وحدها وتحوّل الصوت", async () => {
    await ready();
    await startRecording();
    await tick(60);
    await screen.findByText("راجع النص قبل الإرسال.");
    expect(FakeMediaRecorder.last?.state).toBe("inactive");
    expect(callsTo("/api/ask/transcribe")).toHaveLength(1);
  });

  it("[إلغاء]: يوقف التسجيل والميكروفون، ولا طلب ولا نص", async () => {
    await ready();
    await startRecording();
    fireEvent.click(within(screen.getByTestId("ask-voice")).getByRole("button", { name: "إلغاء" }));
    expect(screen.queryByTestId("ask-voice")).toBeNull();
    expect(tracks[0]!.stop).toHaveBeenCalled();
    await tick(3);
    expect(callsTo("/api/ask/transcribe")).toHaveLength(0);
    expect(composer().value).toBe("");
  });

  it("لا كلام واضح: «لم أسمع كلاماً واضحاً. حاول مرة أخرى أو اكتب.»", async () => {
    transcribeReply = { status: "no_speech" };
    await ready();
    await startRecording();
    fireEvent.click(mic()!);
    await screen.findByText("لم أسمع كلاماً واضحاً. حاول مرة أخرى أو اكتب.");
    expect(composer().value).toBe("");
  });

  it("إذن الميكروفون مرفوض: «الميكروفون متوقف. اسمح به من إعدادات الهاتف، أو اكتب سؤالك.» ولا طلب", async () => {
    getUserMedia.mockRejectedValueOnce(new DOMException("Permission denied", "NotAllowedError"));
    await ready();
    fireEvent.click(mic()!);
    await screen.findByText("الميكروفون متوقف. اسمح به من إعدادات الهاتف، أو اكتب سؤالك.");
    expect(callsTo("/api/ask/transcribe")).toHaveLength(0);
    expect(getUserMedia).toHaveBeenCalledTimes(1);
  });

  it("تعذّر التحويل من الخادم أو بالشبكة: «تعذّر تحويل الصوت. حاول مرة أخرى أو اكتب.»", async () => {
    transcribeReply = { status: "unavailable", reason: "failed" };
    await ready();
    await startRecording();
    fireEvent.click(mic()!);
    await screen.findByText("تعذّر تحويل الصوت. حاول مرة أخرى أو اكتب.");
    expect(composer().value).toBe("");
    /* ومرة ثانية بانقطاع الاتصال: النص نفسه. */
    transcribeReply = { status: "ok", text: "كم", seconds: 1 };
    transcribeFail = new TypeError("Failed to fetch");
    await startRecording();
    fireEvent.click(mic()!);
    await waitFor(() => expect(callsTo("/api/ask/transcribe")).toHaveLength(2));
    expect(screen.getAllByText("تعذّر تحويل الصوت. حاول مرة أخرى أو اكتب.")).toHaveLength(1);
    expect(composer().value).toBe("");
  });

  it("انتهى حد الصوت اليوم: نص القسم 5 المعتمد", async () => {
    transcribeReply = { status: "unavailable", reason: "daily_limit" };
    await ready();
    await startRecording();
    fireEvent.click(mic()!);
    await screen.findByText(
      "انتهت أسئلة الشرح والاستشارة لهذا اليوم، وتعود غداً. أسئلة الأرقام والتسجيل تعمل كالمعتاد.",
    );
  });

  it("الإذن غير معطىً: ضغطة الميكروفون تعرض بطاقة الإذن (بسطر الصوت) ولا تطلب الميكروفون؛ وبعد «أسمح» لا يسجّل حتى يضغط ثانية", async () => {
    status = { ...OFF, voiceEnabled: true, consent: "never" };
    await ready();
    expect(mic()).not.toBeNull();
    fireEvent.click(mic()!);
    const card = await screen.findByTestId("ask-consent");
    expect(within(card).getByText("يُحوَّل الصوت إلى نص ولا يُحفظ.")).toBeTruthy();
    expect(getUserMedia).not.toHaveBeenCalled();
    fireEvent.click(within(card).getByRole("button", { name: "أسمح" }));
    await waitFor(() => expect(screen.queryByTestId("ask-consent")).toBeNull());
    expect(getUserMedia).not.toHaveBeenCalled();
    fireEvent.click(mic()!);
    await waitFor(() => expect(screen.getByTestId("ask-voice").textContent).toContain("أستمع…"));
  });

  it("الكتابة بعد الملاحظة تزيلها", async () => {
    transcribeReply = { status: "no_speech" };
    await ready();
    await startRecording();
    fireEvent.click(mic()!);
    await screen.findByText("لم أسمع كلاماً واضحاً. حاول مرة أخرى أو اكتب.");
    fireEvent.change(composer(), { target: { value: "كم" } });
    expect(screen.queryByTestId("ask-voice")).toBeNull();
  });
});
