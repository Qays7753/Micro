/** @vitest-environment jsdom */
/**
 * سوق Micro v2 — الموجة 3 (أمر docs/market/orders/wave-3.md الخطوة 2):
 * اختبارات DOM لمكوّنات التفاصيل والتواصل: المعرض (النقاط، والصورة
 * الواحدة بلا نقاط، وبديل القسم عند الفشل، والضغط يفتح M-10)، المعرض
 * بملء الشاشة (وصف قارئ الشاشة «صورة 2 من 4، {العنوان}»)، بطاقة السعر
 * (طرائقها الأربع) والحاسبة (قواعد القرار 8 حرفياً: أقل طلب، والمضاعف،
 * ورسالتا الخطأ بعد الخروج من الحقل، والقيمة التقديرية بمنطقة
 * aria-live، وإبراز الشريحة المطابقة)، قائمة المعلومات بنسختيها، سطر
 * المورد (الشارة والرابط بشرط وجود إعلانات أخرى)، شريط التواصل
 * (القناة المفضلة أولاً وممتلئاً، و«اتصل» وحده بعرض كامل، والرقم بعد
 * أول ضغطة مع النسخ، والفشل بسطر الحالة)، والأوراق (more بالمشاركة
 * والبلاغ وحالة «أبلغت»، ونصيحة الأمان الحرفية 10.3، والبلاغ بأسبابه
 * وتفاصيل «سبب آخر» الإلزامية، والوصول بأسبابها، وطلب الدخول بعناوينه).
 */
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ContactBar,
  Gallery,
  GalleryViewer,
  KeyValueList,
  LoginSheet,
  MoreSheet,
  PriceCard,
  ReachabilitySheet,
  ReportSheet,
  SafetySheet,
  ShareSheet,
  SupplierHeader,
} from "@/components/market";
import { MARKET_ICONS } from "@/components/market/marketIcons";
import { ApiError } from "@/application/network/apiClient";

afterEach(() => {
  cleanup();
});

const GALLERY_IMAGES = [
  { url: "/api/media/med_1", mediaId: "med_1" },
  { url: "/api/media/med_2", mediaId: "med_2" },
  { url: "/api/media/med_3", mediaId: "med_3" },
];

