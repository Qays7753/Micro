/** @vitest-environment jsdom */
/**
 * سوق-3 (أمر المالك 25/12/2026 — المرحلة 1-ب): كل ورقة تُفتح من ورقة أخرى
 * كانت تغلق نفسها فوراً — إغلاق الأولى يستدعي history.back() وهو غير فوري،
 * فتضيف الثانية سجلها ثم يصل الرجوع فيزيل سجل الثانية ويغلقها لحظة
 * ظهورها (إعلاناتي ← «⋯» ← «أوقف»/«احذف»، والإعلان ← «المزيد» ← «أبلغ
 * عن الإعلان»، و«كل الفلاتر» ← «الموقع»).
 *
 * الإصلاح: علامة يتيم module-level — الثانية تستبدل أثر اليتيم بدل الدفع
 * فوقه، والرجوع المؤجل setTimeout(0) لا يعمل إلا إن بقي أثر اليتيم هو
 * الحالي، وأول سطر في onPopState يمنع إغلاق الورقتين معاً.
 *
 * القبول كما في الأمر: كل مسار يُبقي الورقة الثانية بعد ثانية، وزر الرجوع
 * يغلقها وحدها ويبقى في الصفحة. المحاكاة هنا بتسلسل pushState/popState
 * المؤجل الحقيقي (history.back() الفعلي في jsdom لا أحداث ملفقة)؛ التحقق
 * في متصفح حقيقي موقوف على بيئة به متصفح (مذكور في التقرير).
 */
import React, { useState } from "react";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MarketSheet } from "@/components/market";

afterEach(() => {
  cleanup();
});

const flush = () => new Promise(resolve => setTimeout(resolve, 30));

/* أب يحاكي فتح ورقة من ورقة: «افتح الثانية» يغلق الأولى ويفتح الثانية في
 * الرسم نفسه — التوقيت الحرفي للخلل (تنظيف الأولى قبل أثر الثانية):
 * نمط إعلاناتي ← «⋯» ← «أوقف»، والإعلان ← «المزيد» ← «أبلغ»،
 * وكل الفلاتر ← «الموقع». */
function SheetSwitcher() {
  const [first, setFirst] = useState(true);
  const [second, setSecond] = useState(false);
  return (
    <>
      <MarketSheet title="الأولى" open={first} onDismiss={() => setFirst(false)}>
        <button
          type="button"
          onClick={() => {
            setFirst(false);
            setSecond(true);
          }}
        >
          افتح الثانية
        </button>
      </MarketSheet>
      <MarketSheet title="الثانية" open={second} onDismiss={() => setSecond(false)}>
        <p>محتوى الثانية</p>
      </MarketSheet>
    </>
  );
}

/* ورقتان مكدستان فعلاً: الأولى مفتوحة والثانية فوقها بدفع حقيقي — لمسار
 * «زر الرجوع يغلقها وحدها» (ورقة فوق ورقة). */
function StackedSheets() {
  const [bottom, setBottom] = useState(true);
  const [top, setTop] = useState(true);
  return (
    <>
      <MarketSheet title="السفلى" open={bottom} onDismiss={() => setBottom(false)}>
        <p>محتوى السفلى</p>
      </MarketSheet>
      <MarketSheet title="العلوية" open={top} onDismiss={() => setTop(false)}>
        <p>محتوى العلوية</p>
      </MarketSheet>
    </>
  );
}

