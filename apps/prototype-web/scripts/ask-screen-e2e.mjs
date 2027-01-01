/**
 * ح9 — التجربة الكاملة لشاشة «اسأل مايكرو» على التطبيق الفعلي (أمر الشاشة
 * 31/12/2026 — DOC-079/WS-277): سكربت Playwright بخادم حقيقي (عامل Miniflare
 * فوق قاعدة اختبار محلية) ومشروع فيه 3 أشهر من العمليات، والمساعد الوهمي
 * مرة مطفأً ومرة يعمل (ربط `AI` وهمي — لا نموذج حقيقي). 25 موقفاً، ثم صور
 * للبداية والجواب والبطاقة والإذن على عرض 320 و360 وبخط 200%، مع فحص ألا
 * يقصّ شيء ولا يوجد تمرير أفقي. الصور في مجلد التسليم لا في المستودع.
 *
 * التشغيل: ASK_E2E_PLAYWRIGHT=/tmp/pw ASK_E2E_OUTPUT=<مجلد الصور> node scripts/ask-screen-e2e.mjs
 * (Playwright مثبَّت خارج المستودع: npm i playwright@1.57.0 في مجلد مستقل.)
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { startApp, OUT_DIR } from "./ask-screen-e2e.harness.mjs";

const results = [];
const only = process.env.ASK_E2E_ONLY ? new RegExp(process.env.ASK_E2E_ONLY) : null;

async function scenario(name, run) {
  if (only && !only.test(name)) return;
  const started = Date.now();
  try {
    await run();
    results.push({ name, ok: true, ms: Date.now() - started });
    console.log(`✓ ${name}`);
  } catch (error) {
    const detail = String(error?.message ?? error).split("\n")[0];
    /* عند الفشل: ما كان على الصفحة، وصورة — لتشخيص الموقف بلا إعادة تشغيل. */
    let seen = "";
    try {
      seen = await page.evaluate(
        () =>
          `[${[...new Set([...document.querySelectorAll("[data-testid]")].map(e => e.dataset.testid))].join(" ")}] ${(document.body.innerText ?? "").replace(/\s+/g, " ").slice(0, 300)}`,
      );
      await page.screenshot({ path: join(OUT_DIR, `fail-${results.length + 1}.png`), fullPage: true });
    } catch {
      /* الصفحة نفسها قد تكون مغلقة. */
    }
    results.push({ name, ok: false, ms: Date.now() - started, error: detail, seen });
    console.log(`✗ ${name} — ${detail}\n    الصفحة: ${seen}`);
  }
}

/* ---------- أدوات الصفحة ---------- */
let page;
let app;

/* حد الخادم: 30 نداء أرقام أو أسماء أو فحص مسودة في الدقيقة لكل حساب (نافذة
 * ثابتة). السكربت أسرع من مستخدم حقيقي، فينتظر قبل النداء إن اقترب من الحد. */
const counted = [];
const pace = async () => {
  for (;;) {
    const recent = counted.filter(at => Date.now() - at < 60_000);
    if (recent.length < 24) return;
    const wait = 60_000 - (Date.now() - Math.min(...recent)) + 1000;
    console.log(`  … انتظار ${Math.round(wait / 1000)} ثانية قبل حد المعدل`);
    await page.waitForTimeout(wait);
  }
};

/** يفتح صفحة وينتظر علامة جاهزيتها: «اسأل» (الخانة أو البوابة)، أو الإعدادات، أو الخصوصية. */
async function open(path = "/ask") {
  if (path === "/ask") await pace();
  await page.goto(`${app.origin}${path}`, { waitUntil: "domcontentloaded" });
  const ready =
    path === "/settings"
      ? "[data-testid='settings-group-usage']"
      : path === "/privacy"
        ? "[data-testid='privacy-page']"
        : "[data-testid='ask-composer'], [data-testid='ask-gate']";
  await page.waitForSelector(ready, { timeout: 20000 });
}

const composer = () => page.locator("[data-testid='ask-composer'] textarea");
const lastAnswer = () => page.locator("[data-testid='ask-answer-text']").last();
const card = () => page.locator("[data-testid='ask-card']").last();
const confirm = () => card().locator("[data-testid='ask-card-confirm']");

const idle = () =>
  page.waitForFunction(() => !document.querySelector("[data-testid='ask-busy']"), null, {
    timeout: 20000,
  });