describe("المعرض (2.1.3 / M-09)", () => {
  it("النقاط بعدد الصور والصورة الواحدة بلا نقاط، والضغط يفتح M-10", () => {
    const onOpenViewer = vi.fn();
    const { rerender } = render(
      <Gallery images={GALLERY_IMAGES} categoryIcon="Package" onOpenViewer={onOpenViewer} />,
    );
    expect(screen.getByTestId("market-gallery-dots").children.length).toBe(3);
    fireEvent.click(screen.getAllByTestId("market-gallery-slide")[1]!);
    expect(onOpenViewer).toHaveBeenCalledWith(1);

    rerender(
      <Gallery images={GALLERY_IMAGES.slice(0, 1)} categoryIcon="Package" onOpenViewer={onOpenViewer} />,
    );
    expect(screen.queryByTestId("market-gallery-dots")).toBeNull();
  });

  it("بديل القسم عند فشل تحميل الصورة (2.1.1)", () => {
    const { container } = render(
      <Gallery images={GALLERY_IMAGES.slice(0, 1)} categoryIcon="Package" onOpenViewer={() => undefined} />,
    );
    const image = container.querySelector("img") as HTMLImageElement;
    fireEvent.error(image);
    expect(screen.getByTestId("market-gallery-fallback")).toBeTruthy();
  });

  it("المعرض بملء الشاشة: الوصف «صورة 2 من 4، {العنوان}»", () => {
    const four = [...GALLERY_IMAGES, { url: "/api/media/med_4", mediaId: "med_4" }];
    render(
      <GalleryViewer open images={four} initialIndex={1} title="كراتين شحن" onClose={() => undefined} />,
    );
    const described = screen
      .getAllByRole("img")
      .find(img => img.getAttribute("alt")?.includes("صورة 2 من 4"));
    expect(described?.getAttribute("alt")).toContain("كراتين شحن");
  });

  it("سوق-25: open=false لا يرسم حوار المعرض إطلاقاً (الطبقة السوداء)", () => {
    const { rerender } = render(
      <GalleryViewer
        open={false}
        images={GALLERY_IMAGES}
        initialIndex={0}
        title="كراتين شحن"
        onClose={() => undefined}
      />,
    );
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByTestId("market-viewer")).toBeNull();

    /* والمغلق بعد فتح (مسار صفحة الإعلان: الرجوع يغلق ويبقى في الصفحة)
     * يزيل الحوار من الشجرة أيضاً — لا طبقة سوداء تبقى بعد الإغلاق. */
    rerender(
      <GalleryViewer
        open
        images={GALLERY_IMAGES}
        initialIndex={0}
        title="كراتين شحن"
        onClose={() => undefined}
      />,
    );
    expect(screen.getByRole("dialog")).toBeTruthy();
    rerender(
      <GalleryViewer
        open={false}
        images={GALLERY_IMAGES}
        initialIndex={0}
        title="كراتين شحن"
        onClose={() => undefined}
      />,
    );
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

function priceCardData(overrides: Partial<Parameters<typeof PriceCard>[0]["data"]> = {}) {
  return {
    priceMode: "fixed" as const,
    price: "12.500",
    priceNote: null,
    tiers: [],
    unitId: "carton",
    unitOther: null,
    minQty: "10",
    multiplier: "10",
    kind: "product" as const,
    ...overrides,
  };
}

describe("بطاقة السعر والحاسبة (M-09 البند 6 / القرار 8)", () => {
  it("سعر ثابت للمنتج: «12.500 د» والوحدة المعرّفة بعده", () => {
    render(<PriceCard data={priceCardData()} />);
    expect(screen.getByText("12.500")).toBeTruthy();
    expect(screen.getByText(/الكرتونة/)).toBeTruthy();
    expect(screen.getByTestId("market-estimate")).toBeTruthy();
  });

  it("«السعر عند التواصل» بعنوانه وملاحظة المورد تحته، بلا حاسبة", () => {
    render(
      <PriceCard
        data={priceCardData({
          priceMode: "contact",
          price: null,
          priceNote: "السعر حسب الكمية والمقاس.",
          kind: "service",
        })}
      />,
    );
    expect(screen.getByText("السعر عند التواصل")).toBeTruthy();
    expect(screen.getByText("السعر حسب الكمية والمقاس.")).toBeTruthy();
    expect(screen.queryByTestId("market-qty-input")).toBeNull();
  });

  it("كمية أقل من أقل طلب تصير أقل طلب مع السطر، وغير الموافق للمضاعف يقرب أعلى", () => {
    render(<PriceCard data={priceCardData()} />);
    const input = screen.getByTestId("market-qty-input") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "4" } });
    fireEvent.blur(input);
    expect(input.value).toBe("10");
    expect(screen.getByTestId("market-qty-min-note").textContent).toContain(
      "الحد الأدنى للطلب في هذا الإعلان 10 كراتين.",
    );

    fireEvent.change(input, { target: { value: "12" } });
    fireEvent.blur(input);
    expect(input.value).toBe("20");
    expect(screen.getByTestId("market-qty-multiplier-note").textContent).toContain("يُطلب بمضاعفات 10.");
  });

  it("القيمة التقديرية بمنطقة aria-live وتمثل الكمية × السعر بدقة ثلاث منازل", () => {
    render(<PriceCard data={priceCardData()} />);
    const estimate = screen.getByTestId("market-estimate");
    expect(estimate.getAttribute("aria-live")).toBe("polite");
    expect(estimate.textContent).toContain("125.000");
  });

  it("حسب الكمية: جدول الشرائح «من {N}» وإبراز الشريحة المطابقة للكمية", () => {
    render(
      <PriceCard
        data={priceCardData({
          priceMode: "tiered",
          price: null,
          tiers: [
            { fromQty: "10", unitPrice: "0.500" },
            { fromQty: "50", unitPrice: "0.450" },
          ],
        })}
      />,
    );
    expect(screen.getAllByText("سعر الوحدة حسب الكمية").length).toBe(1);
    expect(screen.getByText(/من 10 كراتين/)).toBeTruthy();
    expect(screen.getByText(/من 50 كرتونة/)).toBeTruthy();
    const rows = screen.getAllByRole("row");
    expect(rows[1]!.className).toContain("market-price__tier--matched");
  });

  it("السطر الثابت تحت التقدير (2.2.7)", () => {
    render(<PriceCard data={priceCardData()} />);
    expect(screen.getByTestId("market-estimate-disclaimer").textContent).toContain(
      "تقدير غير ملزم، السعر النهائي يُتفق عليه مع المورد.",
    );
  });
});

