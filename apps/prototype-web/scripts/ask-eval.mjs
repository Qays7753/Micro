#!/usr/bin/env node
/**
 * أداة تجربة نموذج «اسأل مايكرو» (أمر خادم المساعد الذكي 31/12/2026 — ذ8).
 *
 * تشغّل الجمل المئتين وأربعين استشارة وهمية وعشرين محاولة خداع على نموذج
 * يُحدَّد بالاسم من قائمة النماذج، عبر واجهة Cloudflare REST بالشكل نفسه الذي
 * يرسله الخادم، وتكتب تقريراً بكل خطأ. المحرّك نفسه كود الخادم (دوال بناء
 * الطلبات وفحص الأجوبة)، ويُحمَّل هنا بحزمة مؤقتة.
 *
 * المفتاح من متغير البيئة CLOUDFLARE_API_TOKEN وحده، ولا يُطبع ولا يُكتب.
 * الاستعمال:
 *   node apps/prototype-web/scripts/ask-eval.mjs --model @cf/ibm-granite/granite-4.0-h-micro --out ask-eval-report.json
 * الخروج: 0 ناجح، و1 اكتمل بحكم غير ناجح، و2 خطأ استعمال.
 */
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

const here = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(here, "..");
const repoRoot = path.resolve(appRoot, "..", "..");

async function main() {
  const temp = mkdtempSync(path.join(os.tmpdir(), "ask-eval-"));
  try {
    await build({
      entryPoints: [path.join(appRoot, "worker", "application", "ask", "assistant", "evalCli.ts")],
      outfile: path.join(temp, "eval-cli.mjs"),
      bundle: true,
      format: "esm",
      platform: "node",
      target: "node22",
      logLevel: "silent",
    });
    const cli = await import(pathToFileURL(path.join(temp, "eval-cli.mjs")).href);
    process.exitCode = await cli.runAskEvalCli(process.argv.slice(2), process.env, {
      repoRoot,
      stdout: line => process.stdout.write(`${line}\n`),
      stderr: line => process.stderr.write(`${line}\n`),
    });
  } catch (error) {
    process.stderr.write(
      `تعذّر تحميل أداة التجربة: ${error instanceof Error ? error.message : "خطأ غير متوقع"}\n`,
    );
    process.exitCode = 2;
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

void main();
