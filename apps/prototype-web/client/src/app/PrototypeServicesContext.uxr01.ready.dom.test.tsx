/** @vitest-environment jsdom */

/*
 * UXR-01 (أمر UXR-W01 — قبول A01، F-001/PERF-004): اختبار انحدار للسبب الجذري
 * المثبت لتعليق الرئيسية عند الإقلاع البارد — السلسلة الكسولة تُنشر في سياق
 * الخدمات فور اكتمال تحميلها حتى لو لم تتغير أي اعتمادية أخرى بعدها.
 *
 * M6.1 (المرحلة ٦ — جرد الحذف): سلسلة الرئيسية القديمة (المشتريات ← مركز
 * التحكم) حُذفت مع خدماتها — العقد نفسه (UXR-01/R1-F2) أُعيد إرساؤه على
 * السلسلتين الكسولتين الباقيتين: النقل/الاستعادة ثم دورة حساب T01 المحفوظ.
 * المزوّد الحقيقي يُركَّب فوق fake-indexeddb؛ الاستيرادات الكسولة كلها
 * تستبدل بكعبات فورية عدا بوابتي الاختبار اللتين يفتحهما الاختبار بالترتيب
 * داخل التركيبة نفسها — فتهدأ كل الخدمات الأخرى قبلهما ولا يبقى بعدها أي
 * محدّث لقيمة السياق (لا كتابة ولا dataVersion). الإصلاح يضع قيمة الخدمة
 * نفسها داخل مصفوفة اعتماديات الـmemo (نمط R1-F2 الموثق) إلى جانب حالة
 * التجهيز المنشورة معها — فإذا غيّر أحد لاحقًا آلة حالة التجهيز وأصبح
 * تحديث الخدمة لا يتزامن مع تغيّر الحالة، تبقى النشرة صحيحة ولن يعود تعليق
 * «جارٍ تجهيز مشروعك…» الذي تفكّه أي كتابة — ولذلك يثبت الاختبار أيضًا
 * بقاء نسخة الخدمة نفسها عند رفع dataVersion بعد النشر.
 */
import "fake-indexeddb/auto";
import React from "react";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PrototypeServicesProvider, usePrototypeServices } from "@/app/PrototypeServicesContext";

const gates = vi.hoisted(() => {
  let releaseTransfers: () => void = () => {};
  let releasePlanning: () => void = () => {};
  const transfersGate = new Promise<void>(resolve => {
    releaseTransfers = resolve;
  });
  const planningGate = new Promise<void>(resolve => {
    releasePlanning = resolve;
  });
  return { transfersGate, planningGate, releaseTransfers, releasePlanning };
});

vi.mock("@/application/transfers/localTransferService", () =>
  gates.transfersGate.then(() => ({
    LocalTransferService: class MockLocalTransferServiceUxr01 {},
  })),
);
vi.mock("@/application/estimates/planningCalculationLifecycle", () =>
  gates.planningGate.then(() => ({
    PlanningCalculationLifecycleService: class MockPlanningCalculationsUxr01 {},
  })),
);
vi.mock("@/application/security", () => ({
  retireLocalLockRecord: async () => undefined,
}));

type ServicesSnapshot = ReturnType<typeof usePrototypeServices>;

function ContextProbe({ capture }: { capture: { current: ServicesSnapshot | null } }) {
  const services = usePrototypeServices();
  capture.current = services;
  return null;
}

const flush = async (ticks = 5) => {
  for (let i = 0; i < ticks; i += 1) await new Promise(resolve => setTimeout(resolve, 0));
};

describe("PrototypeServicesContext — UXR-01 lazy service publication (W01, re-anchored M6.1)", () => {
  afterEach(() => {
    cleanup();
  });

  it("publishes each lazy service the moment its gated import settles — honest loading, no later dependency change, stable instance", async () => {
    const capture: { current: ServicesSnapshot | null } = { current: null };
    render(
      <PrototypeServicesProvider>
        <ContextProbe capture={capture} />
      </PrototypeServicesProvider>,
    );
    /* (١) كل الاستيرادات الأخرى هدأت (كعبات فورية)؛ السلسلتان الكسولتان
     * ما زالتان خلف بوبتي الاختبار — الحالة الصادقة «جارٍ تجهيز» (null). */
    await flush();
    expect(capture.current?.transfers ?? null).toBeNull();
    expect(capture.current?.planningCalculations ?? null).toBeNull();
    /* (٢) بوابة النقل تفتح: الخدمة تُبنَى وتُنشر، ودورة التخطيط ما زالت
     * قيد الاستيراد. */
    await act(async () => {
      gates.releaseTransfers();
      await flush();
    });
    expect(capture.current?.transfers ?? null).not.toBeNull();
    expect(capture.current?.planningCalculations ?? null).toBeNull();
    /* (٣) بوابة دورة التخطيط تفتح — لا كتابة ولا dataVersion بعدها أبدًا:
     * النشرة إلى السياق يجب أن تتم هنا فورًا؛ عيب الـmemo (F-001) هو أن
     * تظل القيمة null بعد هذا الحدث إلى أن تكتب الجلسة شيئًا. */
    await act(async () => {
      gates.releasePlanning();
      await flush();
    });
    expect(capture.current?.planningCalculations ?? null).not.toBeNull();
    /* (٤) S5-08: كتابة ترفع dataVersion تعيد تغليف السياق فقط — نسخة
     * الخدمة نفسها تبقى (لا إعادة بناء خدمات عند كل كتابة). */
    const beforeTransfers = capture.current?.transfers;
    const beforePlanning = capture.current?.planningCalculations;
    await act(async () => {
      capture.current?.notifyDataChanged();
      await flush();
    });
    expect(capture.current?.transfers).toBe(beforeTransfers);
    expect(capture.current?.planningCalculations).toBe(beforePlanning);
  });
});
