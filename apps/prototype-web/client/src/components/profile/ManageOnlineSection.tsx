/**
 * EX-D23 (M3 — 2026-11-14): قسم «ربط Manage المتصل» داخل ملف الحساب —
 * أصغر حد تطبيقي متوافق يوصل الشاشة القائمة (ملف المالك) بحالة الخادم:
 * الحالة الصادقة لكل مساحة (مهيأة/معطلة/ربط)، مسار الربط المزدوج
 * (سر يُولَّد داخل Manage هنا + تأكيد ثانٍ داخل الجلسة)، ووضع العمل
 * المحروس. لا كتابة محلية إطلاقًا من هذا القسم؛ والمطابقة بالبريد ممنوعة
 * بنيويًا.
 *
 * المرحلة ٦ (M6.5 — قرار المالك ٣/D-8): سطر «حالة بيانات الخادم»
 * (قراءة العائلات المُهاجرة) غادر مع مخزن manage_record وخادمه — لم يعد
 * للخادم مخزن مالي قديم يُعدّ؛ الوضع المالي الحي في مانج-في₂.
 */
import { Link2, ShieldCheck } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import {
  ApiError,
  confirmManageLink,
  fetchManageMode,
  fetchManageOnlineState,
  generateManageProofSecret,
  startManageLink,
  unlinkManage,
  type ManageLinkStartResult,
  type ManageOnlineState,
} from "@/application/network";
import { Button } from "@/components/primitives";

type LinkPhase =
  | { step: "idle" }
  | { step: "starting" }
  | { step: "pending"; pending: ManageLinkStartResult }
  | { step: "confirming"; pending: ManageLinkStartResult }
  | { step: "unlinked-refresh" };

