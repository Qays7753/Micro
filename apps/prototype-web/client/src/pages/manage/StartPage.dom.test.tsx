/** @vitest-environment jsdom */

/*
 * M5.1 (مانج-في₂ المرحلة 5 — UX P-01 + §5 OP-SETUP + G-08): اختبارات شاشة
 * البداية — الترتيب الحرفي للمحتوى، سؤال الصناديق، «لا أعرف الآن» وتعطيل
 * الحقل مع التلميح، الصفر المقبول، تعطيل «ابدأ» حتى اكتمال الصناديق
 * (G-08)، E-NAME-REQUIRED تحت الحقل، E-AMOUNT تحت حقل المبلغ، عبء الإرسال
 * بالفلس الصحيح، والعودة إلى «مشروعي الآن» بعد الحفظ بلا رسالة نجاح.
 */
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import StartPage from "@/pages/manage/StartPage";
import { MANAGE_STRINGS_AR } from "@/application/manage/strings";
import { ApiError } from "@/application/network/apiClient";
import * as api from "@/application/manage/api";
import { useNetworkSession } from "@/app/useNetworkSession";

const navigate = vi.fn();
vi.mock("wouter", () => ({
  useLocation: () => ["/manage/start", navigate],
}));

vi.mock("@/application/manage/api", () => ({
  setupProject: vi.fn(),
}));

const setupProject = vi.mocked(api.setupProject);

/* مراجعة الكود على PR #479 (الخطأ 5): الشاشة تستدعي refresh من
 * useNetworkSession بعد نجاح الحفز وقبل العودة — المحاكاة تحمل حالة React
 * فتُظهر الجلسة المشروع عند refresh كما يفعل الخطاف الحقيقي. */
const sessionMocks = vi.hoisted(() => ({
  refresh: vi.fn(),
  resetStore: () => {},
}));

vi.mock("@/app/useNetworkSession", async () => {
  const React = await import("react");
  /* مخزن مشترك بuseSyncExternalStore — كل مستهلك (الشاشة والمسبر) يرى
   * الجلسة نفسها كما يفعل الخطاف الحقيقي فوق مزوّد القشرة. */
  let session: { authenticated: boolean; project?: { id: string; name: string; manageReady: boolean } } = {
    authenticated: true,
  };
  sessionMocks.resetStore = () => {
    session = { authenticated: true };
    emit();
  };
  const listeners = new Set<() => void>();
  const emit = () => {
    for (const listener of listeners) listener();
  };
  return {
    useNetworkSession: () => {
      const current = React.useSyncExternalStore(
        (listener: () => void) => {
          listeners.add(listener);
          return () => {
            listeners.delete(listener);
          };
        },
        () => session,
      );
      const refresh = React.useCallback(async () => {
        sessionMocks.refresh();
        session = { ...current, project: { id: "p1", name: "مطبخ أم ليث", manageReady: true } };
        emit();
      }, [current]);
      return {
        session: current,
        refresh,
        loading: false,
        failed: false,
        signIn: () => undefined,
        signOutAndRefresh: async () => undefined,
      };
    },
  };
});

/** مستهلك session.project كصفحة الحساب — يبرهن ظهور المشروع بعد الحفظ
 * بلا إعادة تحميل. */
function SessionProjectProbe() {
  const { session } = useNetworkSession();
  return <p data-testid="r479-session-project">{session.project?.name ?? "لا مشروع"}</p>;
}

beforeEach(() => {
  navigate.mockReset();
  setupProject.mockReset();
  sessionMocks.refresh.mockReset();
  sessionMocks.resetStore();
});

afterEach(cleanup);

/** أداء «ابدأ» بعد تعبئة النموذج الأساسي (صندوق واحد معروف). */
async function fillAndStart(overrides: { name?: string; cash?: string } = {}) {
  fireEvent.change(screen.getByTestId("manage-start-name"), {
    target: { value: overrides.name ?? "مطبخ أم ليث" },
  });
  fireEvent.change(screen.getByTestId("manage-start-cash"), {
    target: { value: overrides.cash ?? "85" },
  });
  fireEvent.click(screen.getByRole("button", { name: MANAGE_STRINGS_AR["a.start"] }));
}

