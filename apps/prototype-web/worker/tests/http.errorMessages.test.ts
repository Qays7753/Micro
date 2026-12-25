/**
 * M-08 (المرحلة 1 — أمر المالك 25/12/2026): رفض مقصود يظهر برسالة «خطأ
 * غير متوقع» — الجذر: worker/http.ts:74 كان يرجع internal_error لأي رمز
 * غير معروف، فتظهر للرفض المقصود رسالة العطل («حدث خطأ غير متوقع»)
 * بدل رسالة صادقة.
 *
 * الاختبار الجامع كما أمر المالك: يجمع رموز HttpError من كود الخادم
 * (مسح نصي لمواضع new HttpError وerrorResponse الحرفية) ويفشل إذا كان
 * أحدها — دون 500 — بلا رسالة في ERROR_MESSAGES؛ وأخطاء 5xx تبقى على
 * «خطأ غير متوقع» بأمر المالك (لا رسائل لها عمداً).
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  ERROR_MESSAGES_FOR_TEST,
  errorResponse,
  UNKNOWN_CODE_REJECTION_MESSAGE,
} from "../http.ts";

/** جذر العامل فوق الملفات الإنتاجية (tests تُستثنى في المسح). */
const WORKER_ROOT = new URL("..", import.meta.url).pathname;

interface CodeUse {
  code: string;
  status: number | null;
}

/** مسح نصي حرفي (نمط حراس المستودع): كل مواضع new HttpError وerrorResponse
 * برمز نصي صريح. الرموز المركبة ديناميكياً خارج نطاق المسح — الحارس يجعل
 * الاندراف مرئياً لا مستحيلًا (حد موثق). */
function collectHttpErrorUses(): CodeUse[] {
  const uses: CodeUse[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      if (entry === "tests" || entry === "node_modules") continue;
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) {
        walk(full);
        continue;
      }
      if (!entry.endsWith(".ts") || entry.includes(".test.")) {
        continue;
      }
      const source = readFileSync(full, "utf8");
      for (const match of source.matchAll(/new HttpError\(\s*(\d+)\s*,\s*"([a-z_]+)"/g)) {
        uses.push({ code: match[2], status: Number(match[1]) });
      }
      for (const match of source.matchAll(/errorResponse\(\s*"([a-z_]+)"\s*,\s*(\d+)/g)) {
        uses.push({ code: match[1], status: Number(match[2]) });
      }
    }
  };
  walk(WORKER_ROOT);
  return uses;
}

describe("M-08 — رسائل رموز الرفض: لا «خطأ غير متوقع» لأي رد 4xx", () => {
  it("كل رمز HttpError دون 500 في كود الخادم له رسالة في ERROR_MESSAGES", () => {
    const uses = collectHttpErrorUses();
    expect(uses.length).toBeGreaterThan(50);
    const missing = [
      ...new Set(
        uses
          .filter(use => (use.status ?? 0) < 500 && !(use.code in ERROR_MESSAGES_FOR_TEST))
          .map(use => `${use.code} (${use.status})`),
      ),
    ];
    expect(missing, `رموز بلا رسالة: ${missing.join("، ")}`).toEqual([]);
  });

  it("الرمز غير المعروف دون 500: رسالة رفض عامة — ليست «خطأ غير متوقع»", async () => {
    const response = errorResponse("totally_unknown_future_code", 403);
    const body = (await response.json()) as { error: { code: string; message: string } };
    expect(response.status).toBe(403);
    expect(body.error.code).toBe("totally_unknown_future_code");
    expect(body.error.message).toBe(UNKNOWN_CODE_REJECTION_MESSAGE);
    expect(body.error.message).not.toContain("غير متوقع");
  });

  it("«خطأ غير متوقع» تبقى لأخطاء 5xx حصراً", async () => {
    const response = errorResponse("totally_unknown_future_code", 503);
    const body = (await response.json()) as { error: { message: string } };
    expect(body.error.message).toContain("حدث خطأ غير متوقع");
    expect(body.error.message).not.toBe(UNKNOWN_CODE_REJECTION_MESSAGE);
  });

  it("admin_account_no_business وone/two_projects_per_account لها رسائلها لا internal_error", async () => {
    for (const code of ["admin_account_no_business", "one_project_per_account", "two_projects_per_account"]) {
      const response = errorResponse(code, 403);
      const body = (await response.json()) as { error: { code: string; message: string } };
      expect(body.error.code).toBe(code);
      expect(body.error.message).not.toContain("غير متوقع");
      expect(body.error.message.length).toBeGreaterThan(10);
    }
  });
});
