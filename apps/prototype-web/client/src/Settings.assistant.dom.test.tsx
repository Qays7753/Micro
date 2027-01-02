/** @vitest-environment jsdom */
/*
 * ح7 (أمر «شاشة اسأل مايكرو» 31/12/2026 — DOC-079/WS-277): قسم «المساعد الذكي»
 * في الإعدادات.
 *
 * القبول من الأمر: حالة الإذن وإيقافه (وإيقاف الإذن يوقف الطلب التالي
 * فوراً)، و«ما يتذكّره المساعد» مع حذف كل سطر وتراجعه، وحذف المحادثات؛
 * والمساعد مطفأً يبقى حذف المحادثات فقط.
 */
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getPrototypeLocalStore, usePrototypeServices } from "@/app/PrototypeServicesContext";
import { MemoryLocalStore } from "@/storage/local/MemoryLocalStore";
import { PreferenceService } from "@/application/preferences/preferenceService";
import { ProfileService } from "@/application/profile/profileService";
import { OwnerProfileService } from "@/application/owner/ownerProfileService";
import { ThemeProvider } from "@/contexts/ThemeContext";
import { MoneyVisibilityProvider } from "@/contexts/MoneyVisibilityContext";
import Settings from "@/pages/Settings";
import type { AskAssistantStatus, AskMemoryLine } from "@micro-domain/ask/index.js";
import type { AskHistoryPort } from "@/application/ask/askHistoryService";

vi.mock("@/app/PrototypeServicesContext", () => ({
  usePrototypeServices: vi.fn(),
  getPrototypeLocalStore: vi.fn(),
}));
const mockedGetStore = vi.mocked(getPrototypeLocalStore);
const NOW = "2027-01-15T09:00:00.000Z";

const wouterMocks = vi.hoisted(() => ({ navigate: vi.fn() }));
vi.mock("wouter", () => ({
  useSearch: () => "",
  useLocation: () => ["/settings", wouterMocks.navigate],
  useParams: () => ({}),
  Link: () => null,
}));

const sessionState = vi.hoisted(() => ({
  session: { authenticated: true, identity: { email: "owner@example.com", displayName: "مالك" } },
}));
vi.mock("@/app/useNetworkSession", () => ({ useNetworkSession: () => sessionState }));

const mockedUsePrototypeServices = vi.mocked(usePrototypeServices);

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

const ON: AskAssistantStatus = {
  enabled: true,
  voiceEnabled: false,
  consent: "granted",
  adviceUsed: 0,
  adviceLimit: 5,
};
const OFF: AskAssistantStatus = { ...ON, enabled: false, consent: "never" };

interface Call {
  path: string;
  method: string;
  body: Record<string, unknown>;
}

const fetchMock = vi.fn();
let calls: Call[] = [];
let status: AskAssistantStatus;
let memory: AskMemoryLine[];
const clearAll = vi.fn(async () => true);

const history: AskHistoryPort = {
  loadHistory: async () => [],
  recordExchange: async () => null,
  deleteEntry: async () => true,
  clearAll,
};

const callsTo = (path: string) => calls.filter(call => call.path === path);

beforeEach(() => {
  fetchMock.mockReset();
  clearAll.mockClear();
  calls = [];
  status = ON;
  memory = [
    { id: "a".repeat(8), text: "يشتري الطحين من مخبز الحكيم", createdAt: "2027-01-01T00:00:00.000Z" },
  ];
  vi.stubGlobal(
    "matchMedia",
    vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }),
  );
  /* الخدمات الحقيقية فوق مخزن في الذاكرة (كما في اختبار M-32)؛ مخزن «اسأل» المحلي باب وهمي. */
  const store = new MemoryLocalStore();
  mockedGetStore.mockReturnValue(store);
  mockedUsePrototypeServices.mockReturnValue({
    formDrafts: { clearAll: vi.fn(async () => ({ ok: true })) },
    transfers: undefined,
    preferences: new PreferenceService(store, () => NOW),
    profiles: new ProfileService(store, () => NOW),
    /* ف36: الصفحة الواحدة تركّب «بياناتي» أيضًا — خدمة ملف المالك مطلوبة. */
    ownerProfile: new OwnerProfileService(store),
    dataVersion: 0,
    notifyDataChanged: vi.fn(),
    askHistory: history,
  } as unknown as ReturnType<typeof usePrototypeServices>);
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockImplementation(async (path: string, init?: RequestInit) => {
    calls.push({
      path,
      method: init?.method ?? "GET",
      body: init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {},
    });
    if (path === "/api/ask/assistant") return jsonResponse(status);
    if (path === "/api/ask/consent/revoke") {
      status = { ...status, consent: "revoked" };
      return jsonResponse({ ok: true });
    }
    if (path === "/api/ask/memory" && (init?.method ?? "GET") === "GET")
      return jsonResponse({ lines: memory });
    if (path.startsWith("/api/ask/memory") && init?.method === "DELETE") {
      const id = new URL(path, "http://localhost").searchParams.get("id");
      memory = memory.filter(line => line.id !== id);
      return jsonResponse({ ok: true });
    }
    if (path === "/api/ask/memory" && init?.method === "POST") {
      const body = JSON.parse(String(init?.body)) as { text: string };
      memory = [{ id: "b".repeat(8), text: body.text, createdAt: "2027-01-02T00:00:00.000Z" }, ...memory];
      return jsonResponse({ ok: true, duplicate: false }, 201);
    }
    return jsonResponse({ error: { code: "not_found", message: "غير موجود" } }, 404);
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  cleanup();
});

