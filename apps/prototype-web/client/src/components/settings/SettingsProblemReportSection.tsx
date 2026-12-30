/**
 * أمر «أبلغ عن مشكلة» (30/12/2026): قسم «أبلغ عن مشكلة» داخل الإعدادات —
 * يفتح النموذج بالشاشة التي كان عليها المستخدم قبل الإعدادات إن عُرفت،
 * وإلا فالإعدادات. الشاشة تُحفظ في الذاكرة وحدها (لا تخزين محلي).
 */
import { useState } from "react";
import { routeTemplateFor } from "@/application/diagnostics";
import { ProblemReportForm } from "@/components/problemReports/ProblemReportForm";

/** الشاشة المرسلة: قالب المسار السابق إن كان معروفاً، وإلا فالإعدادات. */
export function problemReportScreenFor(previousScreen: string): string {
  const template = routeTemplateFor(previousScreen);
  return template === "/unknown" ? "/settings" : template;
}

export function SettingsProblemReportSection({ previousScreen }: { previousScreen: string }) {
  /* تُحفظ في الذاكرة وحدها: تُشتق مرة عند فتح القسم ولا تتبع تغيّر الرابط. */
  const [screen] = useState(() => problemReportScreenFor(previousScreen));
  return (
    <section className="micro-settings-problem" data-testid="settings-problem-report-section">
      <div className="micro-page-heading">
        <h2>أبلغ عن مشكلة</h2>
        <p>ما لا يُسقط الشاشة لا يصل الإدارة وحده — قله هنا بأسلوبك.</p>
      </div>
      <ProblemReportForm screen={screen} />
    </section>
  );
}
