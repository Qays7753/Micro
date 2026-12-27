/** @vitest-environment jsdom */
/**
 * قرار المالك (2026-12-01 — إزالة شاشة /setup من تجربة المستخدم كاملة):
 * بوابة الإقلاع بعد الإزالة — لا إعادة توجيه إلى /setup إطلاقًا، والمشروع
 * المحلي يُنشأ صامتًا بالخلفية بقيم افتراضية بلا شاشة ولا سؤال؛ والاسم من
 * مشروع مانج إن وُجد، وإلا الاسم الافتراضي «مشروعي».
 *
 * تُختبر البوابة مباشرة بخدمات وجلسة محاكاة عند حدودها (نمط الاختبارات
 * القشرية نفسه) — التركيب الكامل على التطبيق الحقيقي في ملف مستقل
 * (MicroRouter.setupRedirect.dom.test.tsx).
 */
import { type ReactNode } from "react";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StartupGate, DEFAULT_LOCAL_PROJECT_NAME, manjProjectNameFromSession } from "@/app/StartupGate";
import type { NetworkSession } from "@/application/network";

/* مواقع wouter المتحكم بها — لا توجيه حقيقي في الاختبار. */
const wouterMocks = vi.hoisted(() => ({ location: "/", navigate: vi.fn() }));
vi.mock("wouter", () => ({
  useLocation: () => [wouterMocks.location, wouterMocks.navigate],
}));

/* حالة الجلسة القشرية المتحكم بها. */
const sessionMocks = vi.hoisted(() => ({
  loading: false,
  session: { authenticated: false } as NetworkSession,
}));
vi.mock("@/app/useNetworkSession", () => ({
  useNetworkSession: () => ({
    loading: sessionMocks.loading,
    failed: false,
    session: sessionMocks.session,
    refresh: vi.fn(async () => {}),
    signIn: vi.fn(),
    signOutAndRefresh: vi.fn(async () => {}),
  }),
}));

/* خدمات النموذج المحاكاة عند الحد نفسه (profiles/ownerProfile فقط). */
const servicesMocks = vi.hoisted(() => ({
  profiles: {
    load: vi.fn(),
    create: vi.fn(),
    rename: vi.fn(),
  },
  ownerProfile: {
    ensureLocal: vi.fn(),
  },
}));
vi.mock("@/app/PrototypeServicesContext", () => ({
  usePrototypeServices: () => ({
    profiles: servicesMocks.profiles,
    ownerProfile: servicesMocks.ownerProfile,
    dataVersion: 0,
  }),
}));

function Probe() {
  return <section data-testid="gate-children">محتوى</section>;
}

const profile = (activityName: string, updatedAt = "2026-12-01T00:00:00.000Z") => ({
  id: "local-profile",
  activityName,
  currency: "JOD",
  activityType: "custom_craft",
  createdAt: updatedAt,
  updatedAt,
});

const workspaceSession = (name: string): NetworkSession => ({
  authenticated: true,
  identity: { email: "owner@example.test", displayName: "المالك" },
  isAdmin: false,
  /* M-06 (أمر 27/12/2026): مصدر الاسم صار session.project — المشروع
   * الواحد المشترك — بدل مساحة العمل الأولى. */
  project: { id: "prj_1", name, manageReady: true },
  workspaces: [
    { id: "ws_1", displayName: name, role: "owner", capabilities: { market: true, delivery: true } },
  ],
  vendor: null,
  driver: null,
});

beforeEach(() => {
  vi.clearAllMocks();
  wouterMocks.location = "/";
  wouterMocks.navigate.mockClear();
  sessionMocks.loading = false;
  sessionMocks.session = { authenticated: false };
  servicesMocks.profiles.load.mockResolvedValue({ ok: true, value: null });
  servicesMocks.profiles.create.mockImplementation(async (name: string) => ({
    ok: true,
    profile: profile(name),
    created: true,
  }));
  servicesMocks.profiles.rename.mockImplementation(async (name: string) => ({
    ok: true,
    outcome: "renamed",
    profile: profile(name),
  }));
  servicesMocks.ownerProfile.ensureLocal.mockResolvedValue({ ok: true, value: null });
});