async function send(text) {
  await pace();
  await composer().fill(text);
  await page.locator("[data-testid='ask-send']").click();
  await page.waitForTimeout(100);
  await idle();
}

/** ينتظر حتى يطابق نص العنصر النمط (يُقرأ النص من جديد في كل محاولة). */
async function expectText(locator, pattern, timeout = 15000) {
  await locator.waitFor({ state: "visible", timeout });
  const deadline = Date.now() + timeout;
  for (;;) {
    const text = (await locator.textContent()) ?? "";
    if (pattern.test(text)) return text;
    if (Date.now() > deadline) throw new Error(`«${text.slice(0, 120)}» لا يطابق ${pattern}`);
    await page.waitForTimeout(200);
  }
}

/** يجيب أسئلة المحادثة والبطاقة حتى يُفعَّل «تأكيد»، ثم يضغطه وينتظر «تم الحفظ.» */
async function confirmCard({ prefer = ["الكاش", "كهرباء ومياه", "نعم", "بيع جديد"] } = {}) {
  /* تنبيه له خياران (تكرار: سجّل ثانية أم ألغِ) يُجاب قبل أن يُفعَّل «تأكيد». */
  /* قد يسبق البطاقة سطر سؤال في المحادثة (مثلاً: دفعت من الكاش أم من حسابك؟). */
  for (let step = 0; step < 6 && (await card().count()) === 0; step += 1) {
    const ask = page.locator("[data-testid='ask-ask']").last();
    await ask.waitFor({ timeout: 15000 });
    const buttons = ask.locator("button");
    const labels = await buttons.allTextContents();
    const pick = labels.findIndex(label => prefer.some(p => label.includes(p)));
    await buttons.nth(pick >= 0 ? pick : 0).click();
    await page.waitForTimeout(100);
    await idle();
  }
  await card().waitFor({ timeout: 15000 });
  for (let step = 0; step < 8; step += 1) {
    const buttons = card().locator(
      "[data-testid='ask-card-buttons'] button, [data-testid='ask-card-review'] button, [data-testid='ask-card-notice'] button",
    );
    const count = await buttons.count();
    if (count > 0) {
      const labels = await buttons.allTextContents();
      const pick = labels.findIndex(label => prefer.some(p => label.includes(p)));
      await buttons.nth(pick >= 0 ? pick : 0).click();
      await page.waitForTimeout(150);
      continue;
    }
    const question = card().locator("[data-testid='ask-card-question'] p");
    if ((await question.count()) > 0 && /كم/u.test((await question.textContent()) ?? "")) {
      await send("10");
      continue;
    }
    break;
  }
  await page.waitForFunction(
    () => {
      const button = [...document.querySelectorAll("[data-testid='ask-card-confirm']")].at(-1);
      return button && !button.disabled;
    },
    null,
    { timeout: 15000 },
  );
  await confirm().click();
  await expectText(card().locator("[data-testid='ask-card-saved']"), /تم الحفظ/u);
}

/** صورة بعرض وبخط، مع فحص ألا يوجد تمرير أفقي ولا عنصر يخرج عن العرض. */
async function shot(name, width, fontScale = 1) {
  /* شاشة البداية (الشعار) تختفي بعد وقت محدود؛ لا تُصوَّر الشاشة وهي فوقها. */
  await page.locator(".micro-launch-splash").waitFor({ state: "detached", timeout: 10000 });
  await page.setViewportSize({ width, height: 720 });
  const style =
    fontScale === 1 ? null : await page.addStyleTag({ content: `html{font-size:${fontScale * 100}%}` });
  await page.waitForTimeout(250);
  const overflow = await page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const scroll = document.documentElement.scrollWidth;
    const clipped = [...document.querySelectorAll("[data-testid='ask-surface'] *")]
      .filter(element => {
        const box = element.getBoundingClientRect();
        return box.width > 0 && (box.right > width + 1 || box.left < -1);
      })
      .slice(0, 3)
      .map(element => `${element.tagName.toLowerCase()}.${String(element.className).split(" ")[0]}`);
    return { scroll, width, clipped };
  });
  const file = join(OUT_DIR, `${name}-${width}${fontScale === 1 ? "" : `-font${fontScale * 100}`}.png`);
  await page.screenshot({ path: file, fullPage: true });
  if (style) await style.evaluate(node => node.remove());
  if (overflow.scroll > overflow.width || overflow.clipped.length > 0)
    throw new Error(`تمرير أفقي أو قصّ في ${name} (${width}, خط ${fontScale}): ${JSON.stringify(overflow)}`);
}

