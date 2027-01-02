/**
 * أمر أساس القالب 2/1/2027 — البند 3: كلمة واحدة لكل شيء — الحارس.
 *
 * قائمة كلمات مرجع الرحلات (2/1/2027) مطبقة على كل نص يراه المستخدم في
 * مانج واسأل مايكرو والمالية والملف ونصوص واتساب. هذا الحارس يفشل حين تعود
 * كلمة مستبدلة إلى نص معروض.
 *
 * ما يُفحص: مصادر النص المعروض فقط — كتالوج مانج (وفيه نصوص المالية
 * والواتساب)، وكتالوج الملف، ونصوص «اسأل مايكرو» في العميل، وأسماء أسئلته
 * وأجوبته المعتمدة في النواة، وأسماء التنقل.
 *
 * ما لا يُفحص (قوائم الكلام المكتوب): فهم كلام المستخدم في
 * src/domain/ask/understanding/ وaskCardAnswers.ts وملف الجولات
 * ask-test-sentences.json — من يكتب «كاش» أو «من مالي الخاص» يُفهم كما كان.
 *
 * قاعدة «مدفوع بالكامل» بدل «المدفوع 20 من 20» قاعدة عرض وقت التشغيل
 * (تساوي نصين جاهزين)، وتُختبر في اختبارات المكوّنات لا هنا.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { MANAGE_STRINGS_AR } from "./index";

const REPO_ROOT = new URL("../../../../../../../", import.meta.url);

function read(url: URL): string {
  return readFileSync(fileURLToPath(url), "utf8");
}

/** كلمة عربية دون أن تكون جزءاً من كلمة أطول. */
function word(pattern: string): RegExp {
  return new RegExp(`(?<![\\u0600-\\u06FF])(?:${pattern})(?![\\u0600-\\u06FF])`, "u");
}

/** (المعتمد ← يُستبدل) من جدول المرجع. */
const REPLACED: ReadonlyArray<readonly [string, RegExp]> = [
  ["نقد", /الكاش|النقدي/u],
  ["نقد", word("كاش")],
  ["حساب", /الحساب البنكي|البنك/u],
  ["من مالي الشخصي", /مالي الخاص/u],
  ["لك", /المستحقات لك/u],
  ["عليك", /الالتزامات عليك/u],
  ["الباقي", /المتبقي|متبقٍ|متبقي/u],
  ["الطلبات", /متتبّع الطلبات|طلباتي|المتتبّع/u],
  ["إعلاناتي", /مساحة المورد/u],
  ["عُدّلت / أُلغيت", /معدَّلة|ملغاة|ملغى/u],
];

/** مصادر النص المعروض — مسارات من جذر المستودع. */
const DISPLAY_SOURCES: readonly string[] = [
  "apps/prototype-web/client/src/application/manage/strings/ar.ts",
  "apps/prototype-web/client/src/application/profile/strings/ar.ts",
  "apps/prototype-web/client/src/application/ask/askTexts.ts",
  "apps/prototype-web/client/src/application/ask/askStart.ts",
  "apps/prototype-web/client/src/application/ask/askGuidance.ts",
  "apps/prototype-web/client/src/application/ask/askCard.ts",
  "apps/prototype-web/client/src/application/ask/askCardChecks.ts",
  "apps/prototype-web/client/src/application/ask/askAssistantTexts.ts",
  "apps/prototype-web/client/src/application/ask/askHistoryTexts.ts",
  "apps/prototype-web/client/src/application/ask/askSettingsTexts.ts",
  "apps/prototype-web/client/src/application/ask/askVoiceTexts.ts",
  "apps/prototype-web/client/src/app/navigation.ts",
  "src/domain/ask/questionsPartOne.ts",
  "src/domain/ask/questionsPartTwo.ts",
  "src/domain/ask/answers/approvedQuestions1.ts",
  "src/domain/ask/answers/approvedQuestions2.ts",
  "src/domain/ask/answers/approvedQuestions3.ts",
  "src/domain/ask/answers/approvedQuestions4.ts",
  "src/domain/ask/answers/approvedRecording.ts",
  "src/domain/ask/answers/approvedHelp.ts",
  "src/domain/ask/answers/approvedOther.ts",
  "src/domain/ask/answers/answerStates.ts",
  "src/domain/ask/answers/compose.ts",
];

/** السطور التي يجوز فيها لفظ قريب بالمعنى الآخر: «المستحق حتى {date}" موعد
 * استحقاق دفعة (معنى آخر غير «ما لك»). */
const ALLOWED_LINES: readonly RegExp[] = [/المستحق حتى \{date\}/u];

function stringLiterals(source: string): string[] {
  const literals: string[] = [];
  for (const raw of source.split("\n")) {
    const line = raw.trim();
    /* التعليقات ليست نصاً معروضاً. */
    if (line.startsWith("//") || line.startsWith("*") || line.startsWith("/*")) continue;
    if (ALLOWED_LINES.some(allowed => allowed.test(line))) continue;
    /* كل نص بين علامتي اقتباس مزدوجتين (تخطي \" داخل النص). */
    let index = 0;
    while (index < line.length) {
      const start = line.indexOf('"', index);
      if (start < 0) break;
      let end = start + 1;
      while (end < line.length && (line[end] !== '"' || line[end - 1] === "\\")) end += 1;
      literals.push(line.slice(start + 1, end));
      index = end + 1;
    }
  }
  return literals;
}

describe("أمر أساس القالب — البند 3: كلمة واحدة لكل شيء (حارس)", () => {
  const texts: Array<{ where: string; text: string }> = Object.entries(MANAGE_STRINGS_AR).map(
    ([key, text]) => ({
      where: `manage strings ${key}`,
      text,
    }),
  );
  /* كتالوج مانج (أول مصدر) مُدخل بقيمه أعلاه؛ الباقي يُقرأ حرفياً. */
  for (const path of DISPLAY_SOURCES.slice(1)) {
    for (const text of stringLiterals(read(new URL(path, REPO_ROOT)))) {
      texts.push({ where: path, text });
    }
  }

  it("كل مصدر معروض موجود", () => {
    expect(texts.length).toBeGreaterThan(300);
  });

  for (const [adopted, replaced] of REPLACED) {
    it(`«${adopted}»: لا تعود الكلمة المستبدلة إلى نص معروض`, () => {
      const offenders = texts
        .filter(entry => replaced.test(entry.text))
        .map(entry => `${entry.where}: ${entry.text}`);
      expect(offenders).toEqual([]);
    });
  }

  it("فهم الكلام المكتوب لا يتغير: «كاش» و«من مالي الخاص» ما زالا مفهومين", () => {
    const answers = read(
      new URL("apps/prototype-web/client/src/application/ask/askCardAnswers.ts", REPO_ROOT),
    );
    expect(answers).toMatch(/كاش/u);
    expect(answers).toMatch(/مالي الخاص/u);
    const lexicon = read(new URL("src/domain/ask/understanding/lexiconTopics.ts", REPO_ROOT));
    expect(lexicon).toMatch(/مستحقات/u);
  });
});
