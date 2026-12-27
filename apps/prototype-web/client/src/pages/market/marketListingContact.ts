/**
 * ربط التواصل والنصيحة والوصول لصفحة M-09 (سوق Micro — الموجة 3، أمر
 * docs/market/orders/wave-3.md الخطوة 4؛ فصل DOC-034 ليبقى الملفان في
 * الشريط الطبيعي): مسارات الخطوة 4 — بوابة الضيف (M-12: ورقة الدخول
 * بعنوانها والفعل المعلّق في الجلسة ينفّذ بعد الدخول)، نصيحة الأمان قبل
 * أول تواصل للحساب (M-13: «فهمت، تابع» تسجّلها في الخادم وتستكمل الضغطة
 * نفسها من الإيماءة — 2.1.7)، ورقة الوصول بعد عودة الظهور بمهلة
 * الإعدادات مرة لكل إعلان في اليوم بعمان (M-15). التواصل المعلّق بعد
 * الدخول بلا إيماءة: يطلب الرقم فيظهر سطره والفتح بالضغطة التالية.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { todayInAmman } from "@/application/time";
import type { ContactChannel } from "@/components/market";
import type { LoginSheetAction } from "@/components/market/SafetyLoginSheets";
import type { ReachabilityReasonDto } from "@/application/market";
import {
  acknowledgeSafetyV2,
  contactListingVendor,
  dismissPendingAction,
  fetchSafetyState,
  hasAskedReachabilityToday,
  markAskedReachabilityToday,
  readPendingAction,
  submitReachabilityV2,
  toggleListingSaved,
  writeListingPhone,
  writePendingAction,
} from "@/application/market";

export interface ListingContactFlow {
  /** ورقة النصيحة مفتوحة لقناة (M-13) — قناة الضغطة قيد المتابعة. */
  safetyChannel: ContactChannel | null;
  /** ورقة الوصول مفتوحة (M-15). */
  reachOpen: boolean;
  /** الرقم المُعاد من نقطة التواصل (لإظهار سطر الرقم فوراً — MK-17). */
  revealedPhone: string | null;
  /** M-12/M-13 — بوابة ضغطات شريط التواصل (تُمرر للـContactBar.gate). */
  contactGate: (channel: ContactChannel) => Promise<boolean>;
  /** M-12 — بوابة الحفظ (زر الحفظ فوق الصورة). */
  saveGate: () => void;
  /** M-12/M-14 — بوابة البلاغ (من ورقة more). */
  reportGate: () => void;
  /** طلب الرقم من نقطة التواصل (يمررها ContactBar.onBeforeOpen). */
  onBeforeOpen: (channel: ContactChannel) => Promise<{ phone: string; message?: string }>;
  /** «فهمت، تابع» (M-13): تسجّل القراءة ثم تستكمل التواصل. */
  onSafetyConfirm: () => void;
  /** إغلاق النصيحة بلا الزر: لا تواصل ولا تسجيل. */
  onSafetyDismiss: () => void;
  onReachDismiss: () => void;
  onReachSubmit: (answer: "yes" | "no", reason: ReachabilityReasonDto | null) => Promise<void>;
}

/** مداخل الصفحة التي يحتاجها الربط (تُخزَّن بمرجع أحدث دوماً). */
export interface ListingContactFlowPage {
  openLogin: (action: LoginSheetAction) => void;
  savedToggled: (saved: boolean) => void;
  openReportSheet: () => void;
}