const answered = () => expectText(lastAnswer(), /\S/u);
const answerHasNumber = () => expectText(lastAnswer(), /\d/u);

/* ---------- التنفيذ ---------- */
app = await startApp();
const browser = await app.chromium.launch({
  headless: true,
  args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"],
});
const context = await browser.newContext({
  viewport: { width: 320, height: 640 },
  locale: "ar",
  permissions: ["microphone"],
});
await context.addCookies([app.cookie]);
page = await context.newPage();
page.setDefaultTimeout(15000);
page.on("response", response => {
  const path = new URL(response.url()).pathname;
  if (path === "/api/ask/figures" || path === "/api/ask/names" || path === "/api/ask/draft-check")
    counted.push(Date.now());
});
if (process.env.ASK_E2E_DEBUG) {
  page.on("console", message => console.log(`[console:${message.type()}] ${message.text().slice(0, 200)}`));
  page.on("pageerror", error => console.log(`[pageerror] ${String(error).slice(0, 200)}`));
  page.on("response", async response => {
    if (!response.url().includes("/api/")) return;
    const path = new URL(response.url()).pathname;
    console.log(`[api] ${response.status()} ${response.request().method()} ${path}`);
    if (response.status() >= 400) console.log(`[error-body] ${(await response.text()).slice(0, 600)}`);
    if (response.status() >= 400)
      console.log(`[error-req] ${(response.request().postData() ?? "").slice(0, 600)}`);
    if (/draft-check|explain|understand|transcribe|consent/u.test(path)) {
      console.log(`[req] ${(response.request().postData() ?? "").slice(0, 600)}`);
      console.log(`[body] ${(await response.text()).slice(0, 600)}`);
    }
  });
}
mkdirSync(OUT_DIR, { recursive: true });
await open();

/* المساعد مطفأ (الحال اليوم): الأسئلة والتسجيل — العناوين المعتمدة من «كل الأسئلة» */
const FIGURE_QUESTIONS = [
  "كم صافي الربح الشهر الماضي؟",
  "كم المبيعات الشهر الماضي؟",
  "كم الرصيد المتوفر الآن؟",
  "كم المستحق لي؟",
  "ما أعلى شهر ربحاً؟",
  "من عليه مستحقات لي؟",
  "كم صافي الربح منذ البداية؟",
  "كم متوسط قيمة الطلب؟",
];
for (const [index, question] of FIGURE_QUESTIONS.entries())
  await scenario(`سؤال أرقام ${index + 1}: ${question}`, async () => {
    await open();
    if (index === 4 || index === 7) {
      /* سؤالان من قائمة «كل الأسئلة» لا بالكتابة (ح3). */
      await page.locator("[data-testid='ask-all-questions-toggle']").click();
      await page.locator("[data-testid='ask-all-questions']").waitFor();
      await page.locator("[data-testid='ask-question']", { hasText: question }).click();
    } else await send(question);
    await answered();
    await answerHasNumber();
  });

const RECORDINGS = [
  ["بيع كاش", "بعت كيك شوكولاتة بـ5 كاش"],
  ["مصروف", "صرفت 10 كهرباء كاش"],
  ["شراء بالدين", "اشتريت طحين بـ15 من مخبز الحكيم بالدين"],
  ["تحصيل", "حصّلت من رنا 5 كاش"],
  ["سداد دين", "دفعت لمخبز الحكيم 3 كاش"],
  ["تحويل", "حولت 20 من الكاش للحساب"],
  ["سحب شخصي", "سحبت 10 من الكاش"],
  ["إيداع", "أودعت 10 كاش"],
];
for (const [index, [type, sentence]] of RECORDINGS.entries())
  await scenario(`تسجيل ${index + 1} (${type}): ${sentence}`, async () => {
    await open();
    await send(sentence);
    await confirmCard({ prefer: ["سداد", "الكاش", "كهرباء ومياه", "نعم", "بيع جديد"] });
    await expectText(card(), /راجعها قبل الحفظ/u);
  });

