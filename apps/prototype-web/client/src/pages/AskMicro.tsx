/**
 * صفحة «اسأل مايكرو» (أمر الشاشة 31/12/2026 — DOC-079/WS-277).
 *
 * جذر التركيب فقط: تُنشئ المتحكّم (application/ask) بحقن شبكته وساعته،
 * وتشترك في حالته، وتسلّم أحداث المكوّنات إليه. لا منطق ولا شبكة ولا تخزين
 * ولا حساب هنا؛ الشكل كله في components/ask (يُستبدل لاحقاً بمكونات المكتبة
 * دون أن يتغير ما تحتها).
 *
 * تاريخ: الصفحة كانت (EX-D21، 2026-11-14) ترسل النص إلى المسار القديم
 * POST /api/ask؛ والمسار يبقى في الخادم كما هو، والشاشة صارت فوق المحرّكات
 * المدموجة (الأرقام، والفهم والصياغة، والمساعد المطفأ).
 */
import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { useLocation } from "wouter";
import { useNetworkSession } from "@/app/useNetworkSession";
import { useReturnPath } from "@/app/useReturnNavigation";
import { usePrototypeServices } from "@/app/PrototypeServicesContext";
import { AskController, askApi, BOX_NAMES, EXPENSE_CATEGORY_KEYS, browserVoicePort } from "@/application/ask";
import { todayInAmman } from "@/application/time";
import { t, type ManageStringKey } from "@/application/manage/strings";
import { saveManageRecord } from "@/application/manage/api";
import { announceSave } from "@/application/manage";
import { fetchExpenseOccurrenceSuggestion } from "@/application/manage/api";
import { manageErrorText } from "@/application/manage/presentation";
import { useOptionalMoneyVisibility } from "@/contexts/MoneyVisibilityContext";
import { amountsHiddenNow } from "@/lib/moneyVisibility";
import { AskScreen, type AskSessionState } from "@/components/ask/AskScreen";

/** أسماء مفاتيح الخادم بالعربية لأنواع المصروف (كتالوج مانج) والصناديق (النصوص المعتمدة). */
const ASK_LABELS: Readonly<Record<string, string>> = {
  ...Object.fromEntries(EXPENSE_CATEGORY_KEYS.map(key => [key, t(key as ManageStringKey)])),
  ...BOX_NAMES,
};