afterEach(() => {
  cleanup();
});

describe("قرار المالك (2026-12-01) — لا /setup إطلاقًا، والتأسيس صامت بالخلفية", () => {
  it("مستخدم جديد بلا مشروع ولا جلسة: الأطفال يُرسمون فورًا ولا إعادة توجيه إلى /setup أبدًا", async () => {
    render(
      <StartupGate>
        <Probe />
      </StartupGate>,
    );
    expect(await screen.findByTestId("gate-children")).toBeTruthy();
    expect(wouterMocks.navigate).not.toHaveBeenCalled();
    /* لا شاشة إعداد: التأسيس صامت لا يلمس التنقل. */
    expect(wouterMocks.location).toBe("/");
  });

  it("جلسة ضيف مستقرة: المشروع المحلي يُنشأ صامتًا بالاسم الافتراضي ثم هوية المالك", async () => {
    render(
      <StartupGate>
        <Probe />
      </StartupGate>,
    );
    expect(await screen.findByTestId("gate-children")).toBeTruthy();
    await waitFor(() => {
      expect(servicesMocks.profiles.create).toHaveBeenCalledTimes(1);
    });
    expect(servicesMocks.profiles.create).toHaveBeenCalledWith(DEFAULT_LOCAL_PROJECT_NAME);
    await waitFor(() => {
      expect(servicesMocks.ownerProfile.ensureLocal).toHaveBeenCalled();
    });
  });

  it("اسم مشروع مانج موجود وقت التأسيس: يُنشأ المشروع المحلي باسمه لا بالاسم الافتراضي", async () => {
    sessionMocks.session = workspaceSession("حلويات ليان");
    render(
      <StartupGate>
        <Probe />
      </StartupGate>,
    );
    expect(await screen.findByTestId("gate-children")).toBeTruthy();
    await waitFor(() => {
      expect(servicesMocks.profiles.create).toHaveBeenCalledTimes(1);
    });
    expect(servicesMocks.profiles.create).toHaveBeenCalledWith("حلويات ليان");
  });

  it("جلسة محققة بلا مساحة عمل: الاسم الافتراضي («مشروعي») لا اسمًا مبتكرًا ثانيًا", async () => {
    sessionMocks.session = {
      authenticated: true,
      identity: { email: "owner@example.test", displayName: "المالك" },
      workspaces: [],
      vendor: null,
      driver: null,
    };
    render(
      <StartupGate>
        <Probe />
      </StartupGate>,
    );
    expect(await screen.findByTestId("gate-children")).toBeTruthy();
    await waitFor(() => {
      expect(servicesMocks.profiles.create).toHaveBeenCalledWith(DEFAULT_LOCAL_PROJECT_NAME);
    });
  });

  it("الجلسة لم تستقر بعد: لا تأسيس قبلها — والتطبيق لا يُحجَب (الأطفال يُرسمون)", async () => {
    sessionMocks.loading = true;
    render(
      <StartupGate>
        <Probe />
      </StartupGate>,
    );
    expect(await screen.findByTestId("gate-children")).toBeTruthy();
    /* الانتظار يسمح بالرسم — لا حجب الشاشة الأولى على الجلسة أبدًا. */
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(servicesMocks.profiles.create).not.toHaveBeenCalled();
  });

  it("مشروع محلي قائم باسم المالك: لا إنشاء ثانٍ أبدًا — وهوية المالك تُضمن فقط", async () => {
    servicesMocks.profiles.load.mockResolvedValue({ ok: true, value: profile("ورشة الروابط") });
    sessionMocks.session = workspaceSession("حلويات ليان");
    render(
      <StartupGate>
        <Probe />
      </StartupGate>,
    );
    expect(await screen.findByTestId("gate-children")).toBeTruthy();
    await waitFor(() => {
      expect(servicesMocks.ownerProfile.ensureLocal).toHaveBeenCalledTimes(1);
    });
    expect(servicesMocks.profiles.create).not.toHaveBeenCalled();
    /* اسم المالك اليدوي لا يُداس باسم مانج أبدًا. */
    expect(servicesMocks.profiles.rename).not.toHaveBeenCalled();
  });

  it("مشروع محلي بالاسم الافتراضي واسم مانج ظاهر: مزامنة صامتة إلى اسم مانج", async () => {
    servicesMocks.profiles.load.mockResolvedValue({ ok: true, value: profile(DEFAULT_LOCAL_PROJECT_NAME) });
    sessionMocks.session = workspaceSession("حلويات ليان");
    render(
      <StartupGate>
        <Probe />
      </StartupGate>,
    );
    expect(await screen.findByTestId("gate-children")).toBeTruthy();
    await waitFor(() => {
      expect(servicesMocks.profiles.rename).toHaveBeenCalledTimes(1);
    });
    expect(servicesMocks.profiles.rename).toHaveBeenCalledWith("حلويات ليان", "2026-12-01T00:00:00.000Z");
    expect(servicesMocks.profiles.create).not.toHaveBeenCalled();
  });

  it("الأسماء الافتراضية المتساوية: لا مزامنة زائدة فوق اسم مطابق", async () => {
    servicesMocks.profiles.load.mockResolvedValue({ ok: true, value: profile(DEFAULT_LOCAL_PROJECT_NAME) });
    sessionMocks.session = workspaceSession(DEFAULT_LOCAL_PROJECT_NAME);
    render(
      <StartupGate>
        <Probe />
      </StartupGate>,
    );
    expect(await screen.findByTestId("gate-children")).toBeTruthy();
    await waitFor(() => {
      expect(servicesMocks.ownerProfile.ensureLocal).toHaveBeenCalled();
    });
    expect(servicesMocks.profiles.rename).not.toHaveBeenCalled();
  });

  it("أسطح متصلة (ضيف السوق): لا تأسيس قسري — نفس حدود الإعادة القديمة", async () => {
    wouterMocks.location = "/market/listing/lst_1";
    render(
      <StartupGate>
        <Probe />
      </StartupGate>,
    );
    expect(await screen.findByTestId("gate-children")).toBeTruthy();
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(servicesMocks.profiles.create).not.toHaveBeenCalled();
    expect(wouterMocks.navigate).not.toHaveBeenCalled();
  });

  it("فشل الإنشاء صامت: الأطفال يبقون مرسومين ولا إعادة توجيه — والإقلاع التالي يعيد المحاولة", async () => {
    servicesMocks.profiles.create.mockResolvedValue({
      ok: false,
      code: "storage_error",
      message: "تعذر الحفظ",
    });
    render(
      <StartupGate>
        <Probe />
      </StartupGate>,
    );
    expect(await screen.findByTestId("gate-children")).toBeTruthy();
    await waitFor(() => {
      expect(servicesMocks.profiles.create).toHaveBeenCalledTimes(1);
    });
    expect(wouterMocks.navigate).not.toHaveBeenCalled();
  });
});

describe("manjProjectNameFromSession — مصدر اسم المشروع المشترك وحده", () => {
  it("الضيف بلا اسم، والمسافة الفارغة لا اسم، واسم المشروع المشترك هو الاسم", () => {
    expect(manjProjectNameFromSession({ authenticated: false })).toBeNull();
    expect(manjProjectNameFromSession(workspaceSession("   "))).toBeNull();
    expect(manjProjectNameFromSession(workspaceSession("حلويات ليان"))).toBe("حلويات ليان");
  });
});
