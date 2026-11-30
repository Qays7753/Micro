import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";
import { registerPwaServiceWorker } from "./pwa/register";
import { installManageAppReturnAbsenceCheck } from "@/application/manage/api";

createRoot(document.getElementById("root")!).render(<App />);
registerPwaServiceWorker();
/* G2 (R-6): «فتح التطبيق» يعني تشغيله، أو الرجوع له بعد 60 دقيقة على الأقل
 * وهو بالخلفية — فحص انقطاع واحد لكل عودة للظهور بلغت العتبة. */
installManageAppReturnAbsenceCheck();