await scenario("تكرار: عملية مثلها اليوم تُنبَّه قبل الحفظ", async () => {
  const sentence = "بعت كيك شوكولاتة بـ5 كاش اليوم";
  await open();
  await send(sentence);
  await confirmCard({ prefer: ["بيع جديد"] });
  await open();
  await send(sentence);
  await card().waitFor();
  await expectText(card(), /سجّلت عملية مثلها اليوم الساعة/u);
  await confirmCard({ prefer: ["سجّل عملية ثانية", "الكاش"] });
});

await scenario("صندوق يصير سالباً: تنبيه قبل الحفظ", async () => {
  await open();
  await send("صرفت 100000 كهرباء كاش");
  await card().waitFor();
  await expectText(card(), /سيصبح سالباً بعد هذه العملية/u);
  await confirmCard({ prefer: ["الكاش"] });
});

await scenario("عمليتان في رسالة واحدة: بطاقة واحدة وتأكيد واحد", async () => {
  await open();
  /* بيع وتحويل: لا تعتمد على رصيد شخص سبق تحصيله في موقف آخر. */
  await send("بعت كيك وحولت 10 من الكاش للحساب");
  await confirmCard({ prefer: ["الكاش", "نعم"] });
  await expectText(card(), /هذه عمليتان\. راجعها قبل الحفظ:/u);
  if ((await page.locator("[data-testid='ask-card']").count()) !== 1)
    throw new Error("ظهرت أكثر من بطاقة لعمليتين");
});

await scenario("المساعد مطفأ: سؤال رأي بنص تعذّره المعتمد، وسؤال لم يُفهم بالنص المعتمد", async () => {
  await open();
  await send("كيف أزيد ربحي؟");
  await expectText(page.locator("[data-testid='ask-line']").last(), /الشرح والاستشارة غير متاحين الآن/u);
  await send("كم المتبقي عليها؟");
  await expectText(page.locator("[data-testid='ask-line']").last(), /لم أفهم السؤال/u);
});

await scenario("المبالغ المخفية: «•••» في الجواب وزر «أظهر المبالغ»", async () => {
  await open("/settings");
  await page.locator("[data-testid='settings-group-usage']").click();
  const toggle = page.locator("section[aria-label='إخفاء المبالغ'] button");
  await toggle.waitFor();
  await toggle.click();
  await expectText(toggle, /إظهار المبالغ/u);
  /* الحفظ على الجهاز غير متزامن: نرى أثره قبل مغادرة الصفحة. */
  await page.waitForTimeout(600);
  await open();
  await send("كم صافي الربح الشهر الماضي؟");
  await page.waitForSelector("[data-testid='ask-hidden-amounts']");
  const text = await lastAnswer().textContent();
  if (!text?.includes("•••")) throw new Error(`الجواب بلا حجب: ${text}`);
  await page.locator("[data-testid='ask-show-amounts']").click();
  await answerHasNumber();
  if ((await lastAnswer().textContent())?.includes("•••")) throw new Error("الحجب لم يُرفع");
  /* نعيد المبالغ ظاهرة لبقية المواقف. */
  await open("/settings");
  await page.locator("[data-testid='settings-group-usage']").click();
  const show = page.locator("section[aria-label='إخفاء المبالغ'] button");
  /* ننتظر قراءة الحالة المحفوظة أولاً (الحفظ على الجهاز غير متزامن) ثم نعيدها. */
  await expectText(show, /إظهار المبالغ/u);
  await show.click();
  await expectText(show, /إخفاء المبالغ/u);
  await page.waitForTimeout(600);
});

await scenario("بلا إنترنت: النص المعتمد والنص يبقى في الخانة، ثم يعمل بعودة الاتصال", async () => {
  const question = "كم الرصيد المتوفر الآن؟";
  await open();
  await context.setOffline(true);
  await composer().fill(question);
  await page.locator("[data-testid='ask-send']").click();
  await page.waitForSelector("[data-testid='ask-offline']");
  if ((await composer().inputValue()) !== question) throw new Error("النص لم يبقَ في الخانة");
  await context.setOffline(false);
  await page.locator("[data-testid='ask-send']").click();
  await answered();
  await answerHasNumber();
});