describe("سوق-3: الورقة المفتوحة من ورقة أخرى لا تغلق نفسها", () => {
  it("التبديل: الثانية تبقى بعد ثانية كاملة، والرجوع يغلقها وحدها ويبقى في الصفحة", async () => {
    render(<SheetSwitcher />);
    /* الأولى مفتوحة أصلاً */
    expect(screen.getByText("افتح الثانية")).toBeTruthy();

    /* فتح الثانية من الأولى — الإغلاق البرمجي للأولى والفتح في رسم واحد */
    screen.getByText("افتح الثانية").click();
    await flush();

    /* بعد ثانية كاملة: الثانية ما زالت مفتوحة لم تُغلق نفسها لحظة
     * ظهورها (الخلل القديم كان يغلقها خلال الجزء من الثانية). */
    await new Promise(resolve => setTimeout(resolve, 1000));
    expect(screen.getByText("محتوى الثانية")).toBeTruthy();
    /* والأولى أغلقت فعلاً */
    expect(screen.queryByText("افتح الثانية")).toBeNull();

    /* الرجوع (زر النظام) يغلق الثانية وحدها ويبقى في الصفحة: عمق
     * التاريخ لم ينهر والحالة عادت لما قبل الورقة (بلا أثر ميت). */
    const depthBefore = window.history.length;
    window.history.back();
    await waitFor(() => {
      expect(screen.queryByText("محتوى الثانية")).toBeNull();
    });
    expect(window.history.length).toBe(depthBefore);
    expect((window.history.state as { mkSheet?: string } | null)?.mkSheet).toBeUndefined();
  });

  it("ورقة فوق ورقة: الرجوع يغلق العلوية وحدها والسفلى تبقى", async () => {
    render(<StackedSheets />);
    expect(screen.getByText("محتوى السفلى")).toBeTruthy();
    expect(screen.getByText("محتوى العلوية")).toBeTruthy();

    /* رجوع النظام: العلوية تُغلق وحدها — السفلى لا تغلق معها (الرجوع
     * القديم كان يغلقهما معاً). */
    window.history.back();
    await waitFor(() => {
      expect(screen.queryByText("محتوى العلوية")).toBeNull();
    });
    expect(screen.getByText("محتوى السفلى")).toBeTruthy();
  });

  it("الإغلاق بـ«✕» ثم فتح ورقة جديدة: لا رجوع ميت ولا إغلاق لحظي", async () => {
    const onDismissFirst = vi.fn();
    const onDismissSecond = vi.fn();
    /* تكملة (مراجعة Manus): الإغلاق بـ«✕» نفسه يفتح الورقة الجديدة في
     * الرسم نفسه — أسوأ توقيت للخلل القديم: رجوع الأولى (غير الفوري)
     * لم يصل بعد، فأي دفعة فوق أثرها كانت تُستهلك بذلك الرجوع القادم
     * فتُغلق الجديدة لحظة ظهورها ويبقى أثر الأولى ميتاً. */
    function CloseThenReopen() {
      const [first, setFirst] = useState(true);
      const [second, setSecond] = useState(false);
      return (
        <>
          <MarketSheet
            title="الأولى"
            open={first}
            onDismiss={() => {
              onDismissFirst();
              setFirst(false);
              setSecond(true);
            }}
          >
            <p>محتوى الأولى</p>
          </MarketSheet>
          <MarketSheet
            title="الجديدة"
            open={second}
            onDismiss={() => {
              onDismissSecond();
              setSecond(false);
            }}
          >
            <p>محتوى الجديدة</p>
          </MarketSheet>
        </>
      );
    }
    /* قاعدة نظيفة تحت الورقة — أثر مستقل عن اختبارات الملف السابقة. */
    window.history.pushState({ pageBase: true }, "");
    render(<CloseThenReopen />);
    expect(screen.getByText("محتوى الأولى")).toBeTruthy();
    const depthWithOneSheet = window.history.length;

    /* الإغلاق بـ«✕» — والورقة الجديدة تُفتح في اللحظة نفسها */
    screen.getByRole("button", { name: "إغلاق" }).click();
    await flush();
    expect(onDismissFirst).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("محتوى الأولى")).toBeNull();

    /* لا إغلاق لحظياً: الجديدة باقية بعد مرور نافذة الرجوع المؤجل كاملة
     * (الخلل القديم كان يغلقها هنا — رجوع الأولى يستهلك أثرها). */
    await new Promise(resolve => setTimeout(resolve, 1000));
    expect(screen.getByText("محتوى الجديدة")).toBeTruthy();
    expect(onDismissSecond).not.toHaveBeenCalled();

    /* لا رجوع ميت: أثر الأولى استُبدل بأثر الجديدة لا دفع فوقه — العمق
     * كما كان بورقة واحدة بالضبط (الخلل القديم كان يدفعه فوقه فيزيد). */
    expect(window.history.length).toBe(depthWithOneSheet);

    /* ورجوع النظام الواحد يغلق الجديدة وحدها ويهبط على الصفحة (القاعدة)
     * لا على أثر ورقة ميتة — ثم لا شيء فوق القاعدة. */
    window.history.back();
    await waitFor(() => {
      expect(screen.queryByText("محتوى الجديدة")).toBeNull();
    });
    expect(onDismissSecond).toHaveBeenCalledTimes(1);
    expect(
      (window.history.state as { mkSheet?: string; pageBase?: boolean } | null)?.mkSheet,
    ).toBeUndefined();
    expect((window.history.state as { pageBase?: boolean } | null)?.pageBase).toBe(true);
  });
});
