/**
 * جولة المتصفح للسوق (أمر «أقسام خارج نماذج المال» 2/1/2027 — ف32): تُشغّل
 * التطبيق الفعلي محلياً على حامل «اسأل» نفسه (قاعدة اختبار مدمجة وعامل حقيقي
 * ودخول وهمي وبناء العميل بـVite)، وتزرع الإعلانات التجريبية
 * (market-trial-listings.mjs)، ثم تمشي البحث والقسم والإعلان والمحفوظ والتواصل
 * على عرض 360 في الوضعين الفاتح والداكن، وتسجل لكل شاشة: صورة، وهل فيه تمرير
 * أفقي أو نص مقصوص، ونص الشاشة وروابط التواصل. الناتج في /tmp/market-walk.
 *
 * الاستعمال (من apps/prototype-web): node scripts/market-walk-e2e.mjs
 */
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createRequire } from "node:module";
import postgres from "postgres";
import { startApp } from "./ask-screen-e2e.harness.mjs";
import { seedMarketTrialListings } from "./market-trial-listings.mjs";

const APP = new URL("..", import.meta.url).pathname.replace(/\/$/, "");
const OUT = process.env.MARKET_WALK_OUTPUT ?? "/tmp/market-walk";
mkdirSync(OUT, { recursive: true });

async function bundleNormalize() {
  const require = createRequire(import.meta.url);
  const esbuild = require("esbuild");
  const out = join(OUT, "normalize.bundle.mjs");
  await esbuild.build({
    entryPoints: [`${APP}/worker/domain/marketText.ts`],
    bundle: true,
    format: "esm",
    platform: "node",
    target: "node24",
    packages: "external",
    outfile: out,
    logLevel: "error",
  });
  return (await import(out)).normalizeArabicText;
}

const report = { screens: {}, observations: [] };

async function snap(page, name, { note = "" } = {}) {
  await page.waitForLoadState("networkidle").catch(() => undefined);
  await page
    .locator(".micro-launch-splash")
    .waitFor({ state: "detached", timeout: 15000 })
    .catch(() => undefined);
  await page.waitForTimeout(400);
  const metrics = await page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const scroll = document.documentElement.scrollWidth;
    const insideScroller = element => {
      for (let node = element.parentElement; node !== null; node = node.parentElement) {
        const ox = getComputedStyle(node).overflowX;
        if (ox === "auto" || ox === "scroll" || ox === "hidden") return true;
      }
      return false;
    };
    const clipped = [...document.querySelectorAll("body *")]
      .filter(element => {
        const box = element.getBoundingClientRect();
        const style = getComputedStyle(element);
        return (
          box.width > 0 &&
          style.visibility !== "hidden" &&
          style.position !== "fixed" &&
          (box.right > width + 1 || box.left < -1) &&
          !element.closest("[aria-hidden='true']") &&
          !insideScroller(element)
        );
      })
      .slice(0, 8)
      .map(element => {
        const style = getComputedStyle(element);
        return `${element.tagName.toLowerCase()}.${String(element.className).split(" ").slice(0, 2).join(".")}:${(element.textContent ?? "").slice(0, 24)} [L${Math.round(element.getBoundingClientRect().left)} R${Math.round(element.getBoundingClientRect().right)} ws=${style.whiteSpace} minW=${style.minWidth} ox=${style.overflowX}]`;
      });
    return { scroll, width, clipped };
  });
  const file = join(OUT, `${name}.png`);
  await page.screenshot({ path: file, fullPage: true });
  const text = await page.evaluate(() => (document.querySelector("main") ?? document.body).innerText);
  report.screens[name] = {
    url: page.url(),
    ...metrics,
    horizontalScroll: metrics.scroll > metrics.width + 1,
    text: text.slice(0, 3000),
    note,
  };
  console.log(
    `${name}: ${page.url()} scroll=${metrics.scroll}/${metrics.width} clipped=${metrics.clipped.length}`,
  );
  return report.screens[name];
}

