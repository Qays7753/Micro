#!/usr/bin/env node
/**
 * توليد زوج مفاتيح النسخ المشفّر — بند 2 من أمر النسخ الليلي المشفّر
 * (الوكيل 2، 1/1/2027). يُشغَّل على **آلة المالك** لا على الخادم أبداً.
 *
 *   node scripts/backup-keygen.mjs --out <ملف-المفتاح-الخاص> [--bits 4096]
 *   node scripts/backup-keygen.mjs --fingerprint <ملف-المفتاح-العام>
 *
 * السلوك:
 *  - ينشئ زوج RSA-OAEP (SHA-256) بـWebCrypto فقط؛ 4096بت افتراضياً.
 *  - المفتاح **الخاص يُكتب إلى الملف الذي يختاره الشخص فقط**، بصلاحية 0600،
 *    ولا يُطبع على الشاشة ولا يُمرَّر بأي رابط أو متغير. يرفض الكتابة فوق
 *    ملف موجود.
 *  - المفتاح **العام** يُطبع (هو عام) ويُكتب بجوار الخاص بلاحقة `.pub`؛
 *    قيمته هي ما يُوضع في إعداد العامل `BACKUP_PUBLIC_KEY`.
 *  - يطبع بصمة المفتاح (kid) لتُطابق ما يظهر في ترويس أي نسخة.
 * آخر سطر يذكر بأن الملف الخاص لا يُرفع ولا يُنسخ إلى المستودع.
 */

import { closeSync, existsSync, mkdirSync, openSync, writeSync } from "node:fs";
import { dirname } from "node:path";
import process from "node:process";
import { importBackupPublicKey, keyIdOf } from "../worker/application/backup/backupCrypto.ts";

const USAGE =
  "الاستعمال: node scripts/backup-keygen.mjs --out <ملف-المفتاح-الخاص> [--bits 3072|4096]\n" +
  "أو:        node scripts/backup-keygen.mjs --fingerprint <ملف-المفتاح-العام>";

function argument(name) {
  const index = process.argv.indexOf(name);
  return index === -1 || process.argv[index + 1] === undefined ? null : process.argv[index + 1];
}

function toPem(label, der) {
  const base64 = Buffer.from(der)
    .toString("base64")
    .replace(/(.{64})/g, "$1\n");
  return `-----BEGIN ${label}-----\n${base64}\n-----END ${label}-----\n`;
}

/** يولّد الزوج ويعيد { privatePem, publicPem, kid } — بلا أي كتابة. */
export async function generateKeyPair(bits = 4096) {
  if (bits !== 3072 && bits !== 4096) throw new Error("bits must be 3072 or 4096");
  const pair = await crypto.subtle.generateKey(
    { name: "RSA-OAEP", modulusLength: bits, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true,
    ["encrypt", "decrypt"],
  );
  const publicPem = toPem("PUBLIC KEY", await crypto.subtle.exportKey("spki", pair.publicKey));
  const privatePem = toPem("PRIVATE KEY", await crypto.subtle.exportKey("pkcs8", pair.privateKey));
  const kid = await keyIdOf(await importBackupPublicKey(publicPem));
  return { privatePem, publicPem, kid };
}

/** يكتب الملف بصلاحية 0600 ويرفض الملف الموجود — يعيد false إن كان موجوداً. */
export function writePrivateFile(path, contents) {
  if (existsSync(path)) return false;
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const fd = openSync(path, "wx", 0o600);
  try {
    writeSync(fd, contents, "utf8");
  } finally {
    closeSync(fd);
  }
  return true;
}

async function main() {
  const out = argument("--out");
  const fingerprint = argument("--fingerprint");
  if (fingerprint !== null) {
    const { readFileSync } = await import("node:fs");
    const kid = await keyIdOf(await importBackupPublicKey(readFileSync(fingerprint, "utf8")));
    process.stdout.write(`بصمة المفتاح العام: ${kid}\n`);
    return 0;
  }
  if (out === null) {
    process.stderr.write(USAGE + "\n");
    return 2;
  }
  const bits = Number(argument("--bits") ?? "4096");
  if (!Number.isInteger(bits)) {
    process.stderr.write("قيمة --bits يجب أن تكون 3072 أو 4096.\n");
    return 2;
  }
  const pair = await generateKeyPair(bits);
  if (!writePrivateFile(out, pair.privatePem)) {
    process.stderr.write(`الملف موجود بالفعل ولا يُكتب فوقه: اختر اسماً جديداً.\n`);
    return 1;
  }
  const publicPath = `${out}.pub`;
  if (!existsSync(publicPath)) writePrivateFile(publicPath, pair.publicPem);
  process.stdout.write(
    "أُنشئ زوج المفاتيح.\n" +
      `بصمة المفتاح العام (kid): ${pair.kid}\n` +
      `المفتاح العام كُتب أيضاً في الملف المجاور بلاحقة .pub.\n` +
      "ضَع المفتاح العام التالي في إعداد العامل BACKUP_PUBLIC_KEY:\n\n" +
      pair.publicPem +
      "\n" +
      "المفتاح الخاص في الملف الذي اخترته فقط: لا ترفعه ولا تنسخه إلى المستودع ولا ترسله لأحد.\n",
  );
  return 0;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main()
    .then(code => process.exit(code))
    .catch(error => {
      process.stderr.write(`تعذّر توليد الزوج: ${error instanceof Error ? error.message : "خطأ غير معروف"}\n`);
      process.exit(1);
    });
}
