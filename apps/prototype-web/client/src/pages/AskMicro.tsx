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
import { AskController, askApi } from "@/application/ask";
import { todayInAmman } from "@/application/time";
import { AskScreen, type AskSessionState } from "@/components/ask/AskScreen";

export default function AskMicro() {
  const { loading: sessionLoading, session, failed: sessionFailed, refresh, signIn } = useNetworkSession();
  const returnTo = useReturnPath();
  const [, navigate] = useLocation();
  /* 401 يخبر مزوّد الجلسة عبر مرجع ثابت، فالمتحكّم يُنشأ مرة واحدة. */
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;
  const controller = useMemo(
    () =>
      new AskController({
        api: askApi,
        today: todayInAmman,
        onSignedOut: () => void refreshRef.current(),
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
  };

  return <AskScreen session={sessionState} state={state} on={on} />;
}