describe("M5.1 — P-01 البداية (UX P-01)", () => {
  it("يعرض الحقول الحرفية بالترتيب: اسم المشروع، سؤال الصناديق، رصيد النقد، «ابدأ»", () => {
    render(<StartPage />);
    /* #54 (المرحلة 2-ج): العنوان «ابدأ مشروعك» (كان «اسم المشروع» عنواناً
     * وتسمية معاً) — والتسمية تبقى للحقل. */
    expect(screen.getByText(MANAGE_STRINGS_AR["t.start_project"])).toBeTruthy();
    expect(screen.getByLabelText(MANAGE_STRINGS_AR["t.project_name"])).toBeTruthy();
    expect(screen.getByText(MANAGE_STRINGS_AR["t.boxes_q"])).toBeTruthy();
    expect(screen.getByRole("button", { name: MANAGE_STRINGS_AR["t.cash_only"] })).toBeTruthy();
    expect(screen.getByRole("button", { name: MANAGE_STRINGS_AR["t.cash_account"] })).toBeTruthy();
    expect(screen.getByTestId("manage-start-cash")).toBeTruthy();
    expect(screen.getByRole("button", { name: MANAGE_STRINGS_AR["a.start"] })).toBeTruthy();
    /* «نقد فقط» هو المختار الافتراضي — لا سطر حساب قبل اختيار صندوقين. */
    expect(screen.queryByTestId("manage-start-account")).toBeNull();
  });

  it("التركيز التلقائي على اسم المشروع (أول عنصر — هدف أقل من دقيقة)", () => {
    render(<StartPage />);
    expect(document.activeElement?.id).toBe("manage-start-name");
  });

  it("«نقد + حساب» يظهر سطر الحساق و«غير معروف حالياً» لكل صندوق", () => {
    render(<StartPage />);
    fireEvent.click(screen.getByRole("button", { name: MANAGE_STRINGS_AR["t.cash_account"] }));
    expect(screen.getByTestId("manage-start-account")).toBeTruthy();
    const unknownChecks = screen.getAllByLabelText(MANAGE_STRINGS_AR["t.unknown_now"]);
    expect(unknownChecks).toHaveLength(2);
  });

  it("«غير معروف حالياً» يعطّل حقل المبلغ ويعرض التلميح — والزر يتفعل به (G-08)", () => {
    render(<StartPage />);
    const start = screen.getByRole("button", { name: MANAGE_STRINGS_AR["a.start"] }) as HTMLButtonElement;
    /* الحقل الفارغ يبقي الزر معطلاً (G-08). */
    expect(start.disabled).toBe(true);
    fireEvent.change(screen.getByTestId("manage-start-cash"), { target: { value: "85" } });
    expect(start.disabled).toBe(false);
    fireEvent.click(screen.getAllByLabelText(MANAGE_STRINGS_AR["t.unknown_now"])[0]!);
    expect((screen.getByTestId("manage-start-cash") as HTMLInputElement).disabled).toBe(true);
    expect(screen.getByText(MANAGE_STRINGS_AR["t.unknown_hint"])).toBeTruthy();
    /* المجهول وحده يكفي لتفعيل «ابدأ» (G-08) — والنص يبقى محفوظاً لا ممسوحاً. */
    expect(start.disabled).toBe(false);
    expect((screen.getByTestId("manage-start-cash") as HTMLInputElement).value).toBe("85");
  });

  it("الصفر مقبول كرصيد افتتاحي معروف", async () => {
    render(<StartPage />);
    await fillAndStart({ cash: "0" });
    await waitFor(() =>
      expect(setupProject).toHaveBeenCalledWith(
        expect.objectContaining({
          boxes: [{ kind: "cash", opening: { openingFils: 0 } }],
        }),
      ),
    );
  });

  it("اسم فارغ: E-NAME-REQUIRED تحت حقل الاسم ولا نداء إرسال", async () => {
    render(<StartPage />);
    await fillAndStart({ name: "  " });
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(MANAGE_STRINGS_AR["E-NAME-REQUIRED"]);
    expect(setupProject).not.toHaveBeenCalled();
  });

  it("مبلغ غير صالح: E-AMOUNT تحت حقل الصندوق ولا نداء إرسال", async () => {
    render(<StartPage />);
    await fillAndStart({ cash: "12.1234" });
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(MANAGE_STRINGS_AR["E-AMOUNT"]);
    expect(setupProject).not.toHaveBeenCalled();
  });

  it("OP-SETUP بالإدخال الصحيح بالفلس ثم العودة إلى «مشروعي الآن»", async () => {
    render(<StartPage />);
    await fillAndStart({ cash: "85.5" });
    await waitFor(() => expect(setupProject).toHaveBeenCalledTimes(1));
    expect(setupProject).toHaveBeenCalledWith({
      requestId: expect.any(String),
      projectName: "مطبخ أم ليث",
      boxes: [{ kind: "cash", opening: { openingFils: 85500 } }],
    });
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/"));
  });

  it("مراجعة PR #479 (الخطأ 5): بعد نجاح الحفظ تُحدَّث جلسة الشبكة قبل العودة — المشروع يظهر بلا إعادة تحميل", async () => {
    render(
      <>
        <StartPage />
        <SessionProjectProbe />
      </>,
    );
    expect(screen.getByTestId("r479-session-project").textContent).toBe("لا مشروع");
    await fillAndStart({ cash: "85" });
    await waitFor(() => expect(setupProject).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/"));
    /* refresh استُدعي مرة واحدة قبل العودة (ترتيبه أولاً). */
    expect(sessionMocks.refresh).toHaveBeenCalledTimes(1);
    expect(sessionMocks.refresh.mock.invocationCallOrder[0]!).toBeLessThan(
      navigate.mock.invocationCallOrder[0]!,
    );
    /* المشروع في الجلسة الآن — بلا إعادة تحميل. */
    await waitFor(() => expect(screen.getByTestId("r479-session-project").textContent).toBe("مطبخ أم ليث"));
  });

  it("صندوقان مع مجهول للحساب: الرسالة تحمل unknown للحساب ورقماً للنقد", async () => {
    render(<StartPage />);
    fireEvent.click(screen.getByRole("button", { name: MANAGE_STRINGS_AR["t.cash_account"] }));
    fireEvent.change(screen.getByTestId("manage-start-name"), {
      target: { value: "مطبخ أم ليث" },
    });
    fireEvent.change(screen.getByTestId("manage-start-cash"), { target: { value: "100" } });
    fireEvent.click(screen.getAllByLabelText(MANAGE_STRINGS_AR["t.unknown_now"])[1]!);
    fireEvent.click(screen.getByRole("button", { name: MANAGE_STRINGS_AR["a.start"] }));
    await waitFor(() => expect(setupProject).toHaveBeenCalledTimes(1));
    expect(setupProject).toHaveBeenCalledWith(
      expect.objectContaining({
        boxes: [
          { kind: "cash", opening: { openingFils: 100000 } },
          { kind: "account", opening: { unknown: true } },
        ],
      }),
    );
  });

  it("رفض الخادم (E-BOX-LIMIT) يُعرض أعلى الورقة دون مسح المدخلات (C-08)", async () => {
    render(<StartPage />);
    setupProject.mockRejectedValueOnce(
      /* ن3 (المرحلة 2-ج): الإعداد لحساب له مشروع يُرفض بE-PROJECT-READY
       * (كان E-BOX-LIMIT المشترك). */
      new ApiError(400, { code: "e-project-ready", message: "ready", details: { code: "E-PROJECT-READY" } }),
    );
    await fillAndStart();
    expect(await screen.findAllByText(MANAGE_STRINGS_AR["E-PROJECT-READY"])).not.toHaveLength(0);
    expect((screen.getByTestId("manage-start-name") as HTMLInputElement).value).toBe("مطبخ أم ليث");
    expect((screen.getByTestId("manage-start-cash") as HTMLInputElement).value).toBe("85");
  });

  it("انقطاع الاتصال عند الحفظ: E-OFFLINE ولا يُحفظ شيء (T56)", async () => {
    render(<StartPage />);
    setupProject.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await fillAndStart();
    expect(await screen.findAllByText(MANAGE_STRINGS_AR["E-OFFLINE"])).not.toHaveLength(0);
  });
});