/* المساعد الوهمي يعمل: الإذن ثم الشرح والاستشارة والحد والصوت */
await app.settings({ assistantEnabled: true, voiceEnabled: true });
await scenario("إذن ثم شرح: بطاقة الإذن عند أول سؤال يحتاجه، ثم الشرح تحت الرقم", async () => {
  await open();
  await send("كم صافي الربح الشهر الماضي؟");
  await answerHasNumber();
  await send("لماذا؟");
  const consent = page.locator("[data-testid='ask-consent']");
  await consent.waitFor();
  await shot("consent", 320);
  await shot("consent", 360);
  await shot("consent", 320, 2);
  await shot("consent", 360, 2);
  await consent.getByRole("button", { name: "أسمح" }).click();
  await expectText(page.locator("[data-testid='ask-assistant-answer']").last(), /رصيدك/u);
  await answerHasNumber();
});

await scenario("استشارة بسؤال: سطر الرأي وجواب، وسؤال المساعد بأزراره", async () => {
  app.ai.script = { ...app.ai.script, ask: "هل تراجع مصاريف ثابتة معينة؟", askOptions: ["نعم", "لا"] };
  await open();
  await send("كيف أزيد ربحي؟");
  await expectText(page.locator("[data-testid='ask-assistant-opinion']").last(), /رأي المساعد الذكي/u);
  const ask = page.locator("[data-testid='ask-assistant-ask']").last();
  await expectText(ask, /هل تراجع/u);
  await ask.getByRole("button", { name: "نعم" }).click();
  await page.waitForFunction(
    () => document.querySelectorAll("[data-testid='ask-assistant-answer']").length === 2,
  );
  app.ai.script = { ...app.ai.script, ask: null, askOptions: [] };
});

await scenario("حد منتهٍ: نص القسم 5 المعتمد", async () => {
  await app.settings({ assistantEnabled: true, voiceEnabled: true, userDailyAdvice: 1 });
  await open();
  await send("كيف أزيد ربحي؟");
  await expectText(
    page.locator("[data-testid='ask-line']").last(),
    /انتهت أسئلة الشرح والاستشارة لهذا اليوم/u,
  );
  await app.settings({ assistantEnabled: true, voiceEnabled: true, userDailyAdvice: 20 });
});

await scenario("صوت وهمي: زر الميكروفون، تسجيل ثم نص في الخانة للمراجعة", async () => {
  await open();
  const mic = page.locator("[data-testid='ask-mic']");
  await mic.waitFor();
  await mic.click();
  await page.waitForFunction(
    () => /أستمع… 00:0[1-9]/u.test(document.querySelector("[data-testid='ask-voice']")?.textContent ?? ""),
    null,
    { timeout: 10000 },
  );
  await mic.click();
  await page.waitForFunction(
    () =>
      /راجع النص قبل الإرسال/u.test(document.querySelector("[data-testid='ask-voice']")?.textContent ?? ""),
    null,
    { timeout: 15000 },
  );
  if ((await composer().inputValue()) !== app.ai.script.voice)
    throw new Error("النص المحوَّل لم يدخل الخانة");
});

/* صور البداية والجواب والبطاقة على العرضين وبالخط المضاعف */
await scenario("الصور: البداية والجواب والبطاقة على 320 و360 وبخط 200% بلا قصّ ولا تمرير أفقي", async () => {
  await open();
  await expectText(page.locator("[data-testid='ask-start']"), /كيف أساعدك اليوم/u);
  for (const width of [320, 360]) {
    await shot("start", width);
    await shot("start", width, 2);
  }
  await send("كم صافي الربح الشهر الماضي؟");
  await answerHasNumber();
  for (const width of [320, 360]) {
    await shot("answer", width);
    await shot("answer", width, 2);
  }
  /* خيط جديد: بعد جواب أرقام يقرأ المحرّك الجملة القصيرة متابعةً للسؤال (قاعدة ≤5 كلمات). */
  await open();
  await send("صرفت 12 كهرباء كاش");
  await card().waitFor();
  for (const width of [320, 360]) {
    await shot("card", width);
    await shot("card", width, 2);
  }
});

await browser.close();
await app.close();
const failed = results.filter(result => !result.ok);
writeFileSync(join(OUT_DIR, "report.json"), JSON.stringify({ results, failed: failed.length }, null, 2));
console.log(`\n${results.length - failed.length}/${results.length} ناجحة؛ الصور والتقرير في ${OUT_DIR}`);
process.exit(failed.length > 0 ? 1 : 0);