export function ManageOnlineSection() {
  const [state, setState] = useState<ManageOnlineState | null>(null);
  const [stateLoading, setStateLoading] = useState(true);
  const [stateFailed, setStateFailed] = useState(false);
  const [phase, setPhase] = useState<LinkPhase>({ step: "idle" });
  const [proof, setProof] = useState("");
  const [actionError, setActionError] = useState<string | null>(null);
  /* EX-D23 (M6): وضع العمل المتصل-فقط المحروس — محلي افتراضيًا حتى قرار
   * المشغل بعد بوابة المالك النهائية؛ يُعرض كما هو بلا ادعاء قطع. */
  const [onlineOnly, setOnlineOnly] = useState<boolean | null>(null);

  const loadState = useCallback(async () => {
    setStateLoading(true);
    setStateFailed(false);
    try {
      setState(await fetchManageOnlineState());
    } catch {
      setState(null);
      setStateFailed(true);
    } finally {
      setStateLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadState();
  }, [loadState]);

  const linked = state?.workspaces.some(w => w.linkStatus === "linked") ?? false;
  /* W1 (EX-D24/AUTHZ-05): السياق النشط الصريح — يرسل مع كل استدعاء لاحق
   * ويتحقق منه الخادم (مشروع واحد لكل حساب بنيويًا). */
  const activeWorkspaceId = state?.workspaces[0]?.id;

  useEffect(() => {
    if (!linked) return;
    let active = true;
    fetchManageMode(activeWorkspaceId)
      .then(mode => {
        if (active) setOnlineOnly(mode.onlineOnly);
      })
      .catch(() => {
        if (active) setOnlineOnly(false);
      });
    return () => {
      active = false;
    };
  }, [linked, activeWorkspaceId]);

  async function beginLink(): Promise<void> {
    setActionError(null);
    setPhase({ step: "starting" });
    try {
      const pending = await startManageLink(proof, activeWorkspaceId);
      setPhase({ step: "pending", pending });
    } catch (error) {
      setPhase({ step: "idle" });
      setActionError(error instanceof ApiError ? error.message : "تعذر بدء الربط الآن.");
    }
  }

  async function confirmLink(nonce: string): Promise<void> {
    setActionError(null);
    setPhase(current =>
      current.step === "pending" ? { step: "confirming", pending: current.pending } : current,
    );
    try {
      await confirmManageLink(nonce);
      setPhase({ step: "idle" });
      setProof("");
      await loadState();
    } catch (error) {
      setPhase(current =>
        current.step === "confirming" ? { step: "pending", pending: current.pending } : current,
      );
      setActionError(error instanceof ApiError ? error.message : "تعذر تأكيد الربط الآن.");
    }
  }

  async function unlink(): Promise<void> {
    setActionError(null);
    setPhase({ step: "unlinked-refresh" });
    try {
      await unlinkManage();
      await loadState();
    } catch (error) {
      setActionError(error instanceof ApiError ? error.message : "تعذر فك الربط الآن.");
    } finally {
      setPhase({ step: "idle" });
    }
  }

  function generateProof(): void {
    setActionError(null);
    try {
      setProof(generateManageProofSecret());
    } catch {
      setActionError("تعذّر إنشاء الرمز في هذا المتصفح. حاول مرة أخرى.");
    }
  }

  return (
    <section
      className="micro-profile-account"
      aria-label="ربط المالية بحسابك"
      data-testid="manage-online-section"
    >
      <h2>ربط المالية بحسابك</h2>
      {stateLoading ? (
        <p role="status">جارٍ قراءة حالة الربط…</p>
      ) : stateFailed ? (
        <>
          <p role="alert">تعذّر عرض حالة الربط. حاول مرة أخرى. لم تتغير بياناتك.</p>
          <Button action="quiet" onClick={() => void loadState()}>
            إعادة المحاولة
          </Button>
        </>
      ) : state === null || state.workspaces.length === 0 ? (
        <p>لم يُنشأ مشروع في حسابك بعد.</p>
      ) : state.workspaces.every(w => !w.manageEnabled) ? (
        <p data-testid="manage-capability-disabled">المالية غير مفعّلة لمشروعك بعد.</p>
      ) : linked ? (
        <>
          <p data-testid="manage-linked" className="micro-save-note" role="status">
            هذا الحساب هو مالك بيانات المشروع المالية.
          </p>
          <p data-testid="manage-working-mode">
            وضع العمل:{" "}
            {onlineOnly === null
              ? "جارٍ قراءة وضع العمل…"
              : onlineOnly
                ? "يتطلب اتصالاً بالإنترنت"
                : "الوضع السابق"}
          </p>
          <div className="micro-form-actions">
            <Button
              action="secondary"
              disabled={phase.step === "unlinked-refresh"}
              onClick={() => void unlink()}
            >
              فك الربط
            </Button>
          </div>
        </>
      ) : state.workspaces.some(w => w.linkStatus === "taken") ? (
        <p data-testid="manage-link-taken">لهذا المشروع مالك بالفعل، ولا يمكن إضافة مالك آخر.</p>
      ) : phase.step === "pending" || phase.step === "confirming" ? (
        <>
          <p role="status" data-testid="manage-link-pending">
            طلب الربط بانتظار تأكيدك، وتنتهي مهلته خلال 15 دقيقة.
          </p>
          <div className="micro-form-actions">
            <Button
              action="save"
              disabled={phase.step === "confirming"}
              onClick={() => void confirmLink(phase.step === "pending" ? phase.pending.nonce : "")}
            >
              {phase.step === "confirming" ? "جارٍ التأكيد…" : "أكّد الربط"}
            </Button>
          </div>
        </>
      ) : (
        <>
          <p>لربط بيانات هذا الجهاز بحسابك، أنشئ رمزاً سرياً واحتفظ به، ثم ابدأ الربط وأكّده.</p>
          <label className="micro-field">
            <span>الرمز السري</span>
            <input
              value={proof}
              onChange={event => setProof(event.target.value)}
              placeholder="أنشئ رمزاً ثم انسخه واحتفظ به"
              inputMode="text"
              dir="ltr"
              lang="en"
              data-testid="manage-proof-input"
            />
            <small>يُنشأ الرمز على هذا الجهاز، ولا يُحفظ ولا يُضاف إلى ملف التصدير.</small>
          </label>
          <div className="micro-form-actions">
            <Button action="secondary" onClick={generateProof}>
              إنشاء رمز
            </Button>
            <Button
              action="save"
              disabled={phase.step === "starting" || proof.trim().length < 32}
              onClick={() => void beginLink()}
            >
              {phase.step === "starting" ? "جارٍ البدء…" : "ابدأ الربط"}
            </Button>
          </div>
        </>
      )}
      {actionError ? (
        <p className="micro-field-error" role="alert">
          {actionError}
        </p>
      ) : null}
      <p className="micro-profile-future-note">
        <Link2 aria-hidden="true" /> لا ينقل الربط بياناتك ولا يوقف عملك، <ShieldCheck aria-hidden="true" />{" "}
        وبياناتك المالية محفوظة في حسابك على خادم Micro.
      </p>
    </section>
  );
}
