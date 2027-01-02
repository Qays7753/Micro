/**
 * M5.5 (UX P-39 «دمج الصندوقين» + §5 OP-MERGE-BOXES): التأكيد بجملته
 * الحرفية «سيصبح رصيد النقد {amount}» (= الرصيد الإجمالي §8 من موديول
 * القراءة)؛ التأكيد → OP-MERGE-BOXES ← P-37 بصندوق واحد. أي صندوق مجهول:
 * مكان التأكيد E-MERGE-UNKNOWN + «ابدأ المطابقة» ← P-50.
 *
 * ورقة عمق كاملة (النموذج يخفي الشريط). لا مدخلات مالية إطلاقًا — عملية
 * بلا مدخلات.
 *
 * أمر أساس القالب 2/1/2027 (البند 6 و8): على القالب المشترك — سطر «ماذا
 * سيتغير» فوق الزر، و«هذا الإجراء نهائي» قبله (الخادم لا يعكس الدمج)،
 * وحقيقة الشبكة من useManageSave.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { useNetworkSession } from "@/app/useNetworkSession";
import { Button, Notice } from "@/components/primitives";
import { ManageFormFrame } from "@/components/manage/ManageFormFrame";
import { useManageForm } from "@/components/manage/useManageForm";
import { t } from "@/application/manage/strings";
import { figureText, fill, manageErrorText } from "@/application/manage/presentation";
import {
  fetchManageFiguresWithoutLists,
  classifyManageLoadFailure,
  mergeManageBoxes,
  type Figure,
  type ManageFiguresResponse,
  type UnknownFigure,
} from "@/application/manage/api";

/* د6 (27/12/2026): figureText صارت من باب العرض المشترك — مصدر واحد
 * يخفي المبلغ عند تفعيل الإخفاء (كانت نسخة محلية هنا). */

type MergeState =
  | { phase: "loading" }
  | { phase: "error"; message: string }
  | { phase: "ready"; figures: ManageFiguresResponse };

export default function BoxMergePage() {
  const [, navigate] = useLocation();
  /* #26/#27 (المرحلة 2-أ): عند 401 تُحدَّث الجلسة فتظهر شاشة الدخول الموجودة
   * (NetworkSessionGate) — لا شاشة ولا تحويل جديد؛ داخل القشرة يستهلك
   * الخطاف مزوّد الجلسة نفسه. */
  const { refresh: refreshSession } = useNetworkSession();
  const [state, setState] = useState<MergeState>({ phase: "loading" });
  const [ready, setReady] = useState<ManageFiguresResponse | null>(null);
  /* R-25/T55: مفتاح الطلب لكل محاولة — إعادة المحاولة لا تكرر الدمج. */
  const requestId = useRef(globalThis.crypto?.randomUUID() ?? `merge-${Math.random()}`);

  const load = useCallback(async () => {
    setState({ phase: "loading" });
    try {
      const figures = await fetchManageFiguresWithoutLists();
      setReady(figures);
      setState({ phase: "ready", figures });
    } catch (error) {
      const failure = classifyManageLoadFailure(error);
      if (failure === "auth") {
        /* #26/#27: 401 ← تحديث الجلسة فتظهر بوابة الدخول الموجودة. */
        void refreshSession();
        return;
      }
      if (failure === "project-missing") {
        /* 404 الموحّد: لا مشروع مالي بعد ← P-01 (R-24). */
        navigate("/manage/start");
        return;
      }
      /* #26/#27: انقطاع ← E-OFFLINE، و500/503 وكل ما عداهما ← رسالة
       * الخطأ مع إعادة المحاولة — بلا انتقال. */
      setState({ phase: "error", message: manageErrorText(error) });
    }
  }, [navigate, refreshSession]);
  useEffect(() => {
    void load();
  }, [load]);

  /* أمر أساس القالب (البند 6): جسم الدمج كما يُرسل (مفتاح التكرار وحده) —
   * لا أثر حين الرصيد مجهول (لا زر أصلاً). */
  const blocked = ready?.flags.unknownBalance ?? true;
  const form = useManageForm({
    kind: "merge-boxes",
    input: () => (blocked ? null : { requestId: requestId.current }),
    send: async body => mergeManageBoxes(body.requestId as string),
    onSaved: () => navigate("/manage/boxes"),
  });

  if (state.phase === "loading") {
    return (
      <div className="micro-manage-sheet" dir="rtl" aria-busy="true">
        <span className="micro-manage-page__loading" />
      </div>
    );
  }
  if (state.phase === "error") {
    return (
      <div className="micro-manage-sheet" dir="rtl">
        <Notice tone="error" role="alert">
          {state.message}
        </Notice>
        <Button action="secondary" onClick={() => void load()}>
          {t("a.ok")}
        </Button>
      </div>
    );
  }

  const { figures } = state;
  /* رصيد مجهول: لا زر التأكيد أصلاً — الرسالة في مكانها و«ابدأ المطابقة»
   * و«رجوع»، كما كان (E-MERGE-UNKNOWN — T47/T53). */
  if (blocked) {
    return (
      <div className="micro-manage-sheet" dir="rtl">
        <h1 className="micro-manage-sheet__title">{t("a.merge")}</h1>
        <div className="micro-manage-sheet__body">
          <p className="micro-manage-card__line">{t("E-MERGE-UNKNOWN")}</p>
          <div className="micro-manage-card__actions">
            <Button action="create" onClick={() => navigate("/manage/reconcile?from=%2Fmanage%2Fboxes")}>
              {t("a.start_recon")}
            </Button>
          </div>
        </div>
        <div className="micro-manage-sheet__save">
          <Button action="quiet" block onClick={() => navigate("/manage/boxes")}>
            {t("a.back")}
          </Button>
        </div>
      </div>
    );
  }
  /* أمر أساس القالب (البند 6 و8): على القالب المشترك — السؤال، وسطر الأثر
   * (رصيد كل صندوق بعد الدمج من الخادم)، و«هذا الإجراء نهائي» قبل الزر.
   * رفض الخادم الذي لا يخص خانة (لا خانات هنا) يظهر فوق الزر بنص الكتالوج. */
  return (
    <ManageFormFrame
      {...form.frame}
      title={t("a.merge")}
      question={t("q.merge")}
      mainLabel={t("a.merge")}
      onMain={() => void form.submit()}
      formError={form.frame.formError ?? form.fieldError("box")}
      final
      dirty={false}
      onBack={() => navigate("/manage/boxes")}
      testId="manage-box-merge"
    >
      {/* الجملة الحرفية: {amount} = الرصيد الإجمالي §8 (نص الخادم). */}
      <p className="micro-manage-card__line">
        {fill("d.merge", { amount: figureText(figures.totalBalance) })}
      </p>
    </ManageFormFrame>
  );
}
