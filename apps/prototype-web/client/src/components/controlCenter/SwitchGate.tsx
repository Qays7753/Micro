/**
 * مركز التحكم (أمر 2/1/2027 — الوكيل 2، البند 3): بوابة قسم مفتوح/مغلق
 * على الشاشة. القرار للخادم: المفتاح يصل في رد الجلسة (`switches`) ومع كل
 * رفض (503 برسالة المالك)، وهنا يُعرض فقط — القسم المغلق يظهر رسالة
 * المالك المهذبة بدل محتواه. لا تخفي البوابة شيئاً بذاتها؛ الخادم يرفض
 * أفعال القسم المغلق سواء وصل الطلب من هذه الشاشة أو من غيرها.
 */
import type { ComponentType } from "react";
import { useNetworkSession } from "@/app/useNetworkSession";
import { EmptyState } from "@/components/primitives";

export type SwitchableModule = "market" | "ask";

const CLOSED_TITLES: Record<SwitchableModule, string> = {
  market: "السوق متوقف مؤقتاً",
  ask: "اسأل مايكرو متوقف مؤقتاً",
};

/** النص الافتراضي إن غاب نص المالك (لا يحدث مع الخادم الحالي). */
const CLOSED_FALLBACKS: Record<SwitchableModule, string> = {
  market: "السوق متوقف مؤقتاً بقرار من الإدارة. سيعود إلى العمل قريباً، وبياناتك محفوظة.",
  ask: "«اسأل مايكرو» متوقف مؤقتاً بقرار من الإدارة. سيعود قريباً.",
};

export function SwitchGate({ module, children }: { module: SwitchableModule; children: React.ReactNode }) {
  const { session } = useNetworkSession();
  const state = session.switches?.[module];
  if (state !== undefined && state.enabled === false) {
    return (
      <EmptyState
        title={CLOSED_TITLES[module]}
        description={state.message || CLOSED_FALLBACKS[module]}
        data-testid={`switch-closed-${module}`}
      />
    );
  }
  return <>{children}</>;
}

/** يغلّف صفحة فتعرض رسالة الإغلاق بدلها حين يكون القسم متوقفاً. */
export function withSwitchGate<P extends object>(module: SwitchableModule, Page: ComponentType<P>) {
  function GatedPage(props: P) {
    return (
      <SwitchGate module={module}>
        <Page {...props} />
      </SwitchGate>
    );
  }
  GatedPage.displayName = `SwitchGate(${Page.displayName || Page.name || "Page"})`;
  return GatedPage;
}
