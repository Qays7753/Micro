/** @vitest-environment jsdom */
/**
 * أمر أساس القالب 2/1/2027 — البند 4: الأجزاء المشتركة — اختبارات الحالة.
 *
 * القبول: اختبارات مكونات لكل حالة (قالب النموذج، سطر الأثر في حالاته،
 * الحالات الخاصة: تحميل بلا صفر كاذب، مبالغ مخفية، ضغط مرتين، والرجوع
 * بلا ضياع لما كُتب).
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ManageFormFrame } from "@/components/manage/ManageFormFrame";
import { AmountField } from "@/components/manage/AmountField";
import { paidOfText } from "@/components/manage/OrderRow";
import { effectLines } from "@/application/manage/presentation";
import { MANAGE_STRINGS_AR as S } from "@/application/manage/strings";
import { setAmountsHidden } from "@/lib/moneyVisibility";
import type { ManageEffect } from "@/application/manage/api";
import type { ManageSave, ManageSaveStatus } from "@/components/manage/useManageSave";

function saveWith(status: ManageSaveStatus, run = vi.fn(), check = vi.fn()): ManageSave<unknown> {
  return {
    status,
    error: null,
    result: null,
    run,
    check,
    hasPending: false,
  } as unknown as ManageSave<unknown>;
}

afterEach(() => {
  cleanup();
  setAmountsHidden(false);
});

const effect: ManageEffect = {
  boxes: [{ kind: "cash", before: 97_800, after: 96_800, beforeText: "97.800 د", afterText: "96.800 د" }],
  netProfit: { before: -1_500, after: -2_500, beforeText: "-1.500 د", afterText: "-2.500 د" },
  people: [{ name: "رنا", toMe: { before: 500, after: 0, beforeText: "0.500 د", afterText: "0.000 د" } }],
  sales: [],
};

function renderFrame(overrides: Partial<Parameters<typeof ManageFormFrame>[0]> = {}) {
  const onMain = vi.fn();
  const onBack = vi.fn();
  const onCheck = vi.fn();
  const props = {
    title: S["op.transfer"],
    question: "كم تحوّل؟",
    children: <AmountField label={S["f.amount"]} value="" onTextChange={() => undefined} testId="amount" />,
    mainLabel: S["a.save"],
    onMain,
    onBack,
    onCheck,
    save: saveWith("idle"),
    dirty: false,
    ...overrides,
  };
  render(<ManageFormFrame {...props} />);
  return { onMain, onBack, onCheck };
}

describe("أمر أساس القالب — البند 4: قالب النموذج", () => {
  it("عنوان واحد وسؤال واحد وزر «حفظ» وزر «رجوع»، وسطر الأثر محجوز بلا صفر ولا «لا يوجد»", () => {
    renderFrame({ effect: { status: "idle", lines: [] } });
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(S["op.transfer"]);
    expect(screen.getByText("كم تحوّل؟")).toBeTruthy();
    expect(screen.getByTestId("manage-form-main").textContent).toBe(S["a.save"]);
    expect(screen.getByTestId("manage-form-back").textContent).toBe(S["a.back"]);
    const effectLine = screen.getByTestId("manage-effect");
    expect(effectLine.textContent).toBe("");
    expect(effectLine.className).toContain("micro-manage-effect--empty");
  });

  it("الحقول النادرة تحت «إظهار المزيد» لا تظهر قبل الضغط", () => {
    renderFrame({
      more: <AmountField label={S["f.note"]} value="" onTextChange={() => undefined} testId="rare" />,
    });
    expect(screen.queryByTestId("rare")).toBeNull();
    fireEvent.click(screen.getByText(S["a.show_more"]));
    expect(screen.getByTestId("rare")).toBeTruthy();
    expect(screen.getByText(S["a.show_less"])).toBeTruthy();
  });

  it("سطر الأثر جاهز: الأسطر بالترتيب ومكانه فوق الزر، والمبالغ المخفية تُخفى", () => {
    const lines = effectLines(effect);
    expect(lines).toEqual([
      `رصيد ${S["f.cash"]} يصبح 96.800 د`,
      "صافي ربحك يصبح -2.500 د",
      "لا يبقى لك شيء عند رنا",
    ]);
    renderFrame({ effect: { status: "ready", lines } });
    const effectLine = screen.getByTestId("manage-effect");
    const main = screen.getByTestId("manage-form-main");
    expect(effectLine.compareDocumentPosition(main) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(effectLine.textContent).toContain("96.800 د");
    cleanup();
    setAmountsHidden(true);
    const hidden = effectLines(effect);
    expect(hidden[0]).toBe(`رصيد ${S["f.cash"]} يصبح •••`);
    expect(hidden[1]).toBe("صافي ربحك يصبح •••");
  });

  it("رصيد غير معروف: لا يُبنى على الافتتاح المجهول رقم — النص للمبلغ بعد الحفظ وحده", () => {
    const lines = effectLines({
      boxes: [{ kind: "account", before: null, after: 1_000, beforeText: null, afterText: "1.000 د" }],
      people: [],
      sales: [],
    });
    expect(lines).toEqual([`رصيد ${S["f.account"]} يصبح 1.000 د`]);
    expect(lines[0]).not.toContain("0.000");
  });

  it("أثناء التحميل: مكان محجوز ونص الانتظار، ولا رقم", () => {
    renderFrame({ effect: { status: "loading", lines: [] } });
    expect(screen.getByTestId("manage-effect").textContent).toBe(S["fx.loading"]);
    expect(screen.getByTestId("manage-effect").textContent).not.toMatch(/\d/);
  });

  it("فشل طلب الأثر: «تعذّر عرض التغيير» والحفظ يعمل", () => {
    const { onMain } = renderFrame({ effect: { status: "failed", lines: [] } });
    expect(screen.getByTestId("manage-effect").textContent).toBe(S["fx.failed"]);
    const main = screen.getByTestId("manage-form-main") as HTMLButtonElement;
    expect(main.disabled).toBe(false);
    fireEvent.click(main);
    expect(onMain).toHaveBeenCalledTimes(1);
  });

  it("رفض الخادم للأثر: يظهر نص الرفض الذي يقول ما العمل", () => {
    renderFrame({ effect: { status: "refused", lines: [], errorText: S["E-AMOUNT"] } });
    expect(screen.getByRole("alert").textContent).toBe(S["E-AMOUNT"]);
  });
});

describe("أمر أساس القالب — البند 4: حقيقة الشبكة في القالب", () => {
  it("لم يُرسل: «لم يُحفظ. ما كتبته باقٍ.» والزر «حفظ» يعمل", () => {
    const { onMain } = renderFrame({ save: saveWith("not-sent") });
    expect(screen.getByText(S["s.not_sent"])).toBeTruthy();
    fireEvent.click(screen.getByTestId("manage-form-main"));
    expect(onMain).toHaveBeenCalledTimes(1);
  });

  it("نتأكد من الحفظ: الزر مشغول ولا يرسل ثانية", () => {
    const { onMain } = renderFrame({ save: saveWith("checking") });
    expect(screen.getByRole("status").textContent).toBe(S["s.checking"]);
    const main = screen.getByTestId("manage-form-main") as HTMLButtonElement;
    expect(main.getAttribute("aria-busy")).toBe("true");
    fireEvent.click(main);
    expect(onMain).not.toHaveBeenCalled();
  });

  it("لم يُعرف بعد: «لا تُعد التسجيل»، والزر «تحقّق الآن»، والحقول مقفلة", () => {
    const { onMain, onCheck } = renderFrame({ save: saveWith("unconfirmed") });
    expect(screen.getByText(S["s.unconfirmed"])).toBeTruthy();
    const main = screen.getByTestId("manage-form-main");
    expect(main.textContent).toBe(S["a.check_now"]);
    /* القفل عبر fieldset معطّل: الحقل «:disabled» فعلياً. */
    expect(screen.getByTestId("amount").matches(":disabled")).toBe(true);
    fireEvent.click(main);
    expect(onMain).not.toHaveBeenCalled();
    expect(onCheck).toHaveBeenCalledTimes(1);
  });

  it("مراجعة الـDiff: الزر الثانوي له أثره الخاص فوقه بعنوان يسمّيه", () => {
    renderFrame({
      effect: { status: "ready", lines: ["أثر الزر الرئيسي"] },
      secondaryEffect: { status: "ready", lines: ["أثر الزر الثانوي"] },
      secondary: { label: S["a.save_only"], onSecondary: vi.fn(), testId: "secondary" },
    });
    expect(screen.getByTestId("manage-effect").textContent).toBe("أثر الزر الرئيسي");
    expect(screen.getByTestId("manage-effect-secondary").textContent).toBe("أثر الزر الثانوي");
    expect(screen.getByTestId("manage-effect-secondary-caption").textContent).toBe(
      S["s.effect_if"].replace("{action}", S["a.save_only"]),
    );
    /* الأثر الثانوي فوق زره لا فوق الزر الرئيسي. */
    const secondary = screen.getByTestId("secondary");
    const main = screen.getByTestId("manage-form-main");
    expect(main.compareDocumentPosition(secondary) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(
      screen.getByTestId("manage-effect-secondary").compareDocumentPosition(secondary) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("ضغط مرتين أثناء الإرسال: لا إرسال ثانٍ", () => {
    const { onMain } = renderFrame({ save: saveWith("saving") });
    const main = screen.getByTestId("manage-form-main");
    fireEvent.click(main);
    fireEvent.click(main);
    expect(onMain).not.toHaveBeenCalled();
  });
});

describe("أمر أساس القالب — البند 4: الزر والرجوع", () => {
  it("قرار: الزر باسم الفعل و«نهائي» قبله، ولا «تأكيد»", () => {
    renderFrame({ mainLabel: S["op.cancel_sale"], final: true });
    expect(screen.getByText(S["d.final"])).toBeTruthy();
    expect(screen.getByTestId("manage-form-main").textContent).toBe(S["op.cancel_sale"]);
    expect(screen.queryByText(S["a.confirm"])).toBeNull();
  });

  it("رجوع بلا كتابة: يعود فوراً بلا تنبيه", () => {
    const { onBack } = renderFrame({ dirty: false });
    fireEvent.click(screen.getByTestId("manage-form-back"));
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(S["d.back_dirty"])).toBeNull();
  });

  it("مراجعة الـDiff: الرجوع أثناء «لم نتأكد بعد» يبدأ بالفحص، ولا يُقال «ما كتبته لم يُحفظ»", async () => {
    const { onBack, onCheck } = renderFrame({ save: saveWith("unconfirmed"), dirty: true });
    fireEvent.click(screen.getByTestId("manage-form-back"));
    await waitFor(() => expect(onCheck).toHaveBeenCalledTimes(1));
    expect(onBack).not.toHaveBeenCalled();
    expect(screen.queryByText(S["d.back_dirty"])).toBeNull();
    /* بقي مجهولاً بعد الفحص: تنبيه صادق، والخروج بيد المستخدم. */
    await waitFor(() => expect(screen.getByText(S["d.back_unconfirmed"])).toBeTruthy());
    expect(screen.queryByText(S["d.back_dirty"])).toBeNull();
    fireEvent.click(screen.getByTestId("manage-form-leave"));
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it("رجوع بعد كتابة: تنبيه أول مرة، و«ابقَ هنا» يبقي، و«ارجع بلا حفظ» يعود", () => {
    const { onBack } = renderFrame({ dirty: true });
    fireEvent.click(screen.getByTestId("manage-form-back"));
    expect(onBack).not.toHaveBeenCalled();
    expect(screen.getByText(S["d.back_dirty"])).toBeTruthy();
    fireEvent.click(screen.getByTestId("manage-form-stay"));
    expect(screen.queryByText(S["d.back_dirty"])).toBeNull();
    fireEvent.click(screen.getByTestId("manage-form-back"));
    fireEvent.click(screen.getByTestId("manage-form-leave"));
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it("«مدفوع بالكامل» بدل «المدفوع 20 من 20»؛ والجزئي يبقى بالنسبة", () => {
    expect(
      paidOfText(
        {
          paidTextReport: "20.000 د",
          ofTextReport: "20.000 د",
          paidTextDashboard: "20.000 د",
          ofTextDashboard: "20.000 د",
        },
        "report",
      ),
    ).toBe(S["f.pay_full"]);
    expect(
      paidOfText(
        {
          paidTextReport: "5.000 د",
          ofTextReport: "20.000 د",
          paidTextDashboard: "5.000 د",
          ofTextDashboard: "20.000 د",
        },
        "report",
      ),
    ).toBe("المدفوع 5.000 د من 20.000 د");
  });
});
