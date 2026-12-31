import react from "@vitejs/plugin-react";
import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  test: {
    // EX-D20 Phase B: repository-supported local PostgreSQL test path.
    // Boots an embedded PostgreSQL once per run (or uses
    // MICRO_TEST_PG_CONNECTION when provided) for the worker tests.
    globalSetup: [path.resolve(import.meta.dirname, "scripts", "pg-test-server.mjs")],
    /* أ6 (أمر «اسأل مايكرو» 31/12/2026 — DOC-076): مهلة الاختبار وخطّافاته
     * مرة واحدة هنا لا في كل ملف — vitest 4 يهمل الرقم في الموضع الثالث، فكانت
     * المهل لكل ملف بلا أثر وسقطت اختبارات خادم تحت الحمل بمهلة 5ث الافتراضية
     * (CI #1784). لا تغيير في أي توكيد. */
    testTimeout: 120_000,
    hookTimeout: 120_000,
  },
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "client", "src"),
      "@micro-domain": path.resolve(import.meta.dirname, "..", "..", "src", "domain"),
      /* التحصين الكامل (المجموعة ٣): اختبار مسار تحديث PWA الحقيقي (register.ts)
       * يستدعي وحدة virtual:pwa-register الافتراضية — في الاختبار تُستبدل بكعب
       * اختباري مُحكم بلا أي أثر على بناء المنتج (vite.config.ts كما هو). */
      "virtual:pwa-register": path.resolve(
        import.meta.dirname,
        "client",
        "src",
        "pwa",
        "registerSW.virtual.ts",
      ),
    },
  },
});
