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
import { AskController, askApi, BOX_NAMES, EXPENSE_CATEGORY_KEYS } from "@/application/ask";
import { todayInAmman } from "@/application/time";
import { t, type ManageStringKey } from "@/application/manage/strings";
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
  const controller = useMemo(
    () =>
      new AskController({
        api: askApi,
        today: todayInAmman,
        labels: ASK_LABELS,
        onSignedOut: () => void refreshRef.current(),
        navigate: to => navigateRef.current(to),
        showAmounts: () => showAmountsRef.current?.(),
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
    important: () => controller.dispatch({ type: "important" }),
    startAction: () => controller.dispatch({ type: "start-action" }),
  };

  return <AskScreen session={sessionState} state={state} amountsHidden={amountsHidden} on={on} />;
}
