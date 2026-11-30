/** @vitest-environment jsdom */

/**
 * G2 (R-6 — أمر المالك، الدفعة الأخيرة): «فتح التطبيق» يعني تشغيله، أو
 * الرجوع له بعد 60 دقيقة على الأقل وهو بالخلفية — فحص الانقطاع عند عودة
 * الظهور: العتبة ثابت إعدادات (60 دقيقة بالمكان المسموح للواجهة)، الرجوع
 * بعد 59 دقيقة لا فحص، بعد 60 دقيقة فحص واحد للعودة الواحدة، وكل عودة
 * جديدة بعد العتبة فحصها. (تكرار الطلب للانقطاع نفسه = حدث واحد عند
 * الخادم — يُثبته اختبار الخادم المرفق بهذا الإصلاح في
 * worker/tests/manage.v2.absence.test.ts.)
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  MANAGE_APP_RETURN_ABSENCE_MINUTES,
  absenceCheckDueOnReturn,
  installManageAppReturnAbsenceCheck,
} from "./appReturn";
import * as writes from "./writes";

vi.mock("./writes", () => ({ detectAbsence: vi.fn() }));
const detectAbsenceApi = vi.mocked(writes.detectAbsence);

const T0_MS = Date.parse("2026-11-30T10:00:00.000Z");
let nowMs = T0_MS;
const fakeClock = (): string => new Date(nowMs).toISOString();

function setVisibility(state: "visible" | "hidden"): void {
  Object.defineProperty(document, "visibilityState", { value: state, configurable: true });
  document.dispatchEvent(new Event("visibilitychange"));
}

describe("G2 — R-6 فحص الانقطاع عند الرجوع للتطبيق", () => {
  let uninstall: () => void;

  beforeEach(() => {
    nowMs = T0_MS;
    detectAbsenceApi.mockReset();
    detectAbsenceApi.mockResolvedValue({ absence: null });
    setVisibility("visible");
    uninstall = installManageAppReturnAbsenceCheck(document, fakeClock);
  });

  afterEach(() => {
    uninstall();
    delete (document as { visibilityState?: string }).visibilityState;
    detectAbsenceApi.mockReset();
  });

  it("العتبة ثابت إعدادات R-6: 60 دقيقة (المكان المسموح للواجهة — لا تُقرأ config.ts من العميل)", () => {
    expect(MANAGE_APP_RETURN_ABSENCE_MINUTES).toBe(60);
  });

  it("الرجوع بعد 59 دقيقة: ما في فحص", () => {
    setVisibility("hidden");
    nowMs = T0_MS + 59 * 60_000;
    setVisibility("visible");
    expect(detectAbsenceApi).not.toHaveBeenCalled();
  });

  it("الرجوع بعد 60 دقيقة: في فحص — واحد بس للعودة الواحدة", () => {
    setVisibility("hidden");
    nowMs = T0_MS + 60 * 60_000;
    setVisibility("visible");
    expect(detectAbsenceApi).toHaveBeenCalledTimes(1);
  });

  it("دالة القرار R-6: الحد بالضبط 60 دقيقة يوجب الفحص («على الأقل»)", () => {
    expect(absenceCheckDueOnReturn("2026-11-30T10:00:00.000Z", "2026-11-30T10:59:59.999Z")).toBe(false);
    expect(absenceCheckDueOnReturn("2026-11-30T10:00:00.000Z", "2026-11-30T11:00:00.000Z")).toBe(true);
    expect(absenceCheckDueOnReturn("2026-11-30T10:00:00.000Z", "2026-11-30T12:30:00.000Z")).toBe(true);
  });

  it("عودتان بعد العتبة: فحص لكل عودة (الانقطاع الواحد يبقى حدثًا واحدًا عند الخادم)", () => {
    setVisibility("hidden");
    nowMs = T0_MS + 60 * 60_000;
    setVisibility("visible");
    setVisibility("hidden");
    nowMs = T0_MS + 121 * 60_000;
    setVisibility("visible");
    expect(detectAbsenceApi).toHaveBeenCalledTimes(2);
  });

  it("بلا خلفية مسجّلة (تشغيل جديد): الظهور وحده لا فحص — الفحص عند الفتح يبقى مسؤولية P-10", () => {
    setVisibility("visible");
    expect(detectAbsenceApi).not.toHaveBeenCalled();
  });
});