async function openDataSection() {
  render(
    <ThemeProvider defaultTheme="system" switchable>
      <MoneyVisibilityProvider>
        <Settings />
      </MoneyVisibilityProvider>
    </ThemeProvider>,
  );
  fireEvent.click(await screen.findByTestId("settings-group-data"));
}

describe("ح7 — قسم «المساعد الذكي» في الإعدادات", () => {
  it("المساعد يعمل بإذن معطى: الحالة وزر الإيقاف؛ والضغط يسحب الإذن فتصير الحالة متوقفة ويزول الزر", async () => {
    await openDataSection();
    const section = await screen.findByTestId("settings-assistant");
    await within(section).findByText("المساعد الذكي مفعّل.");
    fireEvent.click(within(section).getByTestId("settings-assistant-stop"));
    await within(section).findByText("المساعد الذكي متوقف.");
    expect(callsTo("/api/ask/consent/revoke")).toHaveLength(1);
    expect(within(section).queryByTestId("settings-assistant-stop")).toBeNull();
  });

  it("«ما يتذكّره المساعد»: السطور مع حذف كل سطر، و«حُذفت.» مع [تراجع] يعيد السطر", async () => {
    await openDataSection();
    const section = await screen.findByTestId("settings-assistant");
    await within(section).findByText("يشتري الطحين من مخبز الحكيم");
    expect(within(section).getByText("معلومات وافقت على حفظها عن مشروعك. قد تُرسل مع أسئلتك.")).toBeTruthy();
    fireEvent.click(within(section).getByRole("button", { name: "احذف" }));
    await within(section).findByText("حُذفت.");
    expect(within(section).queryByText("يشتري الطحين من مخبز الحكيم")).toBeNull();
    expect(
      calls.filter(call => call.path.startsWith("/api/ask/memory") && call.method === "DELETE"),
    ).toHaveLength(1);
    fireEvent.click(within(section).getByRole("button", { name: "تراجع" }));
    await within(section).findByText("يشتري الطحين من مخبز الحكيم");
    const added = callsTo("/api/ask/memory").find(call => call.method === "POST");
    expect(added?.body.text).toBe("يشتري الطحين من مخبز الحكيم");
  });

  it("الذاكرة فارغة: «لم يُحفظ شيء بعد.»", async () => {
    memory = [];
    await openDataSection();
    const section = await screen.findByTestId("settings-assistant");
    await within(section).findByText("لم يُحفظ شيء بعد.");
  });

  it("حذف المحادثات بتأكيد: [إلغاء] لا شيء، و[تأكيد] يمسح محادثات الحساب من الهاتف", async () => {
    await openDataSection();
    const section = await screen.findByTestId("settings-assistant");
    fireEvent.click(within(section).getByTestId("settings-assistant-delete-conversations"));
    fireEvent.click(
      within(await within(section).findByTestId("settings-assistant-confirm")).getByRole("button", {
        name: "إلغاء",
      }),
    );
    expect(clearAll).not.toHaveBeenCalled();
    fireEvent.click(within(section).getByTestId("settings-assistant-delete-conversations"));
    fireEvent.click(
      within(await within(section).findByTestId("settings-assistant-confirm")).getByTestId(
        "settings-assistant-confirm-delete",
      ),
    );
    await waitFor(() => expect(clearAll).toHaveBeenCalledWith("owner@example.com"));
  });

  it("المساعد مطفأ: حذف المحادثات فقط — لا حالة إذن ولا ذاكرة ولا طلب قراءتها", async () => {
    status = OFF;
    await openDataSection();
    const section = await screen.findByTestId("settings-assistant");
    await within(section).findByTestId("settings-assistant-delete-conversations");
    expect(within(section).queryByTestId("settings-assistant-consent")).toBeNull();
    expect(within(section).queryByTestId("settings-assistant-memory")).toBeNull();
    expect(callsTo("/api/ask/memory")).toHaveLength(0);
  });
});