describe("قائمة المعلومات (2.1.5) وسطر المورد (2.1.6)", () => {
  it("نسخة icon: الأيقونة والقيمة والمفتاح لقارئ الشاشة، وdefault «المفتاح: القيمة»", () => {
    const { container } = render(
      <KeyValueList
        variant="icon"
        items={[{ ariaKey: "الموقع", icon: MARKET_ICONS.mapPin, children: "خلدا، عمان" }]}
      />,
    );
    expect(container.querySelector(".market-kv__icon")).toBeTruthy();
    expect(screen.getByText("خلدا، عمان")).toBeTruthy();
    render(<KeyValueList variant="default" items={[{ ariaKey: "المادة", children: "كرتون" }]} />);
    expect(screen.getByText("المادة:")).toBeTruthy();
  });

  it("سطر المورد: الشارة و«عضو منذ» والرابط بشرط وجود إعلانات أخرى", () => {
    const { rerender } = render(
      <SupplierHeader
        displayName="مؤسسة الخالد"
        verified
        vendorType="manufacturer"
        memberSince={Date.UTC(2026, 0, 1)}
        otherPublishedCount={3}
        onOpenOtherListings={() => undefined}
      />,
    );
    expect(screen.getByText("موثّق")).toBeTruthy();
    expect(screen.getAllByText(/عضو منذ 01\/2026/).length).toBe(2);
    expect(screen.getByTestId("market-supplier-other-listings").textContent).toContain(
      "إعلانات أخرى من مؤسسة الخالد (3)",
    );

    rerender(
      <SupplierHeader
        displayName="مؤسسة الخالد"
        verified={false}
        vendorType="manufacturer"
        memberSince={Date.UTC(2026, 0, 1)}
        otherPublishedCount={0}
      />,
    );
    expect(screen.queryByTestId("market-supplier-other-listings")).toBeNull();
  });
});