export default function AskMicro() {
  const { loading: sessionLoading, session, failed: sessionFailed, refresh, signIn } = useNetworkSession();
  const { askHistory } = usePrototypeServices();
  const accountRef = useRef<string | null>(null);
  accountRef.current = session.identity?.email ?? null;
  const returnTo = useReturnPath();
  const [, navigate] = useLocation();
  const visibility = useOptionalMoneyVisibility();
  const amountsHidden = visibility?.hidden ?? amountsHiddenNow();
  /* 401 يخبر مزوّد الجلسة عبر مرجع ثابت، فالمتحكّم يُنشأ مرة واحدة. */
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;
  const toggleAmountsHidden = visibility?.toggleAmountsHidden;
  const showAmountsRef = useRef(toggleAmountsHidden);
  showAmountsRef.current = toggleAmountsHidden;
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;
  const amountsHiddenRef = useRef(amountsHidden);
  amountsHiddenRef.current = amountsHidden;
  const controller = useMemo(
    () =>
      new AskController({
        api: askApi,
        today: todayInAmman,
        labels: ASK_LABELS,
        onSignedOut: () => void refreshRef.current(),
        navigate: to => navigateRef.current(to),
        showAmounts: () => showAmountsRef.current?.(),
        /* التسجيل (ح4): دوال مانج من أبوابها — بيت «اسأل» لا يستورد بيت مانج (R9). */
        saveRecord: saveManageRecord,
        announceSave,
        fetchOccurrence: fetchExpenseOccurrenceSuggestion,
        writeErrorText: manageErrorText,
        /* المساعد (ح5): الاستشارة تحتاج المبالغ ظاهرة. */
        amountsHidden: () => amountsHiddenRef.current,
        /* الصوت (ح6): تسجيل المتصفح من بابه، فيُختبر المنطق بلا متصفح. */
        voice: browserVoicePort,
        /* المحادثات (ح7): مخزن «اسأل» المحلي من بابه، والحساب صاحب المحادثات. */
        history: askHistory,
        account: () => accountRef.current,
      }),
    [],
  );
  const state = useSyncExternalStore(controller.subscribe, controller.getState, controller.getState);

  useEffect(() => {
    if (!sessionLoading && session.authenticated) void controller.open();
  }, [controller, sessionLoading, session.authenticated]);

  const sessionState: AskSessionState = sessionLoading
    ? "loading"
    : sessionFailed
      ? "failed"
      : session.authenticated
        ? "ok"
        : "guest";

  const on = {
    back: () => navigate(returnTo),
    retry: () => controller.dispatch({ type: "retry" }),
    refreshSession: () => void refresh(),
    signIn: () => void signIn(returnTo),
    createProject: () => navigate("/manage/start"),
    composerChange: (value: string) => controller.dispatch({ type: "composer-change", value }),
    send: () => controller.dispatch({ type: "send" }),
    choose: (index: number) => controller.dispatch({ type: "choose", index }),
    retryMessage: () => controller.dispatch({ type: "retry-message" }),
    button: (label: string, turnId: string) => controller.dispatch({ type: "button", label, turnId }),
    toggleOperations: (turnId: string) => controller.dispatch({ type: "toggle-operations", turnId }),
    openOperation: (operationId: string) => controller.dispatch({ type: "open-operation", operationId }),
    showAmounts: () => {
      if (amountsHidden) toggleAmountsHidden?.();
    },
    /* البداية و«كل الأسئلة» (ح3) */
    toggleAllQuestions: () => controller.dispatch({ type: "toggle-all-questions" }),
    searchChange: (value: string) => controller.dispatch({ type: "search-change", value }),
    example: (key: "figure" | "record" | "advice") => controller.dispatch({ type: "example", key }),
    askQuestion: (questionId: number) => controller.dispatch({ type: "ask-question", questionId }),
    /* بطاقة التسجيل (ح4) */
    cardAnswer: (turnId: string, label: string) =>
      controller.dispatch({ type: "card-answer", turnId, label }),
    cardReview: (turnId: string, answer: string) =>
      controller.dispatch({ type: "card-review", turnId, answer }),
    cardNotice: (turnId: string, index: number, label: string) =>
      controller.dispatch({ type: "card-notice", turnId, index, label }),
    cardEdit: (turnId: string, operation: number, field: string, value: string) =>
      controller.dispatch({ type: "card-edit", turnId, operation, field, value }),
    cardConfirm: (turnId: string) => controller.dispatch({ type: "card-confirm", turnId }),
    cardRetry: (turnId: string) => controller.dispatch({ type: "card-retry", turnId }),
    cardRecheck: (turnId: string) => controller.dispatch({ type: "card-recheck", turnId }),
    cardCancel: (turnId: string) => controller.dispatch({ type: "card-cancel", turnId }),
    /* المساعد الذكي (ح5) */
    assistantConsent: (turnId: string, label: string) =>
      controller.dispatch({ type: "assistant-consent", turnId, label }),
    assistantAsk: (turnId: string, option: string) =>
      controller.dispatch({ type: "assistant-ask", turnId, option }),
    assistantRemember: (turnId: string, label: string) =>
      controller.dispatch({ type: "assistant-remember", turnId, label }),
    /* الصوت (ح6) */
    voiceToggle: () => controller.dispatch({ type: "voice-toggle" }),
    voiceCancel: () => controller.dispatch({ type: "voice-cancel" }),
    /* المحادثات (ح7) */
    historyToggle: () => controller.dispatch({ type: "history-toggle" }),
    historyOpen: (id: string) => controller.dispatch({ type: "history-open", id }),
    historyDelete: (id: string) => controller.dispatch({ type: "history-delete", id }),
    historyDeleteAll: () => controller.dispatch({ type: "history-delete-all" }),
    historyConfirmAll: () => controller.dispatch({ type: "history-confirm-all" }),
    historyCancelAll: () => controller.dispatch({ type: "history-cancel-all" }),
    important: () => controller.dispatch({ type: "important" }),
    startAction: () => controller.dispatch({ type: "start-action" }),
  };

  return (
    <AskScreen
      session={sessionState}
      state={state}
      amountsHidden={amountsHidden}
      voiceAvailable={controller.voiceAvailable()}
      on={on}
    />
  );
}