async function main() {
  const normalize = await bundleNormalize();
  const app = await startApp({ port: 4321 });
  const admin = postgres(process.env.MICRO_TEST_PG_CONNECTION, { max: 1 });
  const rows =
    await admin`select datname as name from pg_database where datname like 'micro_tf_%' order by datname desc`;
  await admin.end();
  if (rows.length === 0) throw new Error("no test database found");
  const sql = postgres(process.env.MICRO_TEST_PG_CONNECTION.replace(/\/[^/]*$/, `/${rows[0].name}`), {
    max: 1,
  });
  /* حامل الاختبارات يفرغ كل الجداول بعد الترحيلات — والبيانات المرجعية
   * (المدن والمناطق والأقسام وخصائصها وإعدادات السوق) تُعاد من الترحيلات
   * نفسها: كل INSERT في تلك الجداول مكرر الآمن (ON CONFLICT DO NOTHING). */
  const migrationsDir = `${APP}/worker/db/migrations-pg`;
  const referenceTables = /^(mk_area|mk_category|mk_settings|mk_property_value|mk_city|mk_property)\b/;
  for (const file of readdirSync(migrationsDir)
    .filter(name => name.endsWith(".sql"))
    .sort()) {
    const body = readFileSync(join(migrationsDir, file), "utf8")
      .split("\n")
      .filter(line => !line.trimStart().startsWith("--"))
      .join("\n");
    for (const statement of body.split(";")) {
      const match = /^\s*INSERT INTO (\w+)/.exec(statement);
      if (match !== null && referenceTables.test(match[1])) await sql.unsafe(statement);
    }
  }
  const seeded = await seedMarketTrialListings(sql, { normalize });
  await sql.end();
  report.seeded = seeded.length;

  const browser = await app.chromium.launch();
  const context = await browser.newContext({
    viewport: { width: 360, height: 740 },
    locale: "ar-JO",
    colorScheme: "light",
    deviceScaleFactor: 1,
  });
  await context.addCookies([app.cookie]);
  const page = await context.newPage();
  const base = app.origin;

  /* 1. الرئيسية */
  await page.goto(`${base}/market`);
  await snap(page, "01-home-light");

  /* 2. البحث بكلمة موجودة */
  await page.getByTestId("market-search-field").click();
  await page.waitForTimeout(500);
  await snap(page, "02-search-open");
  await page.keyboard.type("كراتين");
  await page.waitForTimeout(1200);
  await snap(page, "03-search-suggest");
  await page.getByText('ابحث عن "كراتين"').click();
  await page.waitForTimeout(1200);
  await snap(page, "03b-search-results");
  report.observations.push({ step: "search-cards", cards: await page.getByTestId("market-card").count() });

  /* 3. البحث بكلمة غير موجودة */
  await page.goto(`${base}/market/search?q=${encodeURIComponent("كلمة غير موجودة تماما")}`);
  await snap(page, "04-search-empty");

  /* 4. الأقسام */
  await page.goto(`${base}/market/categories`);
  await snap(page, "05-categories");
  await page.goto(`${base}/market`);
  await snap(page, "06-home-again");

  /* 5. إعلان بسعر ثابت */
  await page.goto(`${base}/market/search?q=كراتين`);
  await snap(page, "07-search-page");
  const firstCard = page.getByTestId("market-card").first();
  if ((await firstCard.count()) > 0) {
    await firstCard.click();
    await snap(page, "08-listing-fixed");
    report.observations.push({
      step: "contact-links",
      links: await page.evaluate(() =>
        [...document.querySelectorAll("a[href^='tel:'], a[href*='wa.me'], a[href*='api.whatsapp']")].map(
          a => ({
            text: (a.textContent ?? "").trim().slice(0, 40),
            href: a.getAttribute("href"),
          }),
        ),
      ),
    });
  }

  /* 6. إعلان بلا سعر */
  const contact = seeded.find(listing => listing.mode === "contact");
  if (contact !== undefined) {
    await page.goto(`${base}/market/listing/${contact.id}`);
    await snap(page, "09-listing-no-price");
    report.observations.push({
      step: "contact-links-no-price",
      links: await page.evaluate(() =>
        [...document.querySelectorAll("a[href^='tel:'], a[href*='wa.me'], a[href*='api.whatsapp']")].map(
          a => ({
            text: (a.textContent ?? "").trim().slice(0, 40),
            href: a.getAttribute("href"),
          }),
        ),
      ),
    });
  }

  /* 7. عنوان طويل */
  const long = seeded.reduce(
    (best, listing) => (listing.title.length > best.title.length ? listing : best),
    seeded[0],
  );
  await page.goto(`${base}/market/listing/${long.id}`);
  await snap(page, "10-listing-long-title", { note: `title length ${long.title.length}` });

  /* 8. المحفوظ: احفظ من البطاقة ثم افتح المحفوظ */
  await page.goto(`${base}/market/search?q=${encodeURIComponent("كراتين")}`);
  await page
    .getByTestId("market-card")
    .first()
    .waitFor({ state: "visible", timeout: 10000 })
    .catch(() => undefined);
  const saveButton = page.getByTestId("market-card-save").first();
  if ((await saveButton.count()) > 0) {
    await saveButton.click();
    await page.waitForTimeout(800);
    await snap(page, "11-card-saved");
    await page.goto(`${base}/market/saved`);
    await snap(page, "12-saved");
    const remove = page.getByTestId("market-card-remove").first();
    if ((await remove.count()) > 0) {
      await remove.click();
      await page.waitForTimeout(800);
      await snap(page, "13-saved-after-remove");
    }
  } else {
    await page.goto(`${base}/market/saved`);
    await snap(page, "12-saved-gate");
  }

  /* 9. الوضع الداكن على عرض 360 */
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto(`${base}/market`);
  await snap(page, "14-home-dark");
  if (contact !== undefined) {
    await page.goto(`${base}/market/listing/${contact.id}`);
    await snap(page, "15-listing-dark");
  }

  /* 10. خط 200% */
  await page.emulateMedia({ colorScheme: "light" });
  await page.addStyleTag({ content: "html{font-size:200%}" });
  await page.goto(`${base}/market`);
  await page.addStyleTag({ content: "html{font-size:200%}" });
  await page.waitForTimeout(400);
  await snap(page, "16-home-font200");
  await page.goto(`${base}/market/listing/${long.id}`);
  await page.addStyleTag({ content: "html{font-size:200%}" });
  await page.waitForTimeout(400);
  await snap(page, "17-listing-font200");

  writeFileSync(join(OUT, "report.json"), JSON.stringify(report, null, 2));
  await browser.close();
  await app.close();
  console.log(`seeded ${seeded.length}; report at ${OUT}/report.json`);
}

main().catch(error => {
  console.error(error);
  process.exit(1);
});