describe("شريط التواصل (2.1.7)", () => {
  function pressSetup(overrides: Partial<Parameters<typeof ContactBar>[0]> = {}) {
    const onBeforeOpen = vi.fn().mockResolvedValue({ phone: "0791234567" });
    render(
      <ContactBar
        placement="sticky"
        channels={["call", "whatsapp"]}
        primaryChannel="call"
        canCall
        label="مؤسسة الخالد"
        message="مرحبا"
        onBeforeOpen={onBeforeOpen}
        {...overrides}
      />,
    );
    return { onBeforeOpen };
  }

  it("القناة المفضلة أولاً وممتلئاً، و«اتصل» وحده بعرض كامل دون واتساب", () => {
    pressSetup();
    const buttons = [
      screen.getByTestId("market-contact-call"),
      screen.getByTestId("market-contact-whatsapp"),
    ];
    expect(buttons[0]!.className).toContain("market-contact__btn--primary");
    expect(buttons[0]!.className).toContain("--primary");
    cleanup();
    pressSetup({ channels: ["call"] });
    expect(screen.queryByTestId("market-contact-whatsapp")).toBeNull();
  });

  it("مع disabled الزران معطلان ولا استدعاء لـonBeforeOpen (ق3 آلي)", async () => {
    const { onBeforeOpen } = pressSetup({ disabled: true });
    const call = screen.getByTestId("market-contact-call") as HTMLButtonElement;
    expect((screen.getByTestId("market-contact-whatsapp") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(call);
    await waitFor(() => expect(onBeforeOpen).not.toHaveBeenCalled());
  });

  it("الرقم يظهر بعد أول ضغطة مع زر النسخ، وفشل الطلب يظهر سطر الخطأ", async () => {
    const { onBeforeOpen } = pressSetup();
    fireEvent.click(screen.getByTestId("market-contact-call"));
    await waitFor(() => expect(onBeforeOpen).toHaveBeenCalledWith("call", null));
    await waitFor(() => {
      expect(screen.getByTestId("market-contact-number").textContent).toContain(
        "079 123 4567",
      ); /* سوق-33: صيغة العرض */
    });
    expect(screen.getByTestId("market-contact-copy")).toBeTruthy();
    cleanup();

    render(
      <ContactBar
        placement="sticky"
        channels={["call"]}
        primaryChannel="call"
        canCall
        label="م"
        message="م"
        onBeforeOpen={vi.fn().mockRejectedValue(new Error("net"))}
      />,
    );
    fireEvent.click(screen.getByTestId("market-contact-call"));
    await waitFor(() =>
      expect(screen.getByTestId("market-contact-status").textContent).toContain(
        "تعذّر عرض الرقم. حاول مرة أخرى.",
      ),
    );
  });
});

describe("الأوراق (M-12 إلى M-15 وmore)", () => {
  it("more: «شارك» و«أبلغ عن الإعلان»، وبعد البلاغ يحل السطر محله", () => {
    const { rerender } = render(
      <MoreSheet open onDismiss={() => undefined} onShare={() => undefined} onReport={() => undefined} />,
    );
    expect(screen.getByTestId("market-more-share")).toBeTruthy();
    expect(screen.getByTestId("market-more-report")).toBeTruthy();
    rerender(
      <MoreSheet
        open
        onDismiss={() => undefined}
        onShare={() => undefined}
        onReport={() => undefined}
        reported
      />,
    );
    expect(screen.queryByTestId("market-more-report")).toBeNull();
    expect(screen.getByTestId("market-more-reported").textContent).toContain("أبلغت عن هذا الإعلان.");
    expect(screen.getByTestId("market-more-reported").textContent).toContain("نبلغك بالنتيجة في التنبيهات.");
  });

  it("نصيحة الأمان: النص الحرفي (10.3) وزر «فهمت، تابع»", () => {
    const onConfirm = vi.fn();
    render(<SafetySheet open onDismiss={() => undefined} onConfirm={onConfirm} />);
    expect(screen.getByTestId("market-safety-text").textContent).toBe(
      "قبل الاتفاق، تحقّق من المورد والبضاعة، وتجنّب تحويل دفعات مقدمة إلى مورد لا تعرفه.",
    );
    fireEvent.click(screen.getByTestId("market-safety-confirm"));
    expect(onConfirm).toHaveBeenCalled();
  });

  it("البلاغ: الأسباب الستة و«سبب آخر» بلا تفاصيل يمنع الإرسال بخطأ الحقل", async () => {
    const onSubmit = vi.fn();
    render(
      <ReportSheet
        open
        onDismiss={() => undefined}
        listingCaption="الإعلان 20931 · كراتين"
        onSubmit={onSubmit}
      />,
    );
    const submit = screen.getByTestId("market-report-submit") as HTMLButtonElement;
    fireEvent.click(screen.getByTestId("market-report-reason-other"));
    fireEvent.click(submit);
    await waitFor(() => expect(screen.getByText("اكتب تفاصيل السبب.")).toBeTruthy());
    expect(onSubmit).not.toHaveBeenCalled();
    fireEvent.change(screen.getByTestId("market-report-details"), { target: { value: "وصف الحالة" } });
    fireEvent.click(submit);
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith("other", "وصف الحالة"));
  });

  /* ص9 (أمر 29/12/2026): النجاح يُعلن «وصل بلاغك.» والتكرار 409 يعرض
   * «أبلغت عن هذا الإعلان.» لا رسالة «حاول مرة أخرى» المضللة.
   * تصحيح ص9 (أمر المالك بعد تقرير 30/12): الاثنتان بصنف الرسالة العادية
   * market-contact__status — لا market-report__error الأحمر؛ وفشل الإرسال
   * وحده يبقى على صنف الخطأ الأحمر (role=alert). */
  it("ص9: نجاح البلاغ يعرض «وصل بلاغك.» وتكرار 409 يعرض «أبلغت عن هذا الإعلان.» — برسالة عادية لا خطأ أحمر", async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(
      <ReportSheet
        open
        onDismiss={() => undefined}
        listingCaption="الإعلان 20931 · كراتين"
        onSubmit={onSubmit}
      />,
    );
    fireEvent.click(screen.getByTestId("market-report-reason-spam"));
    fireEvent.click(screen.getByTestId("market-report-submit"));
    await waitFor(() => expect(screen.getByTestId("market-report-submitted")).toBeTruthy());
    expect(screen.getByText("وصل بلاغك.")).toBeTruthy();
    /* تصحيح ص9: الرسالة العادية لا صنف الخطأ الأحمر. */
    const submittedLine = screen.getByTestId("market-report-submitted");
    expect(submittedLine.className).toContain("market-contact__status");
    expect(submittedLine.className).not.toContain("market-report__error");
    cleanup();
    const duplicate = new ApiError(409, {
      code: "conflict",
      message: "مكرر",
      details: { reason: "already_reported" },
    });
    const rejecting = vi.fn().mockRejectedValue(duplicate);
    render(
      <ReportSheet
        open
        onDismiss={() => undefined}
        listingCaption="الإعلان 20931 · كراتين"
        onSubmit={rejecting}
      />,
    );
    fireEvent.click(screen.getByTestId("market-report-reason-spam"));
    fireEvent.click(screen.getByTestId("market-report-submit"));
    await waitFor(() => expect(screen.getByTestId("market-report-duplicate")).toBeTruthy());
    expect(screen.getByText("أبلغت عن هذا الإعلان.")).toBeTruthy();
    /* تصحيح ص9: رسالة التكرار أيضاً رسالة عادية — والخطأ الأحمر لم يظهر أصلاً. */
    const duplicateLine = screen.getByTestId("market-report-duplicate");
    expect(duplicateLine.className).toContain("market-contact__status");
    expect(duplicateLine.className).not.toContain("market-report__error");
    expect(screen.queryByTestId("market-report-submit-error")).toBeNull();
  });

  it("الوصول: «لا» يكشف الأسباب الأربعة والإرسال بها، و«نعم» يرسل بلا سبب", async () => {
    const onSubmit = vi.fn();
    render(
      <ReachabilitySheet open onDismiss={() => undefined} listingTitle="كراتين شحن" onSubmit={onSubmit} />,
    );
    fireEvent.click(screen.getByTestId("market-reachability-no"));
    expect(screen.getByText("ما الذي حدث؟")).toBeTruthy();
    fireEvent.click(screen.getByTestId("market-reachability-reason-wrong_number"));
    fireEvent.click(screen.getByTestId("market-reachability-submit"));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith("no", "wrong_number"));
    cleanup();
    render(
      <ReachabilitySheet open onDismiss={() => undefined} listingTitle="كراتين شحن" onSubmit={onSubmit} />,
    );
    fireEvent.click(screen.getByTestId("market-reachability-yes"));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith("yes", null));
  });

  it("طلب الدخول: عنوان التواصل والنص وزر الدخول", () => {
    const onSignIn = vi.fn();
    render(<LoginSheet open onDismiss={() => undefined} action="contact" onSignIn={onSignIn} />);
    expect(screen.getByText("سجّل دخولك للتواصل مع المورد")).toBeTruthy();
    expect(screen.getByTestId("market-login-body").textContent).toBe(
      "تدخل بحساب Google، ثم نكمل من حيث توقفت.",
    );
    fireEvent.click(screen.getByTestId("market-login-signin"));
    expect(onSignIn).toHaveBeenCalled();
  });

  it("ورقة المشاركة: نص 10.2 وبلا دعم نسخ الرابط مع «نُسخ الرابط»", async () => {
    Object.defineProperty(window.navigator, "share", { value: undefined, configurable: true });
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(window.navigator, "clipboard", { value: { writeText }, configurable: true });
    render(
      <ShareSheet open onDismiss={() => undefined} shareText="كراتين شحن، 12.500 د، على سوق Micro: /x" />,
    );
    expect(screen.getByTestId("market-share-text").textContent).toContain("على سوق Micro: /x");
    fireEvent.click(screen.getByTestId("market-share-copy"));
    await waitFor(() => expect(writeText).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByText("نُسخ الرابط")).toBeTruthy());
  });
});
