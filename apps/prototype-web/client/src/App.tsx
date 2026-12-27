/** Micro design reminder: App composes providers and routes only; money and LocalStore remain outside React. */
/* Q-003: أُزيل Toaster غير المستخدم — لا استدعاء toast() في الإنتاج؛ التغذية الراجعة
 * الفورية تبقى داخل النماذج برسائل inline كما في نظام التصميم. */
import { MicroRouter } from "@/app/MicroRouter";
import { NetworkSessionProvider } from "@/app/NetworkSessionContext";
import { PrototypeServicesProvider } from "@/app/PrototypeServicesContext";
import ErrorBoundary from "./components/ErrorBoundary";
import { ThemeProvider } from "./contexts/ThemeContext";
import { MoneyVisibilityProvider } from "./contexts/MoneyVisibilityContext";

function App() {
  return (
    <ErrorBoundary>
      <PrototypeServicesProvider>
        {/* W5 (D1): الفاتح هو الوضع الافتراضي؛ الداكن اختيار صريح محفوظ
            للمالك — لا يتبع النظام تلقائيًا أبدًا. */}
        <ThemeProvider defaultTheme="light" switchable>
          {/* د6 (27/12/2026): إخفاء المبالغ — تفضيل واحد على الجهاز يقرأه
              المزوّد قبل أول رسم فلا يومض مبلغ عند الفتح، وتسري قناعته على
              كل شاشات المشروع فوراً (لا أسعار السوق ولا حقول الإدخال). */}
          <MoneyVisibilityProvider>
            {/* W6 (GAP-21): أُزيل مزوّد التلميح الميت — لم يُعرض قطّ، وحزمة
                radix كانت تُشحن بلا مستهلك. */}
            {/* EX-D19 (Phase B): مزوّد جلسة قشرية واحدة لحساب Micro المشترك —
                جلب واحد تستهلكه القشرة والصفحات (لا يخزن شيئًا محليًا). */}
            <NetworkSessionProvider>
              <MicroRouter />
            </NetworkSessionProvider>
          </MoneyVisibilityProvider>
        </ThemeProvider>
      </PrototypeServicesProvider>
    </ErrorBoundary>
  );
}

export default App;