export function useListingContactFlow(
  listingId: string,
  authenticated: boolean,
  active: boolean,
  page: ListingContactFlowPage,
): ListingContactFlow {
  /* حالة نصيحة الأمان (null = لم تُقرأ بعد للمسجل) ومسار ورقتها، وورقة
   * الوصول، وضغطة التواصل الأخيرة (وقتها ومهلة الإعدادات) لM-15. */
  const [safetyAcked, setSafetyAcked] = useState<boolean | null>(null);
  const [safetyChannel, setSafetyChannel] = useState<ContactChannel | null>(null);
  /* مسار ورقة النصيحة: «bar» تستكمل ضغطة الشريط بعد «فهمت، تابع»، و«pending»
   * تنفّذ التواصل المعلّق بعد الدخول (بلا إيماءة — رقم بلا فتح). */
  const [safetyFlow, setSafetyFlow] = useState<"bar" | "pending">("bar");
  const [reachOpen, setReachOpen] = useState(false);
  const [revealedPhone, setRevealedPhone] = useState<string | null>(null);
  const safetyResolver = useRef<((proceed: boolean) => void) | null>(null);
  const contactWindow = useRef<{ at: number; afterMs: number } | null>(null);
  const pageRef = useRef(page);
  pageRef.current = page;

  /* منفذ التواصل المشترك: يسأل نقطة التواصل (الحدث والحدّ والرقم والرسالة
   * والمهلة)، يحفظ الرقم على الجهاز (MK-17)، يظهر سطره، ويضبط نافذة M-15
   * (وقت الضغطة ومهلة الإعدادات من الاستجابة). يعيد ما يفتح القناة فقط
   * إن جاءت من إيماءة مستخدم (fromGesture). */
  const runContact = useCallback(
    async (
      channel: ContactChannel,
      fromGesture: boolean,
      qty: number | null = null,
    ): Promise<{ phone: string; message?: string } | null> => {
      /* سوق-33: كمية الحاسبة تدخل الرسالة إن غيّرها المشتري (الخادم يدعمها). */
      const result = await contactListingVendor(listingId, qty === null ? { channel } : { channel, qty });
      /* سوق-27 (أمر market-part1): واتساب يفتح رقمه (whatsappPhone إن
       * وجد) لا رقم الاتصال دائماً. */
      const phone = channel === "whatsapp" ? (result.whatsappPhone ?? result.phone) : result.phone;
      writeListingPhone(listingId, channel, phone);
      setRevealedPhone(phone);
      contactWindow.current = { at: Date.now(), afterMs: result.reachabilityAfterMs };
      if (!fromGesture) return null;
      return { phone, message: result.message };
    },
    [listingId],
  );

  /* M-12/M-13 — بوابة ضغطات شريط التواصل: الزائر يرى ورقة الدخول بعنوان
   * التواصل (والفعل يُعلَّق في الجلسة)، والمسجل غير المقروء نصيحته يراها —
   * «فهمت، تابع» يسجّلها في الخادم وتستكمل الضغطة نفسها من الإيماءة،
   * والإغلاق بلا الزر لا ينفّذ ولا يسجّل. أعادت true فقد استُهلكت الضغطة.
   * إن لم تكن حالة النصيحة معروفة بعد تُقرأ الآن (لا تمر ضغطة قبل فحصها). */
  const contactGate = useCallback(
    async (channel: ContactChannel): Promise<boolean> => {
      if (!authenticated) {
        writePendingAction({ listingId, action: "contact", channel });
        pageRef.current.openLogin("contact");
        return true;
      }
      let acked = safetyAcked;
      if (acked === null) {
        try {
          acked = (await fetchSafetyState()).acknowledgedAt !== null;
          setSafetyAcked(acked);
        } catch {
          /* سوق-33 (أمر market-part1): فشل قراءة نصيحة الأمان يعرضها بدل
           * تجاوزها — الحقيقة عند الفشل «غير مقروءة» لا «مقروءة». */
          acked = false;
        }
      }
      if (!acked) {
        const proceed = await new Promise<boolean>(resolve => {
          safetyResolver.current = resolve;
          setSafetyFlow("bar");
          setSafetyChannel(channel);
        });
        return !proceed;
      }
      return false;
    },
    [authenticated, safetyAcked, listingId],
  );

  /* M-12 — بوابة الحفظ: الضيف يعلّق الفعل ويرى ورقة الدخول، والمسجل يحفظ. */
  const saveGate = useCallback((): void => {
    if (!authenticated) {
      writePendingAction({ listingId, action: "save" });
      pageRef.current.openLogin("save");
      return;
    }
    void toggleListingSaved(listingId)
      .then(body => pageRef.current.savedToggled(body.saved))
      .catch(() => undefined);
  }, [authenticated, listingId]);

  /* M-14 — بوابة البلاغ: الضيف يعلّقه ويرى ورقة الدخول بعنوانه. */
  const reportGate = useCallback((): void => {
    if (!authenticated) {
      writePendingAction({ listingId, action: "report" });
      pageRef.current.openLogin("report");
      return;
    }
    pageRef.current.openReportSheet();
  }, [authenticated, listingId]);

  /* M-13 — حالة نصيحة الأمان للحساب (تُقرأ مرة عند الجاهزية للمسجل غير
   * المالك؛ نتيجتها تحكم أول ضغطة تواصل). */
  useEffect(() => {
    if (!authenticated || !active) {
      setSafetyAcked(null);
      return;
    }
    fetchSafetyState()
      .then(body => setSafetyAcked(body.acknowledgedAt !== null))
      .catch(() => undefined);
  }, [authenticated, active]);

  /* M-12 — الفعل المعلّق بعد الدخول: يُخزّن في الجلسة قبل تحويلة الدخول
   * (save/contact/report)، وعند عودة الصفحة بجلسة مسجلة يُنفّذ الفعل نفسه
   * ثم يُمحى. */
  useEffect(() => {
    if (!authenticated || !active) return;
    const pending = readPendingAction();
    if (pending === null || pending.listingId !== listingId) return;
    dismissPendingAction();
    /* سوق-34: فعل الحفظ المعلَّق صار يُستهلك في مخزن الحفظ المشترك مرة
     * واحدة (runPendingSaveOnce في marketSavedStore) — لا فرع له هنا وإلا
     * نُفِّذ مرتين (تبديلان متتاليان يلغي أحدهما الآخر). */
    if (pending.action === "report") {
      pageRef.current.openReportSheet();
    } else if (pending.channel !== undefined) {
      /* أول تواصل للحساب (إن لم تُقرأ النصيحة) فالورقة أولاً (M-13). */
      if (safetyAcked !== null && !safetyAcked) {
        setSafetyFlow("pending");
        setSafetyChannel(pending.channel);
      } else {
        void runContact(pending.channel, false).catch(() => undefined);
      }
    }
  }, [authenticated, active, listingId, safetyAcked, runContact]);

  /* M-15 — بعد عودة التطبيق للواجهة (visibilitychange) وقد مضت مهلة
   * الإعدادات على آخر تواصل: الورقة مرة لكل إعلان في اليوم بعمان —
   * تُعلَّم عند ظهورها (الإغلاق بلا إجابة لا يعيدها قبل الغد)، والإجابة
   * تُرسل للخادم من الورقة نفسها. */
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState !== "visible") return;
      const window = contactWindow.current;
      if (window === null || reachOpen) return;
      if (Date.now() - window.at < window.afterMs) return;
      const dayKey = todayInAmman();
      if (hasAskedReachabilityToday(listingId, dayKey)) return;
      markAskedReachabilityToday(listingId, dayKey);
      setReachOpen(true);
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [listingId, reachOpen]);

  const onBeforeOpen = useCallback(
    (channel: ContactChannel) =>
      runContact(channel, true).then(result => {
        if (result === null) throw new Error("no_gesture");
        return result;
      }),
    [runContact],
  );

  return {
    safetyChannel,
    reachOpen,
    revealedPhone,
    contactGate,
    saveGate,
    reportGate,
    onBeforeOpen,
    onSafetyConfirm: () => {
      const channel = safetyChannel;
      const flow = safetyFlow;
      setSafetyChannel(null);
      void acknowledgeSafetyV2()
        .then(() => setSafetyAcked(true))
        .catch(() => undefined)
        .finally(() => {
          if (flow === "bar") {
            /* «فهمت، تابع»: الضغطة نفسها تستكمل من هذه الإيماءة (2.1.7). */
            safetyResolver.current?.(true);
          } else if (channel !== null) {
            void runContact(channel, false).catch(() => undefined);
          }
        });
    },
    onSafetyDismiss: () => {
      const flow = safetyFlow;
      setSafetyChannel(null);
      /* الإغلاق بلا الزر: لا تواصل ولا تسجيل (M-13). */
      if (flow === "bar") safetyResolver.current?.(false);
    },
    onReachDismiss: () => setReachOpen(false),
    onReachSubmit: async (answer: "yes" | "no", reason: ReachabilityReasonDto | null) => {
      await submitReachabilityV2(listingId, { answer, ...(reason !== null ? { reason } : {}) });
      setReachOpen(false);
    },
  };
}
